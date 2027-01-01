#!/usr/bin/env python3
"""Amazon.fr Best Sellers and Buy Box Watcher.

Interactive mode (conversational agent):
    python scrape.py                              # asks for your name, a run
                                                  # label, a category, and size

Command-line mode:
    python scrape.py B0XXXXXXXX B0YYYYYYYY        # scrape specific ASINs
    python scrape.py --file asins.txt             # one ASIN per line (# = comment)
    python scrape.py --list-categories            # print every category list URL
    python scrape.py --bestsellers CAT_URL --top 30   # a category list (paginates)
    python scrape.py --file asins.txt --headed    # show the browser window
    python scrape.py --file asins.txt -o out.csv  # choose the output file

Output: a CSV with rank, ASIN, title, price, list price, seller, shipper,
fulfillment type (AMZ/FBA/FBM), availability and timestamps -- plus a summary
table printed to the terminal and a line appended to the run log.
"""

import argparse
import csv
import random
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import TimeoutError as PWTimeout
from playwright.sync_api import sync_playwright

BASE_URL = "https://www.amazon.fr/dp/{asin}?language=fr_FR&psc=1"

UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

FIELDS = [
    "run_label", "requested_by", "run_started_at", "rank", "asin", "title",
    "price", "list_price", "sold_by", "shipped_by", "fulfillment",
    "availability", "url", "scraped_at", "status",
    "seller_id", "seller_url", "business_name", "business_type",
    "reg_number", "vat_number", "phone", "email", "address",
]

DEFAULT_BESTSELLERS_URL = "https://www.amazon.fr/gp/bestsellers/"
RUN_LOG = Path(__file__).resolve().parent / "run_log.csv"
RUN_LOG_FIELDS = [
    "run_label", "requested_by", "started_at", "finished_at", "duration_sec",
    "source", "requested_count", "scraped_count", "ok_count",
    "third_party_count", "amazon_count", "output_file",
]


def parse_args():
    p = argparse.ArgumentParser(
        description="Check Amazon.fr prices, Buy Box sellers and business profiles"
    )
    p.add_argument("asins", nargs="*", help="ASINs to check")
    p.add_argument("--file", help="Read one ASIN per line from a file")
    p.add_argument("--bestsellers", nargs="?", const=DEFAULT_BESTSELLERS_URL,
                   metavar="URL",
                   help="scrape a category bestseller list (pass a category URL; "
                        "see --list-categories)")
    p.add_argument("--top", type=int, default=20,
                   help="how many ranked items to take (default 20)")
    p.add_argument("--list-categories", action="store_true",
                   help="print every category list and its URL, then exit")
    p.add_argument("-i", "--interactive", action="store_true",
                   help="conversational mode: prompts for name, label, category")
    p.add_argument("--label", default=None,
                   help="a name for this run (goes into the log and filename)")
    p.add_argument("--by", default=None, help="who requested this run")
    p.add_argument("-o", "--output", default=None, help="output CSV path")
    p.add_argument("--headed", action="store_true", help="show the browser window")
    p.add_argument("--min-delay", type=float, default=3.0, help="Minimum pause between requests in seconds (default 3)")
    p.add_argument("--max-delay", type=float, default=8.0, help="Maximum pause between requests in seconds (default 8)")
    p.add_argument("--zip", default="75001",
                   help="French postal code for the delivery address (default 75001)")
    p.add_argument("--seller-details", action="store_true",
                   help="also scrape each third-party seller's profile page "
                        "(company name, address, phone, email, VAT); one visit "
                        "per seller")
    return p.parse_args()


def load_asins(args) -> list[str]:
    asins = list(args.asins)
    if args.file:
        for line in Path(args.file).read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#"):
                asins.append(line.split()[0])
    seen, out = set(), []
    for a in asins:
        a = a.upper()
        if re.fullmatch(r"[A-Z0-9]{10}", a) and a not in seen:
            seen.add(a)
            out.append(a)
        elif a not in seen:
            print(f"  ! skipping invalid ASIN: {a}", file=sys.stderr)
    return out


