# Amazon.fr Bestseller & Buybox Watcher

Track prices and buybox ownership on amazon.fr. Give it a category (or a list of
ASINs) and it reports, for each product: the current price, the struck-through
list price, who holds the buybox, and whether the listing is **Amazon
first-party (Vendor)**, **third-party FBA**, or **seller-fulfilled (FBM)** —
plus each third-party seller's published business details.

Two ways to use it:

| Mode | Best for | Entry point |
|---|---|---|
| **Interactive agent** | Day-to-day use — it asks what you want and prints tables | `scrape.py` with no arguments |
| **Command line** | Scripting, scheduled runs, fixed ASIN lists | `scrape.py --bestsellers ... --top N` |

A [Dust agent instruction](dust/instruction.md) is also included as an
alternative, but the local script is the reliable path — Dust's built-in browsing
gets CAPTCHA-blocked by Amazon intermittently.

## Setup

```bash
cd local
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/playwright install chromium
```

## Interactive mode

```bash
.venv/bin/python scrape.py
```

It asks, in order:

1. **What should I call you?** — used to greet you and recorded in the run log
2. **A label for this run** — e.g. `September competitor check`; goes into the
   log and the output filename
3. **Which category** — prints all 32 categories numbered; pick a number, or
   paste any category / sub-category URL
4. **How many top-ranked products** — with a rough time estimate before starting
5. **Seller details?** — whether to also fetch each third-party seller's profile

Then it scrapes, prints a **results table**, a **seller table**, and a **run
summary** with start time, finish time and duration, and appends one line to
`local/run_log.csv`.

## Command-line mode

```bash
# List every category and its URL
.venv/bin/python scrape.py --list-categories

# A category's top 30, with seller business details
.venv/bin/python scrape.py --bestsellers "https://www.amazon.fr/gp/bestsellers/beauty/" \
    --top 30 --seller-details --label "beauty weekly" --by Dekyi

# A sub-category (node id in the URL); paginates automatically past 38
.venv/bin/python scrape.py --bestsellers \
    "https://www.amazon.fr/gp/bestsellers/beauty/211038031/" --top 45

# Specific ASINs, or a file with one ASIN per line
.venv/bin/python scrape.py B0XXXXXXXX B0YYYYYYYY --seller-details
.venv/bin/python scrape.py --file asins.txt -o results.csv

# If you get CAPTCHA-blocked: watch the browser and slow down
.venv/bin/python scrape.py --file asins.txt --headed --min-delay 8 --max-delay 15
```

## How fulfilment is classified

1. `Vendu par` contains "Amazon" (incl. `Amazon.fr`, `Amazon EU S.à r.l.`)
   → **AMZ (first-party/VC)**
   - `Amazon Seconde main` is Amazon selling *used* goods — not first-party new
   - Cross-check: the real Amazon seller name is plain text with **no** seller
     profile link; every third-party seller name links to `/sp?seller=...`
2. Third-party seller + `Expédié par Amazon` → **FBA**
3. Third-party seller shipping it themselves → **FBM**
4. No price / no seller → **no buybox** (itself a signal worth noting)

The buybox rotates, so this describes **who holds the buybox right now**, not the
ASIN's supply relationship. A Vendor-supplied ASIN can show a third-party seller
today. To confirm whether Amazon sells a given ASIN at all, check its full offer
list (`/gp/offer-listing/{ASIN}`).

## Seller business details

With `--seller-details`, each distinct third-party seller's profile page is
visited once and the business information they publish under EU rules is
collected: company name, business type, trade register number, VAT number,
phone, email and registered address.

Sellers publish varying amounts — some list only a VAT number and email. Missing
fields are left empty rather than guessed. Amazon first-party listings have no
seller profile, so those columns stay blank.

If you plan to use the emails or phone numbers for outreach, note that GDPR
still governs commercial contact in the EU even though these details are
published by law.

## Bestseller lists: what to know

- **Pass a category URL, not the landing page.** `/gp/bestsellers/` is a category
  *directory*: products there sit in per-category carousels whose ranks restart
  at 1, so it is not one ranked list. The script detects this and tells you to
  pick a category instead of emitting fabricated ranks.
- **Parent and sub-categories both work.** Use `--list-categories` for the 32
  parent categories; copy sub-category URLs from the left-hand nav on any
  category page.
- **Pagination is automatic.** Each list page renders only ~38 entries (Amazon's
  behaviour, not the full 50), so `--top` above 38 follows the next-page link,
  up to 5 pages. If fewer items come back than requested, it says so.
- **Invalid category URLs are reported**, not silently returned as empty.

## Output

`results` CSV columns:

```
run_label, requested_by, run_started_at, rank, asin, title, price, list_price,
sold_by, shipped_by, fulfillment, availability, url, scraped_at, status,
seller_id, seller_url, business_name, business_type, reg_number, vat_number,
phone, email, address
```

`local/run_log.csv` gets one row per run: label, who requested it, start/finish
timestamps, duration, source, counts scraped, and the output file — so repeated
runs are comparable over time. It stays local (git-ignored).

## Limits

- Scrapes public pages with a real browser, so Amazon's anti-bot measures apply.
  Requests are randomly spaced (`--min-delay`/`--max-delay`); this suits tens to
  a few hundred ASINs, not thousands.
- The delivery address is set to a French postcode at startup (`--zip`, default
  75001). Without it a non-French session may default abroad and Amazon hides
  prices for anything it cannot ship there.
- For larger scale or higher reliability, switch the data source to a scraping
  API (Apify, Amazon Scraper API, Rainforest) that returns structured JSON.
- Respect the site's terms and keep request rates reasonable.
