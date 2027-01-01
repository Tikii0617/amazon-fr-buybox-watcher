# Seller Scout for Amazon

Find third-party sellers behind Amazon best sellers, see which products brought them onto the list, and review public ways to contact them.

> Find 30 sellers based in mainland China with public business contacts in Garden on Amazon France.

This project extends the original Amazon.fr Buy Box Watcher. You can still [check individual offers locally](local/README.md) or use the [English Dust instruction](dust/instruction.md).

This example is a search goal. The number of qualifying sellers depends on the available offers, seller profiles and contact evidence. Seller Scout reports any shortfall and keeps uncertain matches separate.

## Try a sourcing decision in 30 seconds

Can five sellers be found from two ranked products? Run the offline demo with Node.js 24 from the repository root.

```bash
node seller-scout/segment-demo.mjs
```

In this synthetic example one planting seed product returned to the chart and another appeared for the first time. A third seed listing is bird food. Checking one featured offer per ASIN leaves a gap of at least three sellers. The agent keeps the requested scope and shows the evidence behind each match.

For saved France Garden charts, use `node seller-scout/plan.mjs CURRENT.json EARLIER.json --segments 5` or pass `compare_segments: true` to the local MCP planner. The preview reports ten title filters, unmatched ASINs, overlaps and the minimum seller shortfall. It makes no paid calls. The local runner recognizes common English segment phrases and stops on known conflicts before checking offers. Review the preview for uncommon wording or narrower product requirements.

## Choose the right Best Sellers chart

