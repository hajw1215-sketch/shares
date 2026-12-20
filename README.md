[![ShareS — Same total. New build? Replay a failed kiosk update.](docs/banner.png)](https://hajw1215-sketch.github.io/shares/)

**[Open the device dashboard](https://hajw1215-sketch.github.io/shares/)** · [Replay a signed repair](#replay-a-signed-repair) · [v0.3.0 downloads](https://github.com/hajw1215-sketch/shares/releases/tag/v0.3.0) · [Read the experiment](https://dev.to/_3c507e8a3e1e03e5f5ce5/the-kiosk-showed-1250-did-the-patch-actually-run-o6l) · [Give feedback](https://github.com/hajw1215-sketch/shares/issues/1)

ShareS lets you monitor a kiosk, reject a broken WebAssembly release and check which build actually serves orders.

## Monitor a device

[Open the dashboard](https://hajw1215-sketch.github.io/shares/) and choose **Kiosk 01**. Click **Apply repair**. The total stays at $12.50 while the active payload changes from `ab860b22` to `1f6b2428`. Open the full SHA-256 to compare builds. Disconnect a simulated kiosk, filter by **Offline**, then reconnect it.

| Mode | Data and controls |
| --- | --- |
| Browser demo | Three simulated devices use bundled WebAssembly. Repair, replay and disconnect affect only this tab. No device credentials or network access to an agent. |
| Local sandbox | A real field agent runs an isolated kiosk worker on your computer. The sandbox signs prewritten releases with an ephemeral key. |
| Paired monitoring | Poll up to 12 configured agents over pinned mutual TLS. Read-only status and journal access. No deployment, testing or restart buttons. |

### Start the local dashboard

Use Node.js 22+ in a fresh checkout. No Python, AI account or second machine is needed for the sandbox.

```sh
git clone https://github.com/hajw1215-sketch/shares.git
cd shares
npm ci --ignore-scripts
npm run dashboard
```

Open the printed `http://127.0.0.1` URL on the same computer. Use **Replay failed update** to return to the baseline and reject the broken candidate again. Stop with Ctrl+C. Use a trusted computer, since other local users may be able to reach this loopback service. Keep the port private.

### Monitor paired agents

After [pairing your devices](#use-a-second-laptop) and starting each field agent, run the dashboard from the checkout. Each argument is a pair root containing its private `developer` directory. Give each field agent its own pair. Omit the second flag for one device.

```sh
npm run dashboard -- --pair "/path/to/pair-a" --pair "/path/to/pair-b"
```

- The dashboard labels devices with the first eight characters of their TLS certificate fingerprint. The **active build** uses the separate module digest. Authentication uses the full certificate pin. The monitor reads the TLS identity without loading the release signing key.
- Each device is sampled every two seconds, with at most one read cycle in flight per device. The browser refreshes every two seconds. Network errors hide the current build and price. A reading older than ten seconds is marked offline. **Idle** means the agent has no release. **Worker down** means the agent responded but the worker could not report its state.
- The connection strip shows the last 30 reads for the selected device. Empty slots have no observations. Green means the agent responded, even if its worker stopped. Stripes indicate a missing response.
- The issue count covers up to 50 retained journal entries per reachable agent. History may include rejected candidates even after a repair. The feed records the last 30 changes observed in this tab, using local observation times. Short transitions between samples can be missed. The dashboard never sends raw logs or device credentials to the browser.
- For an offline walkthrough, download [ShareS-0.3.0.html](https://github.com/hajw1215-sketch/shares/releases/download/v0.3.0/ShareS-0.3.0.html) or run `node tools/offline.mjs ShareS-0.3.0.html`. External links require connectivity.

## Try the order lab

**Did the fix run, or did the kiosk just keep the old version?** Both can display `Total 12.50`. ShareS checks which signed WebAssembly module is active and replays the exact input that failed.

Choose **No discount** in the [order lab](https://hajw1215-sketch.github.io/shares/lab.html). The candidate, the live kiosk and the expected price all say **$15.00**. Should this update ship?

1. **Release checks** shows that the candidate passed just one of four orders. The other three catch a discount added instead of subtracted. The kiosk keeps the baseline.
2. Click **Apply repair**. Four checks pass and the active build changes from `ab860b22` to `1f6b2428`. The receipt still says **$15.00**.
3. Run the signed trial below to verify the same payloads with a separate field process. The browser alone runs bundled WebAssembly locally, without a device, signing keys or model access.

For an offline demo, open [ShareS-lab-0.3.0.html](https://github.com/hajw1215-sketch/shares/releases/download/v0.3.0/ShareS-lab-0.3.0.html) in a browser. To build it from source, run `node tools/offline.mjs ShareS-lab-0.3.0.html lab` with a new output filename.

## How the Node.js prototype works

The developer process runs the Codex CLI, compiles a proposed repair and signs the release. The field agent runs a small pricing function and keeps the last healthy version if the candidate fails.

**Tested on one Windows laptop** with separate processes over loopback. The two-laptop instructions below are for testing. A run on two physical machines is still unverified.

```text
Developer process                                 Field agent
Codex CLI ← failed source + observed case   ←───  bounded error journal
    ↓                                             ↑
WAT → compile → sign  ───── mutual TLS ────────→  verify → isolated worker
    ↑                                             ↓
compare revision, digest and live results   ←───  test → activate or keep healthy build
```

## Try it on one computer

With Node.js 22+ and npm, run the [repair test](test/repair.test.mjs) from the checkout. It uses a fixed proposal in place of a model call. No AI account or second device is required.

```sh
git clone https://github.com/hajw1215-sketch/shares.git
cd shares
npm ci --ignore-scripts
node --test --test-name-pattern="one proposal uses only" test/repair.test.mjs
```

The test checks that two items at 750 cents with a 250-cent discount cost **1,250 cents**. The [broken module](examples/kiosk.broken.wat) adds the discount instead. The agent rejects the 1,750-cent result, keeps the baseline and then verifies the repaired revision.

## Replay a signed repair

After the Node.js setup above, use Python 3.10+ in a virtual environment with a private home directory. Run these commands at the repository root. If Python is installed under another name, set `SHARES_TEST_PYTHON` to its executable path.

```sh
python -m pip install -r tools/requirements.txt
npm run replay
```

The command starts a temporary field agent on loopback. It signs and sends three releases over mutual TLS, retrieves the failed order, applies [the bundled repair](examples/kiosk.repaired.wat), then checks the running build and replays the order. It makes no model request. On normal completion it stops the agent and removes the temporary identities.

| Step | Payload prefix | Evidence in the JSON result |
| --- | --- | --- |
| Seed | `ab860b22` | `baseline.revision` names the initial active build. |
| Reject | `af9754f7` | The candidate returns 1750 instead of 1250 cents. `rejected.restored` equals `baseline.revision`. |
| Verify | `1f6b2428` | `verified.active` names a different revision. `verified.corrected.actual` is 1250 for the same input. |

`sourceOrigin` is `bundled-wat`. The eight-character prefixes help compare the browser and CLI results. The Node.js check uses the full payload digest. A test runs both against the same fixtures. The browser checks four visible orders. The agent runs its own pricing checks and replays the failed input.

To save the JSON locally, run `node developer/trial.mjs --local --sample > replay.json`. The sample flag only works with `--local` and cannot be combined with `--ai`.

### Run the full suite and receipt demo

With the dependencies above installed, run the following commands.

```sh
npm test
node developer/demo.mjs
```

The tests use injected proposals and a bundled repair. The small receipt-template demo uses local pipes and a scripted correction. Both run without a model account. The TLS fixture tests require Python with the dependency above.

### Try a live repair

Sign in to a native Codex CLI on the developer PC. This command requests one model turn and uses your account allowance. It creates temporary identities, runs the packaged field agent on loopback, then stops it and removes the temporary pair.

```sh
npm run trial -- --local --ai
```

Read the [trial summary](developer/trial.mjs) in three steps.

| Check | What to look for |
| --- | --- |
| Failure reproduced | `rejected.actual` is 1750 and `rejected.expected` is 1250. |
| Baseline preserved | `rejected.restored` matches the baseline revision. |
| Repair verified | `verified.active` names the repair. The agent reports the expected release digest and `verified.corrected.actual` is 1250 for the original input. |

The [verification code](developer/repair.mjs) reads the active revision and digest before and after testing. The [trial tests](test/repair-trial.test.mjs) also cover a mismatched digest and a missing replay.

## Use a second laptop

Use an empty test agent on the same private IPv4 subnet. In PowerShell on the developer PC, substitute the laptop's current address. Choose a new folder outside the checkout.

```powershell
$pair = Join-Path $env:USERPROFILE "shares-pair"
python tools/pair.py --address <laptop-ipv4> --out $pair
```

Transfer only the generated `field` folder through a trusted channel to a private folder on the laptop. It includes its own TLS identity and the verification key. Keep `developer` on the PC. On Windows with Node.js 22+, open `start-field.cmd`. Alternatively, from inside the copied folder run `node --env-file=field.env app/field/main.mjs --lan`. When the listener is ready, run this on the developer PC.

```powershell
npm run trial -- --pair "$pair" --ai
```

The developer folder keeps the diagnosis and generated WAT in a unique trial directory. A trial requires an empty agent. For incremental work use `node developer/repair.mjs --help`. Run individual commands from the private developer folder using `node --env-file=developer.env <absolute-path-to-repair.mjs> ...`. Use `recover` to reconcile a missing diagnosis reply, or `verify` after an uncertain release. Stop the field process with Ctrl+C.

## Trust and scope

- The live trial sends the failed WAT, revision, one numeric failure and pricing contract to Codex. It defaults to `gpt-6.2-sol` at medium effort. Set `SHARES_CODEX_BIN` to the native executable's absolute path or `SHARES_CODEX_MODEL` to an available model. Use synthetic inputs only.
- The LAN listener checks the local subnet and mutual TLS. The repair client also pins the server certificate. A pair expires after 90 days. Generate a new pair after expiry or address changes. **Keep identities outside Git.** The explicit `--external` flag in place of `--lan` removes the subnet check. This increases exposure to trusted certificate holders. Keep the trial on a private network.
- The kiosk accepts receipt templates and small, stateless `quote(i32, i32, i32) -> i32` modules. Inputs are nonnegative integer quantities and cents whose product fits a signed 32-bit integer. The worker rejects imports, memory and start functions. It has a two-second execution budget. The live tests include fixed cases, randomized cases and the latest failed input.
- This prototype stores active state and up to 50 journal entries in memory. Restarting the agent clears them. General app installation, persistent rollback across reboots, fleet management and durable replay protection are outside this demo's scope.

## What evidence would you want?

[Tell us how you identified the active version](https://github.com/hajw1215-sketch/shares/issues/1). Please use invented examples only. Keep keys, addresses and real logs private.

Want to contribute? [Help explain the capped discount on the receipt](https://github.com/hajw1215-sketch/shares/issues/2). You can try the task in a browser with synthetic orders and run its tests with Node.js.

To change the browser examples, edit the WAT files in [examples](examples), run `node tools/build-browser.mjs`, then run `node --test test/browser.test.mjs`. Commit the generated `docs/modules.js` with your change.

Testing text filters instead? [RedactDiff](https://github.com/hajw1215-sketch/pii-guardrail-evals) finds a newly missed ticket even when overall accuracy improves.