def text_or_none(page, selector: str) -> str | None:
    el = page.query_selector(selector)
    if el:
        t = el.inner_text().strip()
        return re.sub(r"\s+", " ", t) if t else None
    return None


def dismiss_cookies(page) -> bool:
    """Close the cookie banner, preferring "reject all" so only essential
    cookies are set. Left open, the banner can block list rendering."""
    for sel in ("#sp-cc-rejectall-link", "#sp-cc-accept", "input[name='accept']"):
        btn = page.query_selector(sel)
        if btn:
            try:
                btn.click(timeout=3000)
                page.wait_for_timeout(1200)
                return True
            except Exception:
                pass
    return False


def set_delivery_location(page, zip_code: str, attempts: int = 3) -> bool:
    """Set the session's delivery address to a French postcode. Without it a
    non-French session may default abroad, and Amazon hides the buybox price
    for anything it cannot ship there."""
    for attempt in range(1, attempts + 1):
        try:
            page.goto("https://www.amazon.fr/", timeout=45000,
                      wait_until="domcontentloaded")
            dismiss_cookies(page)
            if is_blocked(page):
                return False
            loc = text_or_none(page, "#glow-ingress-line2")
            if loc and zip_code in loc.replace(" ", ""):
                return True  # already set
            page.wait_for_selector("#nav-global-location-popover-link",
                                   timeout=10000)
            page.click("#nav-global-location-popover-link")
            page.wait_for_selector("#GLUXZipUpdateInput",
                                   state="visible", timeout=10000)
            page.fill("#GLUXZipUpdateInput", zip_code)
            page.keyboard.press("Enter")
            page.wait_for_timeout(2000)
            for sel in ("button[name='glowDoneButton']", "#GLUXConfirmClose",
                        ".a-popover-footer input[type='submit']"):
                btn = page.query_selector(sel)
                if btn:
                    try:
                        btn.click(timeout=3000)
                    except Exception:
                        pass
                    break
            page.wait_for_timeout(1500)
            # Reload and confirm the glow bar really shows this postcode
            page.goto("https://www.amazon.fr/", timeout=45000,
                      wait_until="domcontentloaded")
            loc = text_or_none(page, "#glow-ingress-line2")
            if loc and zip_code in loc.replace(" ", ""):
                return True
        except Exception:
            pass
        if attempt < attempts:
            page.wait_for_timeout(1500)
    return False


def scroll_until_loaded(page, item_sel: str = "#gridItemRoot",
                        max_rounds: int = 25) -> int:
    """Lists lazy-load: scroll to the bottom until the count stops growing."""
    prev, stable = -1, 0
    for _ in range(max_rounds):
        page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
        page.wait_for_timeout(900)
        n = len(page.query_selector_all(item_sel))
        if n == prev:
            stable += 1
            if stable >= 3:
                break
        else:
            stable = 0
        prev = n
    return max(prev, 0)


def parse_bestseller_page(page) -> list[tuple[int, str]]:
    """Extract [(rank, ASIN), ...] from the current list page."""
    results: list[tuple[int, str]] = []
    seen: set[str] = set()
    for item in page.query_selector_all("#gridItemRoot"):
        link = item.query_selector("a[href*='/dp/']")
        if not link:
            continue
        m = re.search(r"/dp/([A-Z0-9]{10})", link.get_attribute("href") or "")
        if not m or m.group(1) in seen:
            continue
        rank = None
        rank_el = item.query_selector(".zg-bdg-text")
        if rank_el:
            rm = re.search(r"\d+", rank_el.inner_text())
            rank = int(rm.group()) if rm else None
        seen.add(m.group(1))
        results.append((rank or len(results) + 1, m.group(1)))
    return results


def next_page_url(page) -> str | None:
    """The list's "next page" link; None when on the last page."""
    last = page.query_selector("li.a-last")
    if not last or "a-disabled" in (last.get_attribute("class") or ""):
        return None
    link = last.query_selector("a")
    href = link.get_attribute("href") if link else None
    if not href:
        return None
    return href if href.startswith("http") else "https://www.amazon.fr" + href