A dated department ranking and a subcategory ranking have different denominators. The local runner preserves the rank from the chart it received. French Garden title filters such as `seeds` and `birds` split similar products into research queues without creating a new chart. The [offline walkthrough](seller-scout/README.md#inspect-a-product-segment) also shows how to separate returning ASINs from first observations and exclude previously qualified seller IDs.

## Replay a seller qualification decision

A business development team looking for store operators can waste time on manufacturer contacts. Run the same 11 historical products through three policies to see why the counts change.

| France Garden contact policy | Qualified sellers out of 10 |
| --- | ---: |
| Include associated brands | 3 |
| Accept manually reviewed store operators | 1 |
| Require a seller profile business email or a company site linked by an identifier | 0 |

The stricter result leaves one commercially useful form in the review queue because its stored evidence lacks a matching identifier. All counts describe the included historical sample. The [decision report](seller-scout/example/decisions.csv) preserves rank, observation dates, sources and the reason for each result.

Run the [read-only MCP demo](seller-scout/README.md#use-the-local-agent-tools) from any compatible local client. Two tools let an agent plan offer checks from dated charts and audit the fixed seller sample. Neither tool sends a message or needs API credentials.

## How the agent decides what to check next

When you supply two dated Top 50 snapshots, Seller Scout checks new entries first. If the list is still short, it checks rising products and then the rest of that chart. You can limit it to new entries. It stops when it reaches the seller target or exhausts the allowed search. A shortfall stays visible.

**Try the offline evaluation** with `node seller-scout/intent-eval.mjs`. In the included France Garden sample, three sellers have a business route. Only one has evidence for the seller's own business channel. See the [evaluation and limitations](seller-scout/EVALUATION.md) and [dated search instructions](seller-scout/README.md#search-a-saved-top-50).

The runner uses explicit decision rules and provider tools. It requires no language model and sends no messages.

## Track the daily Top 50

Run this command once per day on the same machine with persistent storage. It saves one dated snapshot per market and category, then exports a chronological CSV. No API key is required.

```bash
node seller-scout/rankings.mjs --market FR --category garden
```

The [daily ranking guide](seller-scout/README.md#daily-rankings) covers all six markets, historical exports and same-day seller observations. Rankings come from Plain Selling, a third-party source. A chart covers products. Identifying a seller requires separate offer evidence.

## Try it without an API key

With Node.js 22.13 or later, run the historical example from the repository root. No package installation is required.

```bash
GOAL="Find 3 sellers with business contacts in Garden on Amazon France" \
SOURCE=history node seller-scout/task.js
```

The [sample output](seller-scout/example/) uses rankings from December 19, 2026 and contact pages reviewed on December 26, 2026. The 11 products map to 10 stores. Three stores have a business contact route, including two brand contacts. None of the sample seller records confirms a mainland China business address.

| Sample lead | Best rank | Contact route | What to verify |
| --- | ---: | --- | --- |
| Super Ninja ECO | 12 | [Brand sales team](https://superninja.eco/en-nl/pages/partners) | Confirm who operates the store. |
| Fort Products (UK) | 21 | [Company form](https://fortproducts.co.uk/fort-contact/) | Ask about distribution. |
| Radioddity France | 48 | [Brand reseller form](https://de.radioddity.com/pages/resellers-contact) | Include the ASIN because model descriptions differ. |

The sample is a reproducible historical snapshot. Recheck the offer and contact page before reaching out.

## Choose how to run a search

| Option | Best for | Requirements |
| --- | --- | --- |
| [Amazon.fr Buy Box Watcher](local/README.md) | Checking prices, seller details and fulfillment for a French category or an ASIN list | Python and Playwright |
| [Dust agent](dust/instruction.md) | Reviewing a short batch of French offers in English | A Dust agent with web browsing |
| [Chrome extension](extension/README.md) | Inspecting public Amazon pages or reviewing an existing product CSV | Desktop Chrome. Keep the extension tab open. |
| [GitHub Actions](.github/workflows/seller-scout.yml) | Running a job after closing the browser | A repository with Actions enabled. Live searches require Keepa. |
| [Command line](seller-scout/README.md) | Running the same job locally and testing filters | Node.js 22.13 or later. Live searches require Keepa. |

The extension and the background runner are independent. A GitHub run writes its outputs to a workflow artifact. It does not update a hosted dashboard.

### Run on GitHub

1. Keep the `.github/workflows`, `seller-scout` and `extension` folders at the repository root. Commit the workflow to the default branch. Use a private repository if the resulting lead lists should have limited visibility.
2. Open **Actions**, choose **Seller Scout** and select **Run workflow**. Leave **source** set to **history** for a dry run. The default goal uses the French garden sample.
3. For a new data pull, add `KEEPA_API_KEY` under **Settings → Secrets and variables → Actions**. Select **keepa** and enter an English goal. To research company websites, add `TAVILY_API_KEY` and enable **web**. Paid calls can consume account credits.
4. Download the artifact from the run summary. The workflow requests seven days of retention. A provider error may leave partial results. Check `summary.json` before relying on the list.

The collection workflow runs only when started manually. The workflow uses read-only repository permissions. It does not push results back to the repository, schedule recurring runs or send messages.

## Write a useful goal

Specify one marketplace, one category and a target of 1 to 100 sellers. Use a numeral for the clearest result.

- **Find 15 sellers with direct email addresses in DIY & Tools on Amazon Germany.**
- **Find 20 third-party sellers in Home & Kitchen on Amazon UK.**
- **Find 5 sellers with seller-only business contacts in Garden on Amazon.fr.**

| Filter | Supported choices |
| --- | --- |
| Marketplace | France, Germany, Spain, Italy, United Kingdom, United States |
| Category | Garden, DIY & Tools, Home & Kitchen |
| Seller location | All locations by default. “Chinese sellers” or “based in mainland China” requires a confirmed mainland China business address. |
| Business contacts | Public business email addresses or partnership forms. This can include associated brands. |
| Seller-only business contacts | Excludes brand-only routes. |
| Verified business contacts | Requires a business email supplied by the seller profile, or a company website linked by seller ID, VAT ID or registration number. |
| Business email | Excludes form-only records. |
| Direct email | A seller profile email or a verified company email. This may be a general inbox. |

The parser uses rules. Other instructions may fall outside its vocabulary. Review the interpreted filters in the summary. Country refers to the storefront unless the request identifies a seller location. A storefront name does not establish a business address.

## How qualification works

1. Resolve a category on the selected marketplace and read the ranked ASINs.
2. Inspect the featured offer for each product. Exclude Amazon retail offers. Third-party sellers can still use fulfillment by Amazon.
3. Group records by marketplace and seller ID. Keep each ASIN and its rank for review. A single company may operate several seller IDs.
4. Check seller information and, if enabled, public company pages. Name similarity alone is insufficient to verify an email. Stronger evidence includes a matching seller link, VAT ID or registration number. Brand contacts are labeled separately.
5. Stop at the requested count, the end of the available ranking, the 100-product limit or a provider interruption. The search does not relax filters to fill the list.

## Read the results

| Output | Contents |
| --- | --- |
| [qualified.csv](seller-scout/example/qualified.csv) | Sellers meeting the requested filters, up to the target |
| [candidates.csv](seller-scout/example/candidates.csv) | All distinct third-party sellers found during the run |
| [review.csv](seller-scout/example/review.csv) | Exclusion reasons, unresolved offers and records beyond the target |
| [decisions.csv](seller-scout/example/decisions.csv) | Decision, evidence and dates per seller and ranked product. Count distinct seller IDs to measure coverage. |
| [activity.json](seller-scout/example/activity.json) | A bounded record of lookup steps, product groups and progress |
| [summary.json](seller-scout/example/summary.json) | Parsed goal, source, usage, ranking date, stop reason and shortfall |

For brand-only records, inspect `contact_status`, `website_url` and `identity_url`. A blank `recommended_email` means the runner has no eligible seller email to recommend. Seller identities, legal names and current listing titles retain the spelling supplied by the source.

## Verify locally

```bash
node --test seller-scout/*.test.* extension/tests/*.test.js
node seller-scout/intent-eval.mjs
node seller-scout/chart-eval.mjs
```

Run the original watcher tests with `python3 -m unittest discover -s local -p "test_*.py"` after installing its Python dependencies.

The tests use local records and simulated provider responses. Live sources can change or restrict access. If a page requests authentication or verification, treat the offer as unavailable and review it separately. Keep credentials in environment variables or repository secrets, and keep live results out of version control.

[Keepa Best Sellers](https://keepa.com/api-docs/best-sellers.html) · [Keepa product data](https://keepa.com/api-docs/product.html) · [Keepa seller data](https://keepa.com/api-docs/seller.html) · [Manual GitHub workflows](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
