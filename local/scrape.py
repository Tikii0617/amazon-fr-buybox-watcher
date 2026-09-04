#!/usr/bin/env python3
"""Amazon.fr 产品价格与 Buybox 抓取脚本。

用法:
    python scrape.py B0XXXXXXXX B0YYYYYYYY        # 直接传 ASIN
    python scrape.py --file asins.txt             # 从文件读(每行一个 ASIN,# 开头为注释)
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
    "asin", "title", "price", "list_price", "sold_by", "shipped_by",
    "fulfillment", "availability", "url", "scraped_at", "status",
]


def parse_args():
    p = argparse.ArgumentParser(description="Scrape amazon.fr price & buybox")
    p.add_argument("asins", nargs="*", help="ASIN 列表")
    p.add_argument("--file", help="包含 ASIN 的文件,每行一个")
    p.add_argument("-o", "--output", default=None, help="输出 CSV 路径")
    p.add_argument("--headed", action="store_true", help="显示浏览器窗口")
    p.add_argument("--min-delay", type=float, default=3.0)
    p.add_argument("--max-delay", type=float, default=8.0)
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


def accept_cookies(page):
    for sel in ("#sp-cc-accept", "input[name='accept']"):
        btn = page.query_selector(sel)
        if btn:
            try:
                btn.click(timeout=3000)
                page.wait_for_timeout(800)
            except Exception:
                pass
            return


def is_blocked(page) -> bool:
    if "validateCaptcha" in page.url or "/errors/" in page.url:
        return True
    return page.query_selector("form[action*='validateCaptcha']") is not None


def extract_price(page) -> tuple[str | None, str | None]:
    """返回 (现价, 划线价)。"""
    price = None
    for scope in ("#corePriceDisplay_desktop_feature_div", "#corePrice_feature_div",
                  "#apex_desktop", "#buybox"):
        price = text_or_none(page, f"{scope} .a-price:not([data-a-strike]) .a-offscreen")
        if price:
            break
    list_price = text_or_none(
        page, ".basisPrice .a-offscreen, span[data-a-strike='true'] .a-offscreen"
    )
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

    accept_cookies(page)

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

    if not row["price"] and title:
        row["status"] = "no_buybox(无价格,可能无货或无 Buybox)"
    elif title:
        row["status"] = "ok"
    return row


def main():
    args = parse_args()
    asins = load_asins(args)
    if not asins:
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

        for i, asin in enumerate(asins, 1):
            print(f"[{i}/{len(asins)}] {asin} ...", end=" ", flush=True)
            row = scrape_one(page, asin)
            rows.append(row)
            print(f"{row['status']} | {row['price'] or '-'} | "
                  f"{row['fulfillment'] or '-'} | vendu par: {row['sold_by'] or '-'}")
            if i < len(asins):
                time.sleep(random.uniform(args.min_delay, args.max_delay))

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