def list_categories(page) -> list[tuple[str, str]]:
    """Collect every category list entry from the bestsellers landing page."""
    try:
        page.goto(DEFAULT_BESTSELLERS_URL, timeout=45000,
                  wait_until="domcontentloaded")
    except PWTimeout:
        return []
    if dismiss_cookies(page):
        page.goto(DEFAULT_BESTSELLERS_URL, timeout=45000,
                  wait_until="domcontentloaded")
    page.wait_for_timeout(1500)
    # Several links point at the same category ("Voir plus" etc.): dedupe by
    # URL and keep the meaningful name.
    by_url: dict[str, str] = {}
    for a in page.query_selector_all("a[href*='bestsellers/']"):
        href = (a.get_attribute("href") or "").split("?")[0].split("/ref")[0]
        name = re.sub(r"\s+", " ", (a.inner_text() or "").strip())
        if not name or not re.search(r"/bestsellers/[a-z0-9_-]+/?$", href):
            continue
        if not href.startswith("http"):
            href = "https://www.amazon.fr" + href
        href = href.rstrip("/") + "/"
        if href not in by_url or by_url[href].lower().startswith("voir plus"):
            by_url[href] = name
    return sorted(((n, u) for u, n in by_url.items()), key=lambda x: x[0])


def is_directory_page(page) -> bool:
    """The bestsellers landing page is a category directory: products sit in
    per-category carousels whose ranks restart at 1, so it is not one ranked
    list and must not be parsed as one."""
    return (not page.query_selector("#gridItemRoot")) and bool(
        page.query_selector(".a-carousel-card .p13n-sc-uncoverable-faceout")
    )


def collect_bestsellers(page, url: str, top_n: int,
                        max_pages: int = 5) -> list[tuple[int, str]]:
    """Scrape a category list, paginating until top_n items are collected.

    Each list page only renders ~38 entries (Amazon's own behaviour, not the
    full 50), so larger top_n values require following the next-page link.
    Returns [] with a printed reason when the URL is not a ranked list.
    """
    collected: dict[str, int] = {}   # asin -> rank
    page_url, pages = url, 0

    while page_url and pages < max_pages and len(collected) < top_n:
        try:
            page.goto(page_url, timeout=45000, wait_until="domcontentloaded")
        except PWTimeout:
            print(f"! list page timed out: {page_url}", file=sys.stderr)
            break
        if dismiss_cookies(page):
            # Dismissing the banner navigates; reload before parsing
            try:
                page.goto(page_url, timeout=45000, wait_until="domcontentloaded")
            except PWTimeout:
                print(f"! list page reload timed out: {page_url}", file=sys.stderr)
                break
        if is_blocked(page):
            print("! list page hit a CAPTCHA", file=sys.stderr)
            break
        pages += 1

        if "introuvable" in (page.title() or "").lower():
            print(f"! invalid list URL (page does not exist): {page_url}",
                  file=sys.stderr)
            break

        if pages == 1 and is_directory_page(page):
            print("! This is the bestsellers landing page (a category "
                  "directory), not one category's ranked list -- it only shows "
                  "per-category carousels whose ranks repeat.\n"
                  "  Pass a category URL instead, e.g.\n"
                  "    --bestsellers https://www.amazon.fr/gp/bestsellers/beauty/\n"
                  "  Use --list-categories to see them all.", file=sys.stderr)
            break

        scroll_until_loaded(page)
        batch = parse_bestseller_page(page)
        if not batch:
            print(f"! no products parsed on page {pages} -- the category URL may "
                  f"be invalid or the layout changed: {page_url}", file=sys.stderr)
            break
        for rank, asin in batch:
            collected.setdefault(asin, rank)
        page_url = next_page_url(page)

    results = sorted(((r, a) for a, r in collected.items()), key=lambda x: x[0])
    if results and len(results) < top_n:
        print(f"  note: collected {len(results)} items (fewer than the {top_n} "
              f"requested) across {pages} page(s) -- that is all this category "
              f"offers")
    return results[:top_n]


