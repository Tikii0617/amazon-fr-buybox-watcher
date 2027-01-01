# Contributing

Use English for documentation, interface copy, workflow prompts, error messages and test descriptions. Retain the original spelling of seller names, marketplace labels and source records.

For the browser extension and runner, use Node.js 22.13 or later. Run the offline suite before opening a pull request.

```bash
node --test seller-scout/task.test.js extension/tests/*.test.js
```

Add a regression test when changing search interpretation, seller identification or contact qualification. Use synthetic data and mocked requests. Include cases that should fail as well as valid matches. Avoid real API keys and customer data in issues, logs and fixtures.

The background runner and browser extension have different entry points. When changing shared rules, check both. The manual **Seller Scout** workflow handles collection. **Seller Scout tests** runs offline checks on manual dispatch.
