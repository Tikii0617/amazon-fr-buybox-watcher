# Seller Scout for Chrome

Use the English browser extension to inspect Amazon Best Sellers and organize third-party seller leads on your device.

1. Open `chrome://extensions` in desktop Chrome and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension` folder containing `manifest.json`.
3. Open Seller Scout. Try the France sample first. For a new search, choose a marketplace, category and seller target.
4. Select public Amazon pages or Keepa. Grant access to the chosen source when prompted. Keep the extension tab open while it reads the pages.
5. Review each source and export the filtered CSV before closing the tab.

## Scope

Choose Garden, DIY or Home & Kitchen, or enter the exact local category name. Public pages require the category to appear in the Best Sellers index. Page access, seller details and featured offers vary. The extension stops for sign-in, access checks or cookie decisions. It never sends messages.

The extension groups sellers by marketplace and seller ID, excludes Amazon retail offers and retains third-party sellers using Amazon fulfillment. The direct contact filter checks public seller emails and phone numbers. Use the [background runner](../seller-scout/README.md) for English requests with location and business-channel filters.

## Optional services

Keepa requires an API key and may use account credits. Website enrichment uses Tavily only when enabled. It sends the company or store name and search terms. Name-only matches are marked for review. Legal and product-safety addresses are unsuitable for outreach. Use the evidence links to check the intended contact route.

## Import and export

To import product records, provide a UTF-8 CSV with an ASIN, marketplace, seller name and ID or seller URL. Original Amazon.fr watcher exports can supply the marketplace through their Amazon product URL. A ranking, business name, country, email and phone improve review quality. Leave unknown fields empty. Keep source names intact.

To test the extension logic locally from the repository root, run `node --test extension/tests/*.test.js`. The tests do not contact Amazon or paid providers.