def is_blocked(page) -> bool:
    if "validateCaptcha" in page.url or "/errors/" in page.url:
        return True
    return page.query_selector("form[action*='validateCaptcha']") is not None


def _to_float(price_text: str | None) -> float | None:
    """'1 234,56€' -> 1234.56; None when it cannot be parsed."""
    if not price_text:
        return None
    m = re.search(r"[\d\s.]*\d(?:,\d+)?", price_text)
    if not m:
        return None
    try:
        return float(m.group().replace(" ", "").replace(".", "").replace(",", "."))
    except ValueError:
        return None


def extract_price(page) -> tuple[str | None, str | None]:
    """Return (current price, struck-through list price)."""
    price = list_price = None
    for scope in ("#corePriceDisplay_desktop_feature_div", "#corePrice_feature_div",
                  "#apex_desktop", "#buybox"):
        price = text_or_none(page, f"{scope} .a-price:not([data-a-strike]) .a-offscreen")
        if price:
            # Look for the list price inside the same block first, so we do not
            # pick up an unrelated struck-through price from a recommendation
            list_price = text_or_none(
                page,
                f"{scope} .basisPrice .a-offscreen, "
                f"{scope} span[data-a-strike='true'] .a-offscreen",
            )
            break
    if price and not list_price:
        # .basisPrice only appears in the main price block, so this is safe
        list_price = text_or_none(page, ".basisPrice .a-offscreen")
    if price and list_price and _to_float(list_price) is not None:
        p, lp = _to_float(price), _to_float(list_price)
        if p is not None and lp <= p:
            list_price = None  # a list price below the current price is a mis-grab
    return price, list_price


def extract_buybox(page) -> tuple[str | None, str | None]:
    """Return (Vendu par, Expédié par), handling both page layouts."""
    sold_by = text_or_none(
        page,
        "#merchantInfoFeature_feature_div .offer-display-feature-text-message, "
        "#sellerProfileTriggerId",
    )
    shipped_by = text_or_none(
        page,
        "#fulfillerInfoFeature_feature_div .offer-display-feature-text-message",
    )
    if not sold_by or not shipped_by:
        # Older layout: "Expédié et vendu par Amazon" as one sentence
        merchant = text_or_none(page, "#merchant-info")
        if merchant:
            m = re.search(r"[Ee]xpédié(?:\s+et\s+vendu)?\s+par\s+(.+?)(?:\.|$)", merchant)
            if "et vendu par" in merchant and m:
                sold_by = sold_by or m.group(1)
                shipped_by = shipped_by or m.group(1)
            else:
                m2 = re.search(r"[Vv]endu\s+par\s+(.+?)(?:\s+et\s|\.|$)", merchant)
                if m2:
                    sold_by = sold_by or m2.group(1)
                m3 = re.search(r"[Ee]xpédié\s+par\s+(.+?)(?:\s+et\s|\.|$)", merchant)
                if m3:
                    shipped_by = shipped_by or m3.group(1)
    return sold_by, shipped_by


def extract_seller_id(page) -> str | None:
    """Seller id from the product page's seller link (None when Amazon sells
    it directly -- first-party listings have no seller profile link)."""
    link = page.query_selector(
        "#sellerProfileTriggerId, "
        "#merchantInfoFeature_feature_div a[href*='seller='], "
        "#merchant-info a[href*='seller=']"
    )
    if not link:
        return None
    m = re.search(r"seller=([A-Z0-9]+)", link.get_attribute("href") or "")
    return m.group(1) if m else None


SELLER_LABELS = {
    "Nom commercial": "business_name",
    "Type d'activité": "business_type",
    "Numéro de registre de commerce": "reg_number",
    "Numéro TVA": "vat_number",
    "Numéro de téléphone": "phone",
    "E-mail": "email",
}


