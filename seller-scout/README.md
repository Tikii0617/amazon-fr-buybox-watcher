# Background runner

Run from the repository root with Node.js 22.13 or later. The runner uses built-in modules. The [main guide](../README.md) covers market and contact filters.

## Historical run

```bash
SOURCE=history GOAL="Find 3 sellers with business contacts in Garden on Amazon France" node seller-scout/task.js
```

This mode uses only the included sample. It makes no network calls. The sample covers Garden in France. Its company addresses are unknown, so a goal restricted to mainland China yields zero qualifying sellers.

## Use the local agent tools

The repository includes a read-only MCP server that runs over standard input and output. In a compatible client, use `node` as the command and pass the absolute path of `seller-scout/agent-tools.mjs` followed by the absolute path to your local rankings directory. No environment variables are needed. The first tool requires the dated files produced by the daily ranking command. The sample review works on a clean checkout.

| Tool | Purpose | Example input |
| --- | --- | --- |
| `plan_seller_search` | Plan the ASIN order using local charts and estimate the minimum shortfall | `{"market":"FR","category":"garden","target":3,"entrants_only":true}` |
| `review_seller_sample` | Inspect the included historical seller evidence and review reasons | `{"mode":"verified_business","target":3}` |

For a terminal demonstration without a client, run this command from the repository root.

```bash
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"review_seller_sample","arguments":{"mode":"verified_business","target":3}}}' | node seller-scout/agent-tools.mjs
```

Try changing `verified_business` to `seller_business` or `business`. The demo has no access to private user records or the hosted app. The hosted version separately supports signed-in search history and small public offer checks.

## Require identity proof

```bash
SOURCE=history GOAL="Find 3 sellers with verified business contacts in Garden on Amazon France" node seller-scout/task.js
```

To keep this requirement during a live search, use the same goal with Keepa. An explicit verification request excludes brand contacts, manual associations without a matching identifier and unsupported claims. A company page needs a seller link plus a matching name, or a matching legal entity and VAT or registration number. A seller profile business email qualifies directly. Requiring a verified business email also excludes form-only routes.

`decisions.csv` records one row per seller and ASIN. The ranking and offer dates are separate and can be blank. The qualifying condition is traceable to the reason and source fields. Unresolved offers without a confirmed seller remain in `review.csv`. A business channel can be stale or restricted and does not establish deliverability or permission for outreach.

## Live run

Set `KEEPA_API_KEY` in your environment. Optional website research also requires `TAVILY_API_KEY`. Keep these values out of the goal, command history, code and CSV files.

```bash
SOURCE=keepa WEB=true SEARCH_LIMIT=15 \
GOAL="Find 10 sellers with business contacts in Garden on Amazon France" \
node seller-scout/task.js
```

| Variable | Meaning |
| --- | --- |
| GOAL | One English search request |
| SOURCE | history by default, or keepa for a fresh request using Keepa data |
| WEB | true enables company website research for Keepa runs |
| SEARCH_LIMIT | Maximum website searches, 0–100. The CLI defaults to 10. The workflow sets 30. |

Keepa can return cached rankings and offers. Each lookup can use API credits. Tavily receives company or store names and search keywords when enabled. Seller Scout checks supporting evidence before it marks a company contact as verified. Review contact restrictions, brand relationships and source dates manually before outreach.

## Reading a run

Outputs appear in `seller-scout/results/`. Move the directory before rerunning locally to preserve the previous files. The workflow uploads a separate archive for each run attempt.

| Summary field or status | Meaning |
| --- | --- |
| market / category / target | Marketplace, product group and requested seller count |
| cn / strict | Mainland China business address required / exclude brand-only business channels |
| mode | any, direct, email, business or businessEmail |
| met | Target reached |
| history / end / cap | Historical records, available products or scan limit exhausted |
| badCategory / ambiguous | No exact category or multiple matches |
| noChart / inconsistent | Missing chart or marketplace mismatch |
| noKey / tokens | Keepa access or credit issue |
| timeout / interrupted / stopped / apiUnavailable | Run interrupted or provider unavailable |
| webWarning | Website lookup budget, authentication or availability issue |

The runner attempts to save partial results when collection reaches its 22-minute limit. The GitHub job has a 30-minute timeout. A forced cancellation may prevent upload. Rerunning starts a fresh search and may incur new charges.

The process exits with 0 for normal completion, including an honest shortfall, 1 for a configuration or write error, and 2 for an interrupted data pull or website provider failure. See [the example](example/) for all six output files.

## Search a saved Top 50

