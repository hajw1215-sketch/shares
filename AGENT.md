# ShareS Agent v2.0.0 development build

The host offers one of two named tasks to one registered device. The receiver performs the calculation locally. A laptop with no model or AI account can do this work. No terminal, remote script, screen sharing or general filesystem tool is exposed.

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

## Codex on the host

These steps add a local stdio server to the current user's Codex configuration. Use a reviewed copy of the two files. Install only once. If the server already exists, inspect its path with `codex mcp get shares-report` first.

```powershell
$adapter = Join-Path $env:LOCALAPPDATA 'ShareS\Codex-2.0.0'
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

## Operation and removal

The report mailbox uses the default center directory under the current user's home. It stores the last status and at most one pending command. No guest can choose a host file or target. A restart ends the previous run. To disable this feature, stop the host and restart it with the target variable unset. Remove the Codex registration with `codex mcp remove shares-report`. On a laptop about to be wiped, unregister it from the host first.

Run `node --test test/report-agent.test.mjs` for an isolated MCP and simulated browser file-picker check. On Windows run `node windows/report-smoke.mjs` for a loopback native client check. These tests do not operate the field laptop.