def scrape_seller_details(page, seller_id: str) -> dict:
    """Read the business details shown on a public seller profile."""
    out = {v: None for v in SELLER_LABELS.values()}
    out["address"] = None
    container = None
    for attempt in range(2):
        try:
            page.goto(f"https://www.amazon.fr/sp?seller={seller_id}",
                      timeout=45000, wait_until="domcontentloaded")
        except PWTimeout:
            continue
        if is_blocked(page):
            return out
        try:
            container = page.wait_for_selector(
                "#page-section-detail-seller-info, .spp-detail-seller-info",
                timeout=12000,
            )
        except PWTimeout:
            container = None
        if container:
            break
        page.wait_for_timeout(2000)
    if not container:
        return out
    lines = [ln.strip() for ln in container.inner_text().splitlines() if ln.strip()]
    addr_lines, in_addr = [], False
    for ln in lines:
        if ln.startswith("Ce vendeur"):
            break
        if ln.startswith("Adresse commerciale"):
            in_addr = True
            continue
        matched = False
        for label, key in SELLER_LABELS.items():
            if ln.startswith(label):
                out[key] = ln.split(":", 1)[-1].strip() or None
                matched = True
                in_addr = False
                break
        if in_addr and not matched:
            addr_lines.append(ln)
    out["address"] = ", ".join(addr_lines) or None
    return out


def classify_fulfillment(sold_by: str | None, shipped_by: str | None) -> str:
    def is_amazon(s):
        return bool(s) and "amazon" in s.lower()

    if is_amazon(sold_by):
        return "AMZ (first-party/VC)"
    if sold_by and is_amazon(shipped_by):
        return "FBA"
    if sold_by:
        return "FBM (seller-fulfilled)"
    return "unknown"


def scrape_one(page, asin: str) -> dict:
    row = {f: None for f in FIELDS}
    row["asin"] = asin
    row["url"] = f"https://www.amazon.fr/dp/{asin}"
    row["scraped_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")

    try:
        page.goto(BASE_URL.format(asin=asin), timeout=45000,
                  wait_until="domcontentloaded")
    except PWTimeout:
        row["status"] = "timeout"
        return row

    dismiss_cookies(page)

    if is_blocked(page):
        row["status"] = "blocked (CAPTCHA)"
        return row

    title = text_or_none(page, "#productTitle")
    if not title:
        if page.query_selector("img[alt*='Chiens'], #g > div > a > img"):
            row["status"] = "not_found"
            return row
        row["status"] = "no_title (unexpected layout)"
    row["title"] = title

    row["price"], row["list_price"] = extract_price(page)
    sold_by, shipped_by = extract_buybox(page)
    row["sold_by"], row["shipped_by"] = sold_by, shipped_by
    row["fulfillment"] = classify_fulfillment(sold_by, shipped_by)
    row["availability"] = text_or_none(page, "#availability span")
    row["seller_id"] = extract_seller_id(page)
    if row["seller_id"]:
        row["seller_url"] = f"https://www.amazon.fr/sp?seller={row['seller_id']}"

    if not row["price"] and title:
        row["status"] = "no_buybox (no price; out of stock or no buybox)"
    elif title:
        row["status"] = "ok"
    return row


# --------------------------------------------------------------------------
# Interactive mode
# --------------------------------------------------------------------------

def ask(prompt: str, default: str | None = None) -> str:
    suffix = f" [{default}]" if default else ""
    while True:
        try:
            answer = input(f"{prompt}{suffix}: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nCancelled.")
            sys.exit(0)
        if answer:
            return answer
        if default is not None:
            return default


def ask_yes_no(prompt: str, default: bool = True) -> bool:
    d = "Y/n" if default else "y/N"
    while True:
        try:
            answer = input(f"{prompt} [{d}]: ").strip().lower()
        except (EOFError, KeyboardInterrupt):
            print("\nCancelled.")
            sys.exit(0)
        if not answer:
            return default
        if answer in ("y", "yes"):
            return True
        if answer in ("n", "no"):
            return False


