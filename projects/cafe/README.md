# Moru · Build a pickup shop on a second PC

Moru is a working example with a TypeScript storefront, a cart, stock checks, a discount, order creation and receipt lookup. The host recalculates the price and treats a repeated request as the same order. The menu is fictional. The API keeps at most 30 orders per run in memory and never charges a card.

## Try the corrected shop on one computer

Use Node 22 or later from the root of the **preview/agent-v2** checkout.

```sh
npm ci --ignore-scripts
node --test test/cafe-build.test.mjs test/cafe.test.mjs
npm run cafe
```

Open the printed loopback URL. Add two Sunrise lattes and one Honey toast, then apply the coupon. The total should be **₩11,000**. Place the order to get a receipt. Stop the process to clear the order store. This standalone mode serves the corrected build directly.

## Run the two-PC repair exercise

1. Follow [host and Codex setup](../../AGENT.md) with the current source, including dev dependencies. Select a registered AI-enabled browser with automatic connection and no linked native Inbox.
2. Set `$env:SHARES_CAFE = '1'` alongside the host settings before starting it. Configure llama.cpp or Ollama to enable local model suggestions.
3. Ask Codex to check `shares_cafe_status` and submit `shares_cafe` with empty arguments. Open or refresh the upgraded guest tab and select **Allow projects on this device** once or **Allow Moru only**. Leave it open. [Device approval](../../AGENT.md#one-device-approval-across-projects) also covers the other bundled browser projects. Both paths enforce the reviewed builds.
4. Open the URL printed by `node tools/cafe-monitor.mjs` on the host. Add `?ko` for Korean. This read-only monitor shows the live counts, timings and repair method. It omits registration details.
5. Check for `verified` using `shares_cafe_status`. Try the corrected shop in the laptop tab. Run again to check `priorApproval`. Each new trial starts with the same two deliberate regressions and resets the sample orders.

**Stop test** cancels one active run. Use **Stop and revoke device approval** or revoke the Moru-only grant to prevent more automatic runs. The host can cancel with `shares_cafe_cancel` and the current job ID. An offer expires after one hour. An active trial has four minutes and stops if the connection is lost.

## What gets tested

The guest worker checks the source hash and compiles the three TypeScript files with TypeScript 5.9.3. The browser checks the HTML, CSS and JavaScript bundle against the reviewed output. The host independently compares the source, script, style and bundle digests. An isolated frame renders the app and communicates with the order service through a message port. A full strict type check can also be run on the host.

```sh
node node_modules/typescript/bin/tsc --noEmit --strict --target ES2020 --module none projects/cafe/cart.ts projects/cafe/app.ts projects/cafe/browser-test.ts
```

| Viewport | Initial expectation | After repair |
| --- | --- | --- |
| 360 px | 10/12, wrong price and overflow | 12/12 |
| 768 px | 11/12, wrong price | 12/12 |
| 1080 px | 11/12, wrong price | 12/12 |

The [browser test](browser-test.ts) checks the menu, empty cart, sold-out button, quantity, coupon, total, document width, checkout button size and hit target, decrement, order, duplicate and receipt. It measures the rendered DOM without collecting screenshots. It removes one latte after the total check, so the scripted checkout is ₩6,500 in both builds. Each viewport uses its own order namespace. The host checks for three distinct orders, three duplicate retries and three receipt lookups per build.

The first version counts a product once regardless of quantity and forces a 460 px minimum width. The host passes the measurements to a local model when available. It selects from four combinations of two constrained edits. A candidate must reproduce the reviewed output. If model selection fails, the host tries those combinations directly and reports `bounded-search` instead of `local-model`. Unexpected failures stop the run. This exercise does not grant shell access, arbitrary project execution or access to the laptop desktop.