First save two observations with the [daily ranking command](#daily-rankings). Use the dates that actually exist on disk. Replace these sample paths as needed.

```bash
current=rankings/FR/garden/2026-12-28.json
earlier=rankings/FR/garden/2026-12-27.json
node seller-scout/plan.mjs "$current" "$earlier"
```

The preview prints the ASINs in the order the runner would check them. It works offline and contains no seller claims. Add `--entrants-only` to restrict it to ASINs absent from the earlier chart.

### Inspect a product segment

Keep files for one marketplace and department in a single directory. The runner reads dated siblings in the 30 calendar days ending on the chosen ranking date. It reports exactly which dates it observed. A missing day supplies no evidence. A product absent on the comparison date can have appeared on an earlier date. New products in this workflow are first observations within the saved window. They do not establish product launches or first-time sellers.

```bash
node seller-scout/plan.mjs "$current" "$earlier" --first-seen-only --focus seeds --csv > research.csv
```

This command needs no API key. It retains the original department rank, ASIN, title, source URL, matching words, dates and unchecked offer status. The French Garden filters are `seeds`, `birds`, `saws`, `chains`, `covers`, `pests`, `weather`, `fire`, `bbq` and `tools`. They use explicit French title patterns with exclusions. For example, seed mixes for birds are excluded from planting seeds. Short or ambiguous titles can be missed. An empty selection stays empty. A title filter cannot establish an Amazon browse node or a rank within a subcategory.

The hosted application separately supports public Amazon menu navigation. It checks each selected node against its parent in that marketplace before using a live chart. A blocked or changed menu can prevent verification. This offline package only reads saved department charts and does not access the private Site database.

Use `FIRST_SEEN_ONLY=true` and optionally `FOCUS=seeds` with the dated Keepa runner below. Set `EXCLUDE_FILE=/path/to/previous/qualified.csv` to skip known seller IDs from a previous Amazon or Keepa export. The file must belong to the same marketplace. The local runner uses exactly the supplied list, with no time cutoff. Keep files private. The hosted app instead checks up to 50 completed searches started within 30 days for the signed-in user and marketplace.

To verify offers with Keepa, set its key in your environment and run the following command. This step can use account credits.

```bash
SOURCE=keepa RANKING_FILE="$current" COMPARE_FILE="$earlier" ENTRANTS_ONLY=true \
GOAL="Find 3 sellers with direct business contacts in Garden on Amazon France" \
node seller-scout/task.js
```

- With `ENTRANTS_ONLY=true`, an empty set or an unmet target ends the search. A comparison is required.
- With `ENTRANTS_ONLY=false` or when omitted, the runner checks new entries, then the largest rank gains, then the rest of the same chart. With one snapshot it checks rank order.
- The chart market and category must match the goal. The earlier date may have gaps. No missing days are inferred.
- The chart establishes product rank. Keepa supplies separate offer observations, which can be cached. Compare `ranking_asof` and `buy_box_asof_by_asin` before drawing historical conclusions.
- `activity.json` contains the most recent 120 grouped actions. `summary.json` includes the comparison dates, shortfall and review counts. `review.csv` explains exclusions. A brand-only contact can never satisfy a direct business requirement.
- Website research remains off unless you enable it. When enabled for a seller-only search, the runner can look beyond a brand reference within the search budget. No step sends an email or submits a form.

See [the evaluation](EVALUATION.md) for a reproducible comparison using only historical evidence.

## Daily rankings

The archive uses the ranking date reported by [Plain Selling](https://plainselling.com/categories/fr/3557027031-jardin). The source republishes Amazon charts and can lag behind the calendar. Product names remain in their original language.

```bash
node seller-scout/rankings.mjs --market FR --category garden
node seller-scout/rankings.mjs --market FR --category garden --offline --from 2026-12-19 --to 2026-12-26
node seller-scout/rankings.mjs --market FR --category garden --offline --offers results.csv --exits
```

| Option | Behavior |
| --- | --- |
| `--market` | FR, DE, ES, IT, UK or US. Defaults to FR. |
| `--category` | garden, diy or home. Defaults to garden. |
| `--dir` | Root for snapshots and CSVs. Defaults to the ignored rankings directory. |
| `--from`, `--to` | Inclusive dates in YYYY-MM-DD form. These filter the saved archive. |
| `--offline` | Rebuild the CSV without fetching a new page. |
| `--offers` | Local watcher CSV. Repeat for multiple days. Only successful same-market observations with matching product URLs and dated offers qualify. |
| `--exits` | Add products that left the Top 50. Their current rank is blank. |

Schedule the first command once a day in your own scheduler. Keep the working directory and archive location constant. GitHub Actions runners are ephemeral, so a schedule there would also need durable storage. The private web app has a separate watchlist and archive.

Each JSON snapshot in `rankings/FR/garden/` is written once. A valid chart has the expected source URL, a non-future date and 50 unique ASINs ranked 1 through 50. Repeated dates preserve the first snapshot. Incomplete pages fail without changing past data. Earlier dates cannot be reconstructed from the latest chart.

Each CSV row records one observed ASIN and date. The first chart in the selection is the baseline. Later ranks compare with the previous saved chart in that selection. Positive changes mean improvement. Check `days_between` before calling a change daily. Entered and exited refer only to these two Top 50 lists.

Rankings do not establish seller identity. Seller columns remain blank unless the watcher observed the same ASIN in the same market on the ranking date. Only the latest such offer is shown. Market dates use Paris, Berlin, Madrid, Rome, London and Los Angeles time respectively. Keep raw seller files private and supply them again when regenerating enriched exports.