def choose_category(page) -> str | None:
    """Show the category list and let the user pick a number or paste a URL."""
    print("\nLoading the category list from amazon.fr ...")
    cats = list_categories(page)
    if not cats:
        print("! Could not load categories (blocked, or the layout changed).",
              file=sys.stderr)
        url = ask("Paste a category bestseller URL instead (or press Ctrl-C to quit)")
        return url or None

    print(f"\n{len(cats)} categories available:\n")
    half = (len(cats) + 1) // 2
    for i in range(half):
        left = f"{i+1:2d}. {cats[i][0]}"
        right = ""
        if i + half < len(cats):
            right = f"{i+half+1:2d}. {cats[i+half][0]}"
        print(f"  {left:<40}{right}")

    print("\nPick a number, or paste any category / sub-category URL.")
    while True:
        answer = ask("Category")
        if answer.startswith("http"):
            return answer
        if answer.isdigit() and 1 <= int(answer) <= len(cats):
            name, url = cats[int(answer) - 1]
            print(f"  {name}  {url}")
            return url
        print("  Please enter a number from the list, or a full URL.")


def run_interactive(args, page) -> dict:
    """Ask the questions and return the settings for this run."""
    print("=" * 62)
    print("  Seller Scout | Amazon.fr Buy Box Watcher")
    print("=" * 62)

    who = ask("\nWhat should I call you?", "there")
    print(f"\nHi {who}. I will check the top products in your category and report the "
          f"current price and Buy Box seller for each one.")

    label = ask("\nRun label for the log and output filename",
                f"{datetime.now():%Y-%m-%d} run")

    url = choose_category(page)
    if not url:
        print("No category selected. The run has stopped.", file=sys.stderr)
        sys.exit(1)

    while True:
        raw = ask("How many top-ranked products?", "20")
        if raw.isdigit() and int(raw) > 0:
            top = int(raw)
            break
        print("  Please enter a positive number.")

    seller_details = ask_yes_no(
        "Also collect each third-party seller's published business details "
        "(company, address, phone, email, VAT)?", True)

    est = top * 5.5 + (top * 0.4 * 5.5 if seller_details else 0)
    print(f"\nPlan: top {top} products, "
          f"{'with' if seller_details else 'without'} seller details.")
    print(f"Rough estimate: {est/60:.1f} minutes (requests are spaced out to "
          f"avoid being blocked).")
    if not ask_yes_no("Start?", True):
        print("Cancelled.")
        sys.exit(0)

    return {"who": who, "label": label, "url": url, "top": top,
            "seller_details": seller_details}


# --------------------------------------------------------------------------
# Reporting
# --------------------------------------------------------------------------

def _trim(text: str | None, width: int) -> str:
    s = (text or "-").replace("\n", " ")
    return s if len(s) <= width else s[: width - 1] + "…"


def print_results_table(rows: list[dict]) -> None:
    print("\n" + "=" * 100)
    print("RESULTS")
    print("=" * 100)
    header = (f"{'#':>3}  {'ASIN':<10}  {'Product':<36}  {'Price':>9}  "
              f"{'Was':>9}  {'Fulfillment':<20}  Seller")
    print(header)
    print("-" * 100)
    for r in rows:
        rank = str(r.get("rank") or "-")
        print(f"{rank:>3}  {r['asin']:<10}  {_trim(r['title'], 36):<36}  "
              f"{_trim(r['price'], 9):>9}  {_trim(r['list_price'], 9):>9}  "
              f"{_trim(r['fulfillment'], 20):<20}  {_trim(r['sold_by'], 22)}")


