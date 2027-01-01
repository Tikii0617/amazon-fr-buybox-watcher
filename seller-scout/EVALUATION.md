# Can Seller Scout distinguish a seller from a brand?

A marketplace operator wants a conversation with the company selling an item. A manufacturer's partnership form can look useful even when another business operates the Amazon store. In a direct seller search, counting that form overstates coverage.

## Try the decision in one command

Run from the repository root with Node.js 22.13 or newer.

```bash
node seller-scout/intent-eval.mjs
```

The replay uses a fixed France Garden sample with 11 ranked products, 10 distinct third-party seller IDs and previously reviewed contact evidence. It never sends messages or accesses a provider. Each request asks for three business contacts. The strict cases require the seller's own business channel. The controls permit associated brand channels.

| English request variants | Earlier runner (2.4) | Current runner (2.5) |
| --- | ---: | ---: |
| Original seller-only requests | 4/6 | 6/6 |
| Additional phrasings | 1/6 | 6/6 |
| Brand-permitted controls | 4/4 | 4/4 |
| Total | 9/16 | 16/16 |

The same script ran against both versions. It checks the strict flag, qualified count, shortfall, presence of the expected seller, inclusion or exclusion of both brand routes, and zero web searches. The cases were used during development. These results measure regression coverage for selected English requests. They do not estimate performance on unseen prompts, real-time offer coverage, email deliverability or conversion.

## Chart and exclusion regressions in 2.6

Run `node seller-scout/chart-eval.mjs` for an additional 16 English requests. The new set uses the original historical records. It checks the parsed country, category, target, channel and seller-only flag. It then removes the chart-size phrase for the historical replay and checks that the expected seller is present, the number of qualifying sellers is correct and the search stays offline.

| English request variants | 2.5 | 2.6 |
| --- | ---: | ---: |
| Separate Top 50 from the seller count | 0/4 | 4/4 |
| Additional seller-only exclusions | 1/8 | 8/8 |
| Brand-permitted controls | 4/4 | 4/4 |
| Total for this set | 5/16 | 16/16 |

The original 16 also pass in 2.6. These tests describe known requests. They cannot establish accuracy on new sellers. A separate test verifies that a request for a dated ranking cannot silently run on historical records.

The fixed sample has ten store IDs. Three have a business route, one has a manually reviewed operator route, and zero have a seller profile business email or a website with a recorded identifier match. The stricter policy keeps unresolved cases available for review. It makes no assertion that the remaining businesses lack legitimate contact routes.

## Inspect a failure

Append “Do not include brand contacts” to the default history goal. The older runner counted three sellers, including two with only a brand business channel. The current runner accepts one direct seller route, a company form, and reports a shortfall of two. It retains nine sellers for review. Removing the exclusion returns the original three business routes.

## Test the search policy

```bash
node --test seller-scout/*.test.* extension/tests/*.test.js
```

The ranking tests use artificial charts with a gap between observations. A product enters at rank 38 and a different product rises to rank 2. A simulated provider attributes the entrant to Amazon retail and the riser to an eligible third party. The runner checks the entrant first, moves on only when authorized, preserves rank 2 in the export, and stops at one qualified seller. With entrants only, it stops at zero. The tests also cover invalid dates and markets, budget limits and ambiguous website evidence.

A paid lookup is optional. If enabled, an associated brand alone can trigger a search for the actual seller. A name match alone cannot promote a website to a verified seller contact. API responses in the tests are simulated.

## What to measure in a pilot

Use fresh products and independently reviewed seller IDs. Keep chart date and offer time separate. Record the fraction of accepted routes attributed to the correct seller, the number of distinct verified sellers per 50 products, lookup cost per qualified seller and remaining shortfall. Review rejected records as well to catch missed opportunities.
