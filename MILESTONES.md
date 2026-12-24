# Building ShareS across two PCs

The goal is to let one AI work on a second computer, see what happened there, and use that evidence to improve the next attempt. A laptop should be able to participate without its own AI model or API key.

## First two-PC result · A report saved on the receiving laptop

**Verified with a registered browser and a separate host.** The host sent a daily sales request through the ShareS adapter for Codex. The laptop calculated a four-row café example locally. After a person approved the save, the browser wrote a TXT file, read it back and reported success to the host.

| What we checked | Result |
| --- | --- |
| Can the laptop reconnect without a new code? | Yes, using its registered browser profile. |
| Can the host tell when the laptop is ready? | Yes. Connection and permission to receive tasks are separate states. |
| What did the sample produce? | Daily totals of 20,500 and 21,500 KRW, totaling 42,000 KRW. |
| What did the host receive? | A status receipt for the matching request. The report, source rows and save path stayed on the laptop. |

**What broke on the first try?** The first request expired while waiting for a receiver. Later, the browser was connected with incoming tasks switched off. The host now reports both states, and the browser offers a button to enable delivery. The successful retry took 48 seconds from offer to receipt, including the time spent approving the save.

![Browser preview of the four-row café report with approval and decline buttons](assets/report-preview.png)

*Screenshot from an isolated browser test using the same sample. The two-PC result above comes from the live task receipt. The host relies on the laptop's readback check.*

[View preview source](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2) · [Reproduce the report test](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/AGENT.md) · [Stable download](https://github.com/hajw1215-sketch/shares/releases/tag/v1.8.0)

## v2.1 preview · Fix a checkout calculation and test it again

**Verified in isolated Chromium. The separate laptop run is pending.**

Three items at 500 cents each, with a 250-cent discount, should cost 1,250 cents. The deliberately faulty [checkout function](https://github.com/hajw1215-sketch/shares/blob/7c898f478bf04605e04110e57ee46727786ee3af/examples/kiosk.broken.wat) charged 1,750 cents. It added the discount. Subtraction alone would still let a large discount produce a negative total.

| Step | Result |
| --- | --- |
| Browser runs the first WebAssembly build | 2 of 8 orders pass |
| Local Qwen model receives the failing cases | Selects subtraction and a minimum total of zero |
| Host edits the WAT source and recompiles | All 72 checks pass before delivery |
| Browser runs the new build against the original orders | 8 of 8 pass. The first total is 1,250 cents. |

![Isolated Chromium run showing the before and after counts and build IDs](assets/checkout-preview.png)

*The screenshot comes from the isolated test. The host and browser ran on one PC. The v2.0 report test above used two physical devices.*

### Scope and next check

The browser uses an in-memory worker. One approval covers the example, one retry and a baseline check if needed. The model selects between four permitted combinations of arithmetic edits. A bounded search takes over if the model is unavailable or its proposal fails. The receipt identifies which one produced the accepted edit.

The next check is to reproduce the initial failure and the corrected result on the same registered second PC. Success requires two different build IDs and matching results on the host. A passing baseline alone counts as recovery. The experiment does not install a replacement application or run arbitrary projects.

[Run the checkout experiment](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/AGENT.md#checkout-experiment) · [Compiler and worker](https://github.com/hajw1215-sketch/shares/commit/c0650a6) · [Codex and browser integration](https://github.com/hajw1215-sketch/shares/commit/7c898f4)