def print_seller_table(rows: list[dict]) -> None:
    """One row per distinct third-party seller, with their published details."""
    sellers: dict[str, dict] = {}
    for r in rows:
        sid = r.get("seller_id")
        if sid and sid not in sellers:
            sellers[sid] = r
    if not sellers:
        return

    print("\n" + "=" * 100)
    print(f"THIRD-PARTY SELLERS ({len(sellers)})")
    print("=" * 100)
    for sid, r in sellers.items():
        listings = sum(1 for x in rows if x.get("seller_id") == sid)
        name = r.get("business_name") or r.get("sold_by") or "-"
        print(f"\n  {name}   ({listings} listing{'s' if listings > 1 else ''}"
              f", store name: {r.get('sold_by') or '-'})")
        print(f"    Seller ID  : {sid}")
        print(f"    Profile    : {r.get('seller_url') or '-'}")
        print(f"    Type       : {r.get('business_type') or '-'}")
        print(f"    Reg. number: {r.get('reg_number') or '-'}")
        print(f"    VAT number : {r.get('vat_number') or '-'}")
        print(f"    Phone      : {r.get('phone') or '-'}")
        print(f"    Email      : {r.get('email') or '-'}")
        print(f"    Address    : {r.get('address') or '-'}")
    print("\n  Fields are whatever each seller publishes; some publish only "
          "part of them.")


def print_summary(rows: list[dict], started: datetime, finished: datetime,
                  out_path: Path, who: str, label: str) -> None:
    duration = (finished - started).total_seconds()
    ok = sum(1 for r in rows if r["status"] == "ok")
    amz = sum(1 for r in rows if (r["fulfillment"] or "").startswith("AMZ"))
    fba = sum(1 for r in rows if r["fulfillment"] == "FBA")
    fbm = sum(1 for r in rows if (r["fulfillment"] or "").startswith("FBM"))

    print("\n" + "=" * 100)
    print("RUN SUMMARY")
    print("=" * 100)
    print(f"  Label        : {label}")
    print(f"  Requested by : {who}")
    print(f"  Started      : {started:%Y-%m-%d %H:%M:%S}")
    print(f"  Finished     : {finished:%Y-%m-%d %H:%M:%S}")
    print(f"  Duration     : {int(duration // 60)}m {int(duration % 60)}s "
          f"({duration/max(len(rows),1):.1f}s per product)")
    print(f"  Products     : {len(rows)} scraped, {ok} complete")
    print(f"  Buy Box owner : {amz} Amazon first-party, {fba} FBA, {fbm} FBM")
    print(f"  Saved to     : {out_path}")

    blocked = [r["asin"] for r in rows if r["status"] and "blocked" in r["status"]]
    if blocked:
        print(f"  ! CAPTCHA-blocked: {', '.join(blocked)} — rerun with --headed "
              f"or larger --min-delay/--max-delay")


def append_run_log(rows: list[dict], started: datetime, finished: datetime,
                   out_path: Path, who: str, label: str, source: str,
                   requested: int) -> None:
    entry = {
        "run_label": label,
        "requested_by": who,
        "started_at": started.isoformat(timespec="seconds"),
        "finished_at": finished.isoformat(timespec="seconds"),
        "duration_sec": round((finished - started).total_seconds(), 1),
        "source": source,
        "requested_count": requested,
        "scraped_count": len(rows),
        "ok_count": sum(1 for r in rows if r["status"] == "ok"),
        "third_party_count": len({r["seller_id"] for r in rows if r["seller_id"]}),
        "amazon_count": sum(1 for r in rows
                            if (r["fulfillment"] or "").startswith("AMZ")),
        "output_file": str(out_path),
    }
    is_new = not RUN_LOG.exists()
    with open(RUN_LOG, "a", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=RUN_LOG_FIELDS)
        if is_new:
            w.writeheader()
        w.writerow(entry)
    print(f"  Run log      : {RUN_LOG}")


def safe_filename(label: str) -> str:
    slug = re.sub(r"[^\w\-]+", "_", label).strip("_").lower() or "run"
    return f"{slug}_{datetime.now():%Y%m%d_%H%M%S}.csv"


# --------------------------------------------------------------------------

