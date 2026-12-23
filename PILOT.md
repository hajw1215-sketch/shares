# ShareS pilot on two test PCs

Can the management PC still identify the right build after the field agent restarts? Use a **spare kiosk with no customer traffic** and synthetic orders. This guide uses the [current main branch](https://github.com/hajw1215-sketch/shares/archive/refs/heads/main.zip). The new pilot command is not in the v1.5.0 installer.

[Try the browser simulation first](https://hajw1215-sketch.github.io/shares/?pilot=1) · [한국어 실습](PILOT.ko.md) · [Report a result](https://github.com/hajw1215-sketch/shares/issues/1)

## Choose a stopping point

| Test | Where it runs | Evidence |
| --- | --- | --- |
| Guided demo | One browser tab | Compare the original, restarted and restored build IDs |
| Local rehearsal | Separate processes on one PC | Rejected update, worker recovery, two process restarts and rollback |
| Read-only check | One authenticated pair | Connection, quote status, version changes, timing |
| Optional deployment | Empty, dedicated LAN test agent | Failed order replay and a persisted verified build |

### Prepare the management PC

The examples use PowerShell. Use Node.js 22+ on both PCs and Python 3.10+ on the management PC. From the extracted project root, run the following. Use a fresh virtual environment.

```powershell
npm.cmd ci --ignore-scripts
python -m venv "$HOME\shares-pilot-venv"
$python = "$HOME\shares-pilot-venv\Scripts\python.exe"
& $python -m pip install -r tools/requirements.txt
$env:SHARES_TEST_PYTHON = $python
npm.cmd run pilot -- --local
```

The rehearsal uses temporary loopback identities and no existing pair. It injects a worker stop into its own temporary process only. Look for `"result": "pass"`. No LAN access is required after dependencies are installed.

### Pair a dedicated field PC

If you already have an approved pair, use its folder and skip creation. Otherwise replace the sample address with the test PC's private IPv4 address on the same subnet. Keep the pair outside the checkout, in a private directory.

```powershell
$pair = Join-Path $HOME "shares-pilot-01"
& $python tools/pair.py --address 192.168.1.42 --out $pair
```

Transfer **only the generated field folder** privately to the field PC. Never post a pair, QR, invitation or environment file. On the field PC, open the transferred folder and run the following.

```powershell
node --env-file=field.env app/field/main.mjs --lan
```

Wait for `Kiosk listener ready.` Keep this terminal open. Limit access to the management PC on your private network. Do not expose port 8443 to the Internet. For different sites use the [existing private VPN workflow](README.md#connect-a-branch-over-a-private-vpn) with a new routed pair and `--external`. Do not run the LAN drill on a routed pair.

### Observe without deploying

Back on the management PC, use the pair root, not its developer subfolder.

```powershell
node tools/pilot.mjs --pair "$pair" --checks 6
```

This sends only authenticated status requests. It does not read the release signing key, request diagnostic logs or change a module. It samples every two seconds after the previous response. Use 1–120 checks. The printed report includes counts, timings and a local/private-peer classification. It omits addresses, device names, build digests, keys and raw logs.

- **connected-empty** means the agent answered but has no build. It proves connectivity only.
- **stable-quote** means all replies showed the same build and the expected $12.50 quote. Check the live ID separately before approving a deployment.
- **review** means the connection, version or quote changed or failed. Stop and check the local console, configured pair and network. Exit code 2 requests review. Exit code 1 means setup or execution failed.

Stop here for an observation-only pilot. An address alone cannot establish that two physical machines were used.

### Optional LAN test with a fresh, empty pair

Only do this on a dedicated spare device you are authorized to change. Stop the empty field agent with Ctrl+C, then run this in the field folder.

```powershell
node --env-file=field.env app/field/main.mjs --lan --drill --auto-recover
```

On the management PC, run the following.

```powershell
npm.cmd run trial -- --pair "$pair" --drill
node tools/pilot.mjs --pair "$pair" --checks 6
```

The trial seeds the baseline, submits the known failing sample and verifies the repair. Keep the detailed receipt private. Type `drill` only at the test field terminal to stop the sample worker. Wait for recovery and repeat the read-only check. Stop and restart the field agent normally with `--lan`, then compare the active build ID and $12.50 quote on the [paired dashboard](README.md#two-pc-recovery). For rollback use the [management server](README.md#fleet-operations) with explicit update permission. A separate OS reboot requires a maintenance window.

**Finish** by closing the test processes with Ctrl+C. Keep operational identities private and separate. Retire disposable pairs on both hosts under your local policy. Do not reuse them for production.

**One useful reply** is enough. In [issue #1](https://github.com/hajw1215-sketch/shares/issues/1), say which path you tried, the last step that worked and one missing signal. Use a generic label such as *two PCs / LAN / connected-empty*. Share no customer data, addresses, exact locations, identifiers, logs, files or screenshots.
