# Dispatch · Build on one PC, test on another

One vehicle has several delivery offers. Each offer has a time window, a fee and an operating cost. Choose a compatible set with the highest net revenue. A delivery may start exactly when the previous delivery and turnaround finish.

## Run locally

From the root of the **preview/agent-v2** source checkout, use Node 22 or later and npm 10 or later.

```sh
npm ci --ignore-scripts
npm run dispatch:build
node --test test/dispatch.test.mjs
```

The build writes two WebAssembly modules, the corrected policy and test results to `projects/dispatch/dist/`. This offline command uses bounded search. The live two-PC flow below can use a local model.

| Source file | Responsibility |
| --- | --- |
| [orders.ts](orders.ts) | Keep up to 12 offers sorted by finish time. |
| [planner.ts](planner.ts) | Use binary search and weighted interval scheduling to maximize profit. |
| [policy.ts](policy.ts) | Hold two deliberately incorrect rules for the repair exercise. |

The first version adds operating cost and rejects an exact turnaround. The corrected version subtracts cost and accepts an exact turnaround. A separate exhaustive subset search provides the expected values. The supplied WebAssembly modules have no imports. Only the two pinned module digests can run.

## Connect a registered laptop

1. Follow [host and Codex setup](../../AGENT.md). Use the source checkout with dev dependencies. Choose one registered AI-enabled browser with no linked native Inbox. This project runs in a browser worker. The Windows Inbox binary does not run it.
2. Before starting the host, set `$env:SHARES_DISPATCH = '1'` in the same PowerShell window as the existing host and guest settings. For a local model, configure the existing llama.cpp or Ollama provider. The project does not send cases to a cloud model.
3. Ask Codex to check `shares_dispatch_status` with `{}`, confirm the device, then call `shares_dispatch` with `{}`. Reload the guest page once after upgrading. On the laptop, use [device approval](../../AGENT.md#one-device-approval-across-projects) or **Allow Dispatch only**. Leave the browser open.
4. Watch the run on the laptop or run `node tools/dispatch-monitor.mjs` on the developer PC. Open the printed loopback URL. Add `?ko` for Korean. The monitor shows live test counts and phase timings without device names, addresses or credentials. It cannot submit jobs.
5. Call `shares_dispatch_status` again. A successful run shows `verified` and pass counts of 1/96, 96/96 and 4096/4096. Ask for another run. Check for `priorApproval: true` and a new request ID. Each trial intentionally starts from the broken fixture so the regression is repeatable.

To stop a job call `shares_dispatch_cancel` with its `id`, or use **Stop this run** on the laptop. To withdraw the saved permission, revoke device approval or the Dispatch-only grant. Removing the registration or disabling its AI permission also removes this approval. The Dispatch-only grant is specific to the reviewed project builds. Device approval covers all supported browser projects within the same capability. The offer expires after an hour. Once started, a job has three minutes and stops on disconnect.

## How the host checks a fix

The host verifies the first result, including the digest of all 96 cases, before proposing any changes. A local model can select one of four combinations of the two policy edits. The compiler only receives reviewed source and fixed replacements. If the proposal cannot pass, the build checks the other permitted combinations. The receipt distinguishes `local-model` from `bounded-search`.

The laptop compares the new build with the original 96 schedules. It then runs 4,096 new schedules of 12 offers each. The exhaustive checker considers all 16,777,216 subsets including empty selections. The host repeats the check independently and compares all result digests. This is a comparison with a browser's reported results, not hardware attestation.

The host stores receipts and policy changes under its private center directory. No user directories, arbitrary scripts or external repositories are accepted as project inputs. No program is installed on the laptop.
