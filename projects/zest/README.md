# Zest · testing a Vite cart and restoring the last good build

[React source](src/App.jsx) · [Seeded defects](broken/src/) · [Frozen plan](local/plan.json) · [Local Chromium receipt](local/receipt.json) · [Corrected source](local/fixed/src/)

This is a pickup cart with one numeric input and three views. Each bottle costs $8. Reviewing the order adds $3 once. Going back to the cart removes that fee. Editing the quantity replaces the previous order.

| Overflow drill | Broken subtotal and fee | After both edits |
| --- | --- | --- |
| ![Clipped back button](local/frame-2.webp) | ![Three bottles incorrectly cost eight dollars](local/frame-4.webp) | ![Three bottles cost 27 dollars including the fee](local/frame-7.webp) |

## What actually ran

This recording used **local headless Chromium** and a local Qwen3-VL model on one PC. The field browser was connected but failed before compilation. It did not complete this test. No customer data, payment flow or third-party service is involved.

The host imported the component graph, transpiled TypeScript and bundled an in-memory React library with Vite. The browser worker mounted it inside QuickJS, projected the limited React tree onto HTML elements, dispatched input events and clicked buttons. The host compared the source and build digests and each React transition. The images are canvas reproductions of the measured panel. The separate standalone app uses React DOM.

- The local integration harness returned HTTP 503 for the first worker request. The receiver retried and loaded the compiler once for eight runs. Revocation stopped the worker.
- The model used the first panel to identify the field, select the purchase button and choose quantities 2 and 3. The [contract](flow.json) supplies page names, the navigation sequence's button labels, price and fee. The host computes expectations independently. This test covers a specific cart journey.
- The baseline passed. A deliberately oversized button caused overflow, so the host redeployed the baseline and matched its build and interaction record.
- Two intentionally broken functions made three bottles cost $8 at review. The model changed `price + quantity` to `price * quantity`, then `amount - fee` to `amount + fee`. After two redeployments, review showed $19 and $27 twice.
- If a repair fails evaluation the host attempts restoration only in the same live, authorized session. A lost session, cancelled job or unavailable worker can leave restoration unconfirmed. A local copy in the results directory preserves the verified changes.

## Run

Use Node 24. From the preview branch root, install the pinned workspace dependencies and replay the saved data.

```sh
npm ci --ignore-scripts
npm ci --prefix tools/workspace --ignore-scripts
node --test tools/workspace/flow-check.mjs
```

To try the standalone demo, run the following in a copy of this repository.

```sh
npm ci --prefix projects/zest --ignore-scripts
npm run dev --prefix projects/zest
```

For live inference, configure [the local model](../../tools/workspace/VISION.md#try-a-project). The first command below uses a compatible installed Chromium for Playwright. The second requires an [approved, updated test browser](../../tools/workspace/README.md#run-a-new-repair-between-two-pcs). Replace the device label. Each command needs a new output directory.

```sh
node tools/workspace/flow-browser.mjs ./local-cart
npm run agent:flow -- projects/zest projects/zest/broken "Test laptop" ./cart --drill
```

The optional `--drill` flag injects a layout failure for the rollback exercise. The Zest-specific `--buttons` option substitutes a quantity picker for older React Lab clients and checks their returned tree hashes against locally derived view names. The picker requires a functioning worker. It does not verify text entry.

Use reviewed source only. The loader accepts the [React Lab subset](../rally/#what-runs), numeric fields with short ASCII labels, and a single heading per view. It skips the project's own Vite configuration, plugins, npm scripts and environment. This preview does not cover credentials, arbitrary input, external dependencies, real checkout, server-side routing or a general E2E suite.
