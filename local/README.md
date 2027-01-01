# Amazon.fr Buy Box Watcher

Inspect the featured offer for an Amazon France product, an ASIN list or a ranked category. This is the original product-level workflow. For a target number of distinct sellers across marketplaces, use the [Seller Scout runner](../seller-scout/README.md).

## Setup

From the project root, install Playwright and its Chromium browser in a Python virtual environment. Use Python 3.10 or later.

```bash
cd local
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m playwright install chromium
.venv/bin/python scrape.py --help
```

## Interactive search

Run `.venv/bin/python scrape.py`. Enter a display name and a run label, choose a category or paste a category URL, then select the number of products. You can request public business details for each third-party seller. Review the estimate before starting.

## Command line

```bash
# List category names and URLs
.venv/bin/python scrape.py --list-categories

# Check a category and inspect each third-party seller once
.venv/bin/python scrape.py --bestsellers "https://www.amazon.fr/gp/bestsellers/beauty/" \
  --top 30 --seller-details --label "Weekly beauty review" --by Analyst

# Inspect a subcategory
.venv/bin/python scrape.py --bestsellers "https://www.amazon.fr/gp/bestsellers/beauty/211038031/" --top 45

# Check product IDs directly, or copy the example file and replace the placeholders
.venv/bin/python scrape.py B0XXXXXXXX B0YYYYYYYY --seller-details
cp asins.example.txt asins.txt
.venv/bin/python scrape.py --file asins.txt --output results.csv
```

Use a specific category URL. The Best Sellers landing page mixes several rankings. The script follows available pagination and reports a shortfall when it cannot reach your requested count. Set a delivery location with `--zip` if needed. The default French postal code is 75001. Different locations can show different offers.

## What the results mean

The featured offer is a point-in-time observation. The watcher uses merchant and shipper names to estimate fulfillment. AMZ indicates an apparent Amazon retail offer, FBA indicates a third-party seller with Amazon shipping, and FBM indicates an apparent merchant-fulfilled offer. Check used offers, sellers with Amazon in their names and missing shipper details manually. A single observation cannot establish the product’s wider distribution agreement.

French labels used for page parsing remain in the source. Command-line instructions and reports are in English. Product names, availability and seller-provided information retain their original wording. Leave missing contact fields blank and review their intended use before outreach.

## Files

The product CSV contains the following fields in order.

```text
run_label, requested_by, run_started_at, rank, asin, title, price, list_price,
sold_by, shipped_by, fulfillment, availability, url, scraped_at, status,
seller_id, seller_url, business_name, business_type, reg_number, vat_number,
phone, email, address
```

The watcher also appends a row to `local/run_log.csv` with timing, request details and counts. Keep live exports and run logs private. Import the product CSV into the [Chrome extension](../extension/README.md) to group records by seller. Records without a seller ID or a usable seller link need manual review.

Run offline checks from this directory with `.venv/bin/python -m unittest test_watcher`. These checks need the Python package but do not launch Chromium or access Amazon.
