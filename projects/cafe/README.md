# Moru · A self-service café kiosk for ShareS

**[Try the kiosk](https://hajw1215-sketch.github.io/shares/moru/)** · [Watch the browser run](https://hajw1215-sketch.github.io/shares/moru/#film) · [Read the receipt](local-run.json)

Choose English or Korean, add two Sunrise lattes and Honey toast, then apply the coupon. The correct total is ₩11,000. Place a sample order to see the pickup number. A receipt clears after 15 seconds. An idle basket clears after 90 seconds.

The January 2 recording used a disposable registered Chromium receiver on the host PC. The field laptop reconnected with its saved approval but stopped at the compiler. Its old browser did not load this release. The video shows the real loopback run with an annotated diff. It contains no customer data.

The first browser build passed 32 of 36 checks. Qwen2.5 1.5B generated the expression `unitPrice * quantity`. A separate layout rule removed the fixed minimum width. ShareS checked the reviewed build digests, sent the updated files and retested in 17.999 seconds from submission. The video includes a final automated three-item pickup and reset.

### Reproduce the recording locally

Use Node 22.15+ and install the root and tools/workspace dependencies with `npm ci --ignore-scripts` and `npm ci --prefix tools/workspace --ignore-scripts`. Install Chromium through Playwright in tools/workspace. For local inference install the optional [Qwen adapter](../../tools/qwen) and point SHARES_QWEN_GGUF to its supported local model. Run `node projects/cafe/record.mjs NEW_OUTPUT_DIRECTORY` from the repository root. This uses a disposable local identity and the real café worker, storefront, order service and browser checks. Without a model it records the bounded search path. The sample order service stores nothing after shutdown.

To wait for a current, previously approved browser on a running center, run `node projects/cafe/wait-for-kiosk.mjs "DEVICE LABEL"`. The command checks for up to three minutes, submits once and stops on a changed host, lost grant or failed trial. It cannot upgrade an old browser that cannot fetch the receiver assets.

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
3. Ask Codex to check `shares_cafe_status` and submit `shares_cafe` with empty arguments. For a new device, open the updated guest page and select **Allow projects on this device** once or **Allow Moru only**. Leave it open. [Device approval](../../AGENT.md#one-device-approval-across-projects) also covers the other bundled browser projects. Both paths enforce the reviewed builds.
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

The first version counts a product once regardless of quantity and forces a 460 px minimum width. The host passes the measurements to a local model when available. A local source proposal must be equivalent to the reviewed multiplication. Overflow also triggers a CSS change. If the proposal fails validation, the legacy model selector can choose from four combinations of two constrained edits. A candidate must reproduce the reviewed output. If model selection fails, the host tries those combinations directly and reports `bounded-search` instead of `local-model`. Unexpected failures stop the run. This exercise does not grant shell access, arbitrary project execution or access to the laptop desktop.
