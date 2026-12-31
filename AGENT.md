# ShareS Agent · development builds

**[Night Express · Test an actual browser with Codex or Claude Code via MCP](tools/kiosk/FIT.md)** · [Try the screen test](https://hajw1215-sketch.github.io/shares/fit/)

## Checkout recovery on two PCs

[Watch the 30-second replay](https://hajw1215-sketch.github.io/shares/replay/) · [Inspect the sample results](https://hajw1215-sketch.github.io/shares/replay/run.json)

An approved browser ran eight orders. After its first receipt we stopped the ShareS host process. The supervisor restarted it and the same registration reconnected. Local Qwen chose subtraction and a zero floor. After 72 host checks the laptop returned 8/8. Elapsed time from job start was 24.495 seconds on this pair. The film illustrates the recorded events. It is not a desktop recording.

Enable automatic reconnect and device approval for the built-in checkout test. Leave the tab open. A supervised host restart can resume the first test, a repair or the retry within the original 120 seconds. The restarted host verifies the registered device binding and recomputes the expected first results, then rebuilds the reviewed module from local source. The client accepts pinned builds only. A one-time grant does not carry over. Removing approval, changing registrations or missing the deadline prevents resumption. This behavior is specific to checkout. The host supervisor must already be configured to restart the process.

Run `node --test test/checkout.test.mjs test/checkout-build.test.mjs` for disconnect, replay and cancellation coverage.

## Windows update pilot · 2.6 preview

[Windows build, repair and signing workflow](tools/kiosk/WINDOWS.md) · [Host acceptance record](assets/native-260.json). Ciao.exe passed all eight checkout cases after local AI repair. The second PC matched both builds in a browser. Windows installation and automatic restart on that PC remain unverified.

## Host-built kiosk apps

[Try Ciao! Gelato](https://hajw1215-sketch.github.io/shares/ciao/) · [Build and run the two-PC check](tools/kiosk/README.md). Build on the development PC. The kiosk receives a compiled pricing or layout module and sends sample measurements back. The Windows Studio editor is for the development PC only.

## Visual repair across files

[Use the visual workspace CLI](tools/workspace/VISUAL.md) to measure an approved sample canvas, stage changes across modules and verify one complete revision in the same device session.

## Source repair from test failures

[Debug a TypeScript project without specifying a file, line or formula](tools/workspace/SOURCE.md). The local model identifies a statement and generates a patch. The host tests it before the same approved workspace rebuilds and retests it. No fixed repair choices are used in source mode.

## TypeScript workspace

[Run Afterglow or bring a small TypeScript project](tools/workspace/README.md). The approved second browser edits and builds a copy, executes integer tests and can retry once with a return expression generated on the host. A separate, revocable workspace permission is required once per registration. Older approvals retain their original scope.

## Built-in projects

The host offers named tasks to a registered device. See [Moru](projects/cafe/README.md) for v2.3 laptop builds, browser screen tests and order verification. See [Dispatch](projects/dispatch/README.md) for the v2.2 project build, repeat approval and stress test. The receiver performs the calculation locally. A laptop with no model or AI account can do this work. No terminal, remote script, screen sharing or general filesystem tool is exposed.

## One device approval across projects

In v2.3.1, an AI-enabled browser can authorize reviewed ShareS browser projects under one saved registration. This covers the built-in pickup shop, delivery planner and checkout tests. Switching projects or repeating a repair does not prompt again. Keep the registered tab or web app open. The approval does not cover file access, report saving, screen sharing, shell commands, native installation or arbitrary code uploads.

1. Install the preview dependencies with `npm ci --ignore-scripts`. In the host setup below, enable the desired projects **before** starting the center. For a new device, enable these options before pairing and then select its registration as the target following host setup.
   ```powershell
   $env:SHARES_CAFE = '1'
   $env:SHARES_DISPATCH = '1'
   $env:SHARES_CHECKOUT = '1'
   ```
2. On a new registration, check **Allow automatic builds, tests and retries** as part of accepting the connection. On an existing registration, reload the guest page and select **Allow projects on this device** once. An older approval for a single project stays limited until this choice. The browser shows **Device approval active**. The host cannot grant this via a project request.
3. Use `shares_cafe`, `shares_dispatch` or `shares_checkout` in any order. Their status tools expose `deviceApproval`. A queued job may show `priorApproval: false` if it was offered before opt-in. At execution, `job.deviceApproval` identifies whether the broad grant was used. A later request should show both flags true.
4. **Stop test** ends just one run. **Stop and revoke device approval** stops all three runners and clears automatic grants, including older project permissions. Disabling AI or deleting the registration also removes the grant. Reconnecting with the same registration or restarting the host preserves it. A different registration needs its own choice.

To run all three checks in sequence after opting in, enable all three host options and run `npm run projects:trial` on the host. The command checks all three runners before submitting, waits for the matching result at every step and stops on failure or revocation. It accepts no arguments and cannot grant permissions.

For a narrower option, keep device approval off and authorize one checkout test, Moru only or Dispatch only. The host still checks the reviewed build digests. Increasing the capability beyond in-browser testing requires a new policy and consent.

## Host setup

1. Configure the [ShareS center and guest HTTPS site](BROWSER.md). Use the default center data directory. Register the receiver with AI enabled. On the receiver choose **Allow incoming tasks**, or opt into automatic receipt.
2. Stop the center before changing the target. From a trusted local PowerShell window, choose the unique device label below. Keep your existing HTTPS guest and AI settings. Do not expose the management port. Do not share the registry or pass it to the AI.
3. Start the center from the repository root.

```powershell
$records = Get-Content "$HOME\.shares\center\browsers.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$target = @($records | Where-Object { $_.label -eq 'Test laptop' -and $_.ai -and !$_.paused })
if ($target.Count -ne 1) { throw 'Choose one registered AI receiver' }
$env:SHARES_REPORT_DEVICE = $target[0].id
node developer/center.mjs
```

Choose the actual laptop label in place of Test laptop. An attached Windows Inbox takes precedence over the browser. If using the browser alone, leave the native client unlinked. The browser needs HTTPS and a file picker such as Chrome's. Do not proceed through a certificate error.

## Run the three projects with embedded Qwen

The December 30 trial used the CPU version of Qwen2.5-1.5B-Instruct Q4_K_M on the host. You can run the same repair choices with the optional [Node adapter](tools/qwen/engine.mjs). The laptop needs only the registered browser. This adapter handles the three reviewed repairs and workspace expression generation and does not add a general chat or network endpoint.

1. Finish [host setup](#host-setup), enable all three projects, and stop the existing center. Keep the registration, HTTPS guest configuration and target selection in the current PowerShell session. Use a machine with a supported prebuilt CPU backend. The regular setup works without these optional dependencies.
2. Obtain [the pinned GGUF](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/blob/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf) from Qwen and review the model license. The adapter checks the file digest before loading it.
3. From the preview repository root, use your local path and start the center with the following commands.

```powershell
npm ci --prefix tools/qwen --ignore-scripts
$env:SHARES_QWEN_GGUF = 'C:\Models\qwen2.5-1.5b-instruct-q4_k_m.gguf'
node tools/qwen/center.mjs
```

4. Keep the approved guest tab open. Run `npm run projects:trial` from a second terminal on the host. Check the printed method for **each** project. `local-model` means the model proposal passed validation. `bounded-search` means the host searched allowed edits after a missing, late or rejected proposal. A green test alone cannot tell you which path ran.

## Codex on the host

These steps add a local stdio server to the current user's Codex configuration. Use a reviewed copy of the two files. Install only once. If the server already exists, inspect its path with `codex mcp get shares-report` first.

```powershell
$adapter = Join-Path $env:LOCALAPPDATA 'ShareS\Codex-2.3.1'
New-Item -ItemType Directory -Path $adapter -ErrorAction Stop
Copy-Item developer/codex-mcp.mjs,developer/report-agent.mjs -Destination $adapter
codex mcp add shares-report -- (Get-Command node).Source (Join-Path $adapter 'codex-mcp.mjs')
codex mcp get shares-report
```

Start a new Codex session if the tools are missing. Use [Codex MCP configuration](https://developers.openai.com/codex/mcp) to control tool availability. The adapter runs with the host user's privileges. Keep that account and its local files private. Anyone with write access to the same account's mailbox can offer the same bounded tasks. The device confirmation remains mandatory.

| Tool | Input | Effect |
| --- | --- | --- |
| `shares_status` | `{}` | Check device label, connection, incoming task permission and latest job |
| `shares_request` | `{"mode":"daily","source":"sample"}` | Queue a request for 15 minutes |
| `shares_cancel` | `{"id":"<job UUID>"}` | Withdraw a waiting or offered request |
| `shares_cafe_status` | `{}` | Show Moru approval, phases, results and repair method |
| `shares_cafe` | `{}` | Offer the pinned pickup shop exercise on a registered browser |
| `shares_cafe_cancel` | `{"id":"<job UUID>"}` | Cancel the current Moru exercise |

## Two-device check

Ask Codex to check the receiver, then request the daily sample once and check its status. On the laptop review the four café sales. Choose **Approve and save report** in the web app or **Review Codex task** in Windows Inbox. Pick a new TXT file. Verify the two dates show 20500 and 21500 KRW, with TOTAL 42000 KRW and ROWS 4. The product sample groups the same sales into Latte 31500 and Tea 10500 KRW.

If the device shows as online with receiving off, click **Allow incoming tasks in this tab** on the laptop. Reopening the site in the registered profile preserves its registration.

Only a matching job ID and `saved` receipt indicate that the client reported successful readback. A waiting job has no connected receiver. An offered job may still be waiting for someone to see it. A lost connection after approval can leave an unconfirmed file. Check the laptop before retrying. The receipt is a client statement, not independent proof of the file contents. The host does not receive the source data, destination path or output.

For local data, use `source: local` and `mode: daily` or `mode: product`. Choose the input on the receiving machine. Use simple UTF-8 CSV, up to 256 KiB and 1,000 data rows. The header must match exactly. Use valid ISO dates, short item names, positive integer quantities up to 99999 and nonnegative whole KRW prices up to 9999999. Quoted fields and embedded commas are unsupported.

```csv
date,item,quantity,unit_price
2026-12-01,Latte,3,4500
2026-12-01,Tea,2,3500
2026-12-02,Latte,4,4500
2026-12-02,Tea,1,3500
```

## Checkout experiment

This opt-in v2.1 preview uses a registered browser on the second PC. The Windows Inbox client still handles reports and does not run this experiment. Choose a registration with AI enabled and no linked native Inbox. Follow the host setup above, then enable the project in the same PowerShell session before starting the center.

```powershell
$env:SHARES_CHECKOUT = '1'
node developer/center.mjs
```

Keep the existing local provider settings to let llama.cpp or Ollama propose the arithmetic edits. The experiment never selects a cloud provider. If you already registered an older adapter, update both reviewed adapter files on the host and restart the relevant Codex session.

1. Call `shares_checkout_status` with `{}` to confirm the intended laptop. Request the test once with `shares_checkout` and `{}`.
2. In the registered browser, reload the guest page after upgrading. If device approval is off, choose **Allow one test**. Leave the tab open. The test runs only in this browser session. No file picker or second approval is needed.
3. Inspect `shares_checkout_status` again. Look for two distinct build digests, six failures on the first build, eight passes on the retry, and a final state of `verified`. Cancel an active run with `shares_checkout_cancel` and its job ID in the `id` field.

### What runs

The first version uses the deliberately broken [kiosk example](examples/kiosk.broken.wat). Three 500-cent items with a 250-cent discount cost 1,250 cents. The faulty function adds the discount and returns 1,750. The browser evaluates eight orders in a disposable Web Worker. Every module must match one of three fixed SHA-256 digests for its stage and must have no imports. The worker cannot open network connections. The guest does not accept scripts, local paths or project uploads.

The host compares the returned values with an independent run of the same build. Only a confirmed regression starts repair. The local model can choose addition or subtraction and whether to enforce a zero minimum. The host applies those edits to the WAT source, compiles a new module and checks 72 inputs before sending it. If no local model is available or the proposed edit fails, a bounded search checks the four permitted combinations. The receipt records `local-model` or `bounded-search`.

The browser reruns the same eight orders once. A rejected build or a failed retry can trigger a separate test of the known baseline. The result `restored` means the baseline passed in memory. No installed program is replaced. The offer expires in one hour. An approved run expires in two minutes and stops on disconnect or revocation.

The host keeps job receipts and before/after WAT sources in the private center directory under `report-agent`. They contain only the demo's data. Browser responses are client reports and do not independently attest physical hardware. Remove the checkout environment setting and restart the center to disable the project. Run `node --test test/checkout-build.test.mjs test/checkout.test.mjs` for offline checks.

## Operation and removal

The report mailbox uses the default center directory under the current user's home. It stores the last status and at most one pending command. No guest can choose a host file or target. A restart ends the previous run. To disable this feature, stop the host and restart it with the target variable unset. Remove the Codex registration with `codex mcp remove shares-report`. On a laptop about to be wiped, unregister it from the host first.

Run `node --test test/report-agent.test.mjs` for an isolated MCP and simulated browser file-picker check. On Windows run `node windows/report-smoke.mjs` for a loopback native client check. These tests do not operate the field laptop.
