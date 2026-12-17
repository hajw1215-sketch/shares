[![ShareS — Same total. New build? Replay a failed kiosk update.](docs/banner.png)](https://hajw1215-sketch.github.io/shares/)

**[Run the browser demo](https://hajw1215-sketch.github.io/shares/)** · [Node.js quickstart](#try-it-on-one-computer) · [Read the experiment](https://dev.to/_3c507e8a3e1e03e5f5ce5/the-kiosk-showed-1250-did-the-patch-actually-run-o6l) · [Give feedback](https://github.com/hajw1215-sketch/shares/issues/1)

**Did the fix run, or did the kiosk just keep the old version?** Both can display `Total 12.50`. ShareS checks which signed WebAssembly module is active and replays the exact input that failed.

In the browser, click **Apply repair** and watch **ACTIVE** change from `baseline` to `repaired`. Try the order with a discount larger than the purchase. The demo runs three bundled modules and a prewritten fix locally. It requires no account or installation.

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

### Run the full suite and receipt demo

Add Python 3.10+ with a private home directory. In a Python virtual environment, run the following commands. Use `python3` on Unix if needed.

```sh
python -m pip install -r tools/requirements.txt
npm test
node developer/demo.mjs
```

The tests use injected proposals. The small receipt-template demo uses local pipes and a scripted correction. Both run without a model account. The TLS fixture tests require Python with the dependency above.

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
