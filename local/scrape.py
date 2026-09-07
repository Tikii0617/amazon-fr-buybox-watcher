#!/usr/bin/env python3
"""Amazon.fr 产品价格与 Buybox 抓取脚本。

用法:
    python scrape.py B0XXXXXXXX B0YYYYYYYY        # 直接传 ASIN
    python scrape.py --file asins.txt             # 从文件读(每行一个 ASIN,# 开头为注释)
    python scrape.py --list-categories            # 列出全部类目榜单 URL
    python scrape.py --bestsellers CAT_URL --top 30   # 抓某类目榜单前 30 名(自动翻页)
    python scrape.py --file asins.txt --headed    # 显示浏览器窗口(被风控时用这个观察)
    python scrape.py --file asins.txt -o out.csv  # 指定输出文件

输出: CSV,包含 ASIN、标题、价格、划线价、卖家、配送方、履约类型(AMZ/FBA/FBM)、
有货状态、抓取时间。同时在终端打印摘要。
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
    "rank", "asin", "title", "price", "list_price", "sold_by", "shipped_by",
    "fulfillment", "availability", "url", "scraped_at", "status",
    "seller_id", "seller_url", "business_name", "business_type",
    "reg_number", "vat_number", "phone", "email", "address",
]

DEFAULT_BESTSELLERS_URL = "https://www.amazon.fr/gp/bestsellers/"


def parse_args():
    p = argparse.ArgumentParser(description="Scrape amazon.fr price & buybox")
    p.add_argument("asins", nargs="*", help="ASIN 列表")
    p.add_argument("--file", help="包含 ASIN 的文件,每行一个")
    p.add_argument("--bestsellers", nargs="?", const=DEFAULT_BESTSELLERS_URL,
                   metavar="URL",
                   help="抓取某个类目的畅销榜(需传类目榜单 URL;"
                        "用 --list-categories 查看可用 URL)")
    p.add_argument("--top", type=int, default=20,
                   help="榜单模式下抓前几名(默认 20)")
    p.add_argument("--list-categories", action="store_true",
                   help="列出所有类目榜单及其 URL 后退出")
    p.add_argument("-o", "--output", default=None, help="输出 CSV 路径")
    p.add_argument("--headed", action="store_true", help="显示浏览器窗口")
    p.add_argument("--min-delay", type=float, default=3.0)
    p.add_argument("--max-delay", type=float, default=8.0)
    p.add_argument("--zip", default="75001",
                   help="法国邮编,用于设置配送地址(默认 75001 巴黎)")
    p.add_argument("--seller-details", action="store_true",
                   help="额外抓取第三方卖家资料页(公司名/地址/电话/邮箱/VAT),"
                        "同一卖家只抓一次")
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
            print(f"  ! 跳过无效 ASIN: {a}", file=sys.stderr)
    return out


def text_or_none(page, selector: str) -> str | None:
    el = page.query_selector(selector)
    if el:
        t = el.inner_text().strip()
        return re.sub(r"\s+", " ", t) if t else None
    return None


def dismiss_cookies(page) -> bool:
    """关掉 cookie 同意横幅。优先点"拒绝全部"(只保留必要 cookie),
    没有该按钮时才退回"接受"。横幅不处理会挡住榜单内容渲染。"""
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
    """把配送地址设为法国邮编。不设的话,非法国 IP 会话默认地址可能是国外,
    不可配送的商品会被隐藏 Buybox 价格。返回是否成功。"""
    for attempt in range(1, attempts + 1):
        try:
            page.goto("https://www.amazon.fr/", timeout=45000,
                      wait_until="domcontentloaded")
            dismiss_cookies(page)
            if is_blocked(page):
                return False
            # 已经是目标邮编就不用再设了
            loc = text_or_none(page, "#glow-ingress-line2")
            if loc and zip_code in loc.replace(" ", ""):
                return True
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
            # 重新加载首页验证 glow 栏里确实是这个邮编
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
    """榜单是懒加载的,滚到底直到数量不再增长。返回最终 item 数。"""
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
    """从当前榜单页提取 [(排名, ASIN), ...]。"""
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
    """榜单底部的"下一页"链接;已是最后一页返回 None。"""
    last = page.query_selector("li.a-last")
    if not last or "a-disabled" in (last.get_attribute("class") or ""):
        return None
    link = last.query_selector("a")
    href = link.get_attribute("href") if link else None
    if not href:
        return None
    return href if href.startswith("http") else "https://www.amazon.fr" + href


def list_categories(page) -> list[tuple[str, str]]:
    """从榜单首页抓取所有类目榜单入口,返回 [(类目名, URL), ...]。"""
    try:
        page.goto(DEFAULT_BESTSELLERS_URL, timeout=45000,
                  wait_until="domcontentloaded")
    except PWTimeout:
        return []
    if dismiss_cookies(page):
        page.goto(DEFAULT_BESTSELLERS_URL, timeout=45000,
                  wait_until="domcontentloaded")
    page.wait_for_timeout(1500)
    # 同一类目会被多个链接指向("Voir plus"等),按 URL 去重并保留有意义的名字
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
    """榜单首页是类目导航页:商品只在各类目轮播里(排名按类目重复 1-5),
    不是一个连续排行榜,不能当榜单解析。"""
    return (not page.query_selector("#gridItemRoot")) and bool(
        page.query_selector(".a-carousel-card .p13n-sc-uncoverable-faceout")
    )


def collect_bestsellers(page, url: str, top_n: int,
                        max_pages: int = 5) -> list[tuple[int, str]]:
    """抓榜单(自动翻页直到凑够 top_n),返回按排名升序的 [(排名, ASIN), ...]。

    榜单每页实际渲染约 38 个(Amazon 侧行为,非全部 50),所以 top_n 更大时
    必须翻页。类目无效或页面结构变化时返回空列表并打印原因。
    """
    collected: dict[str, int] = {}   # asin -> rank
    page_url, pages = url, 0

    while page_url and pages < max_pages and len(collected) < top_n:
        try:
            page.goto(page_url, timeout=45000, wait_until="domcontentloaded")
        except PWTimeout:
            print(f"! 榜单页加载超时: {page_url}", file=sys.stderr)
            break
        if dismiss_cookies(page):
            # 点掉横幅会触发跳转,重新载入本页再解析
            try:
                page.goto(page_url, timeout=45000, wait_until="domcontentloaded")
            except PWTimeout:
                print(f"! 榜单页重载超时: {page_url}", file=sys.stderr)
                break
        if is_blocked(page):
            print("! 榜单页被验证码拦截", file=sys.stderr)
            break
        pages += 1

        if "introuvable" in (page.title() or "").lower():
            print(f"! 榜单 URL 无效(页面不存在): {page_url}", file=sys.stderr)
            break

        if pages == 1 and is_directory_page(page):
            print("! 这是榜单首页(类目导航页),不是某个类目的排行榜 —— "
                  "它只按类目展示轮播,排名会重复。\n"
                  "  请指定一个类目榜单 URL,例如:\n"
                  "    --bestsellers https://www.amazon.fr/gp/bestsellers/beauty/\n"
                  "  用 --list-categories 可列出全部类目及其 URL。",
                  file=sys.stderr)
            break

        scroll_until_loaded(page)
        batch = parse_bestseller_page(page)
        if not batch:
            print(f"! 第 {pages} 页没解析到商品 — 类目 URL 可能无效,"
                  f"或页面结构已变化: {page_url}", file=sys.stderr)
            break
        for rank, asin in batch:
            collected.setdefault(asin, rank)
        page_url = next_page_url(page)

    results = sorted(((r, a) for a, r in collected.items()), key=lambda x: x[0])
    if results and len(results) < top_n:
        print(f"  提示: 榜单共取到 {len(results)} 个(少于请求的 {top_n}),"
              f"已翻 {pages} 页 — 该类目可用条目就这么多")
    return results[:top_n]


def is_blocked(page) -> bool:
    if "validateCaptcha" in page.url or "/errors/" in page.url:
        return True
    return page.query_selector("form[action*='validateCaptcha']") is not None


def _to_float(price_text: str | None) -> float | None:
    """'1 234,56€' → 1234.56;解析失败返回 None。"""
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
    """返回 (现价, 划线价)。"""
    price = list_price = None
    for scope in ("#corePriceDisplay_desktop_feature_div", "#corePrice_feature_div",
                  "#apex_desktop", "#buybox"):
        price = text_or_none(page, f"{scope} .a-price:not([data-a-strike]) .a-offscreen")
        if price:
            # 划线价优先在同一个价格区块里找,避免抓到推荐位里无关的划线价
            list_price = text_or_none(
                page,
                f"{scope} .basisPrice .a-offscreen, "
                f"{scope} span[data-a-strike='true'] .a-offscreen",
            )
            break
    if price and not list_price:
        # .basisPrice 只出现在主价格区,全局兜底是安全的
        list_price = text_or_none(page, ".basisPrice .a-offscreen")
    if price and list_price and _to_float(list_price) is not None:
        p, lp = _to_float(price), _to_float(list_price)
        if p is not None and lp <= p:
            list_price = None  # 划线价不可能低于现价,判定为抓错元素
    return price, list_price


def extract_buybox(page) -> tuple[str | None, str | None]:
    """返回 (Vendu par, Expédié par)。兼容新旧两种页面布局。"""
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
        # 旧布局: "Expédié et vendu par Amazon" 一整句在 merchant-info 里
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
    """从产品页的卖家链接里提取 seller id(Amazon 自营无此链接,返回 None)。"""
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
    """抓卖家资料页的公示企业信息(欧盟 DSA 要求公开)。"""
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
        return "AMZ(自营/VC)"
    if sold_by and is_amazon(shipped_by):
        return "FBA"
    if sold_by:
        return "FBM(卖家自发货)"
    return "未知"


def scrape_one(page, asin: str) -> dict:
    row = {f: None for f in FIELDS}
    row["asin"] = asin
    row["url"] = f"https://www.amazon.fr/dp/{asin}"
    row["scraped_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")

    try:
        page.goto(BASE_URL.format(asin=asin), timeout=45000, wait_until="domcontentloaded")
    except PWTimeout:
        row["status"] = "timeout"
        return row

    dismiss_cookies(page)

    if is_blocked(page):
        row["status"] = "blocked(验证码)"
        return row

    title = text_or_none(page, "#productTitle")
    if not title:
        # 可能是 404 / 狗狗页
        if page.query_selector("img[alt*='Chiens'], #g > div > a > img"):
            row["status"] = "not_found"
            return row
        row["status"] = "no_title(页面结构异常)"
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
        row["status"] = "no_buybox(无价格,可能无货或无 Buybox)"
    elif title:
        row["status"] = "ok"
    return row


def main():
    args = parse_args()
    asins = load_asins(args)
    if not asins and not args.bestsellers and not args.list_categories:
        print("没有可抓取的 ASIN。用法见 --help", file=sys.stderr)
        sys.exit(1)

    out_path = args.output or f"results_{datetime.now():%Y%m%d_%H%M%S}.csv"
    rows = []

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
                print(f"共 {len(cats)} 个类目榜单:\n")
                for name, href in cats:
                    print(f"  {name:<34} {href}")
                print("\n用法: scrape.py --bestsellers <上面任一 URL> --top 30")
            else:
                print("! 没能取到类目列表(可能被拦截或页面结构变化)", file=sys.stderr)
            browser.close()
            return

        if set_delivery_location(page, args.zip):
            print(f"配送地址已设为法国 {args.zip}")
        else:
            print("! 配送地址设置失败,继续抓取 — 不可配送到默认地区的商品可能显示无价格",
                  file=sys.stderr)

        targets: list[tuple[int | None, str]] = [(None, a) for a in asins]
        if args.bestsellers:
            print(f"抓取榜单: {args.bestsellers} (前 {args.top} 名)")
            ranked = collect_bestsellers(page, args.bestsellers, args.top)
            print(f"榜单上找到 {len(ranked)} 个产品")
            known = {a for _, a in targets}
            targets += [(r, a) for r, a in ranked if a not in known]

        if not targets:
            print("没有可抓取的产品(见上方提示),未生成文件", file=sys.stderr)
            browser.close()
            sys.exit(1)

        for i, (rank, asin) in enumerate(targets, 1):
            prefix = f"#{rank} " if rank else ""
            print(f"[{i}/{len(targets)}] {prefix}{asin} ...", end=" ", flush=True)
            row = scrape_one(page, asin)
            row["rank"] = rank
            rows.append(row)
            print(f"{row['status']} | {row['price'] or '-'} | "
                  f"{row['fulfillment'] or '-'} | vendu par: {row['sold_by'] or '-'}")
            if i < len(targets):
                time.sleep(random.uniform(args.min_delay, args.max_delay))

        if args.seller_details:
            seller_ids = list(dict.fromkeys(
                r["seller_id"] for r in rows if r["seller_id"]
            ))
            print(f"\n抓取 {len(seller_ids)} 个第三方卖家的资料页 ...")
            cache: dict[str, dict] = {}
            for j, sid in enumerate(seller_ids, 1):
                time.sleep(random.uniform(args.min_delay, args.max_delay))
                cache[sid] = scrape_seller_details(page, sid)
                name = cache[sid].get("business_name") or "未取到"
                print(f"  [{j}/{len(seller_ids)}] {sid}: {name}")
            for r in rows:
                if r["seller_id"] in cache:
                    r.update(cache[r["seller_id"]])

        browser.close()

    with open(out_path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(rows)

    ok = sum(1 for r in rows if r["status"] == "ok")
    print(f"\n完成: {ok}/{len(rows)} 成功 → {out_path}")
    blocked = [r["asin"] for r in rows if r["status"] and "blocked" in r["status"]]
    if blocked:
        print(f"被验证码拦截: {', '.join(blocked)} — 建议加 --headed 重跑或增大延迟")


if __name__ == "__main__":
    main()
