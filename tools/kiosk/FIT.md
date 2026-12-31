# Night Express · a two-device canvas check

[Try the public test](https://hajw1215-sketch.github.io/shares/fit/) · [Read the laptop result](../../assets/fit-run.json) · [Inspect the drawing](../../docs/boarding.js)

The host can ask one approved browser to draw a sample ticket, measure the right edge, change one sizing policy and try again. The receiver needs a browser. The model stays on the host. The public page is a local reproduction that applies the known rule.

## Start the preview host

Use Node 22.15 or newer on the host. From PowerShell, start with a fresh checkout.

```powershell
git clone --single-branch --branch preview/agent-v2 https://github.com/hajw1215-sketch/shares.git
cd shares
npm ci --ignore-scripts
npm ci --prefix tools/workspace --ignore-scripts
node --test test/boarding.test.mjs
```

1. Set up the [center and trusted HTTPS guest](../../BROWSER.md) and [select one registered AI browser](../../AGENT.md#host-setup). Stop the center, keep the guest settings and `SHARES_REPORT_DEVICE` in this shell, and use the default center directory. Keep management on loopback.
2. Enable the workspace and the canvas runner before starting the center.

```powershell
$env:SHARES_WORKSPACE = '1'
$env:SHARES_FRAME = '1'
```

For a local model, follow the [pinned Qwen setup](../../AGENT.md#run-the-three-projects-with-embedded-qwen) to install the optional adapter, set `SHARES_QWEN_GGUF` and start `node tools/qwen/center.mjs`. Only the two switches above are needed for this sample. To use the rule alone, start `node developer/center.mjs` with the default engine instead.

3. On the receiver, allow incoming tasks, approve projects and choose **Allow development workspace**. Review [the full workspace scope](../workspace/README.md) before opting in. This grant also enables other workspace projects. Keep the updated guest tab open. You can stop a run or revoke access on the receiver. Keep its size and zoom steady during the test.

## Connect Codex or Claude Code

In a second host terminal at the repository root, choose the commands for your client. The path must stay valid. [Codex MCP](https://developers.openai.com/codex/mcp) uses the user configuration. [Claude Code MCP](https://code.claude.com/docs/en/mcp) uses local scope in this project.

```powershell
$bridge = (Resolve-Path tools/kiosk/fit-mcp.mjs).Path
# Codex
codex mcp add shares-fit -- node "$bridge"
codex mcp get shares-fit

# Claude Code
claude mcp add --scope local --transport stdio shares-fit -- node "$bridge"
claude mcp get shares-fit
```

Open a fresh client session and try this prompt.

> Check shares_fit_status. If available and idle, call shares_fit_run once. Poll shares_fit_status every two seconds for the returned id for up to 120 seconds. Report the control, original and final widths, edge flags, repair method and elapsed time. If no matching result appears, say so.

Both status and run take `{}`. Run submits a request. Only a matching completed job proves execution. To cancel, call `shares_fit_cancel` with the active job's `id`. The bridge accepts no URLs, source code, commands, target selection or screenshots. It does not start a host or grant access. Remove with `codex mcp remove shares-fit` or `claude mcp remove --scope local shares-fit`.

## Read the result

The control uses a 1,024 px target. The device target is the rounded viewport width times device pixel ratio, clamped to 320–3,840 px. A fixed 1,024 px bitmap clips on wider targets and wastes space on narrower ones. The check samples a mint pixel on the gate stub and compares widths. It cannot establish text legibility or verify a whole UI.

* **verified** requires a failing first measurement followed by a passing one at the same target. A 1,024 px device returns **no-failure**. **resized** invalidates the comparison.
* **local-model** means the local model chose `fit` from two reviewed policies. If unavailable, late or invalid, a deterministic fallback is labeled **rule**. Neither path generates or executes model-supplied scripts.
* **disconnected**, **revoked**, **cancelled** and **expired** end the job. Check registration and availability before starting another one.

The recorded laptop run measured 2,561 px and took 10.563 s. The initial receiver sampled three pixels in from the right. The published renderer probes the last pixel to catch even a 1,025 px target. The run preserves the original probe inset. This is a deliberately seeded regression, reproducible in emulation too.