def main():
    args = parse_args()
    asins = load_asins(args)
    interactive = args.interactive or (
        not asins and not args.bestsellers and not args.list_categories
    )

    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            headless=not args.headed,
            args=["--disable-blink-features=AutomationControlled"],
        )
        ctx = browser.new_context(
            user_agent=UA,
            locale="fr-FR",
            timezone_id="Europe/Paris",
            viewport={"width": 1366, "height": 900},
        )
        ctx.add_init_script(
            "Object.defineProperty(navigator, 'webdriver', {get: () => undefined})"
        )
        page = ctx.new_page()

        if args.list_categories:
            cats = list_categories(page)
            if cats:
                print(f"{len(cats)} category lists:\n")
                for name, href in cats:
                    print(f"  {name:<34} {href}")
                print("\nUsage: scrape.py --bestsellers <one of the URLs above> "
                      "--top 30")
            else:
                print("! Could not load categories (blocked, or layout changed)",
                      file=sys.stderr)
            browser.close()
            return

        who = args.by or "n/a"
        label = args.label or f"{datetime.now():%Y-%m-%d} run"
        bestsellers_url, top, seller_details = (
            args.bestsellers, args.top, args.seller_details
        )

        if interactive:
            settings = run_interactive(args, page)
            who, label = settings["who"], settings["label"]
            bestsellers_url, top = settings["url"], settings["top"]
            seller_details = settings["seller_details"]

        started = datetime.now()
        out_path = Path(args.output) if args.output else (
            Path.cwd() / safe_filename(label)
        )
        rows: list[dict] = []

        print(f"\nStarted at {started:%H:%M:%S}")
        if set_delivery_location(page, args.zip):
            print(f"Delivery address set to France {args.zip}")
        else:
            print("! Could not set the delivery address; continuing — products "
                  "that cannot ship to the default region may show no price",
                  file=sys.stderr)

        targets: list[tuple[int | None, str]] = [(None, a) for a in asins]
        source = "asin list"
        if bestsellers_url:
            source = bestsellers_url
            print(f"\nList: {bestsellers_url} (top {top})")
            ranked = collect_bestsellers(page, bestsellers_url, top)
            print(f"Found {len(ranked)} products on the list\n")
            known = {a for _, a in targets}
            targets += [(r, a) for r, a in ranked if a not in known]

        if not targets:
            print("No products to check. No file was written.",
                  file=sys.stderr)
            browser.close()
            sys.exit(1)

        for i, (rank, asin) in enumerate(targets, 1):
            prefix = f"#{rank} " if rank else ""
            print(f"[{i}/{len(targets)}] {prefix}{asin} ...", end=" ", flush=True)
            row = scrape_one(page, asin)
            row["rank"] = rank
            row["run_label"] = label
            row["requested_by"] = who
            row["run_started_at"] = started.isoformat(timespec="seconds")
            rows.append(row)
            print(f"{row['status']} | {row['price'] or '-'} | "
                  f"{row['fulfillment'] or '-'} | sold by: {row['sold_by'] or '-'}")
            if i < len(targets):
                time.sleep(random.uniform(args.min_delay, args.max_delay))

        if seller_details:
            seller_ids = list(dict.fromkeys(
                r["seller_id"] for r in rows if r["seller_id"]
            ))
            print(f"\nFetching {len(seller_ids)} third-party seller profile(s) ...")
            cache: dict[str, dict] = {}
            for j, sid in enumerate(seller_ids, 1):
                time.sleep(random.uniform(args.min_delay, args.max_delay))
                cache[sid] = scrape_seller_details(page, sid)
                name = cache[sid].get("business_name") or "not published"
                print(f"  [{j}/{len(seller_ids)}] {sid}: {name}")
            for r in rows:
                if r["seller_id"] in cache:
                    r.update(cache[r["seller_id"]])

        browser.close()

    finished = datetime.now()
    with open(out_path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(rows)

    print_results_table(rows)
    if seller_details:
        print_seller_table(rows)
    print_summary(rows, started, finished, out_path, who, label)
    append_run_log(rows, started, finished, out_path, who, label, source,
                   top if bestsellers_url else len(asins))


if __name__ == "__main__":
    main()
