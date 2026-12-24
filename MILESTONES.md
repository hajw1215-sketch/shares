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

## Next experiment · Can the host fix a failure seen only on the laptop?

The next milestone is a small test project with a reproducible failure on the receiving machine. The Windows client has been tested in an isolated environment. The full development cycle below still needs a two-PC trial.

1. Build a versioned change on the developer PC.
2. Run the approved project test in an isolated workspace on the laptop.
3. Return a failure summary and test result with secrets removed.
4. Have the host AI revise the code, rebuild and repeat the same test.
5. Verify the corrected behavior on the laptop. If the retry limit is reached, restore the last working version and report the remaining failure.

We will count this as a success when the same test fails on the first build and passes on the corrected build on the second PC, with no manual copying of logs or patches. The current preview supports daily and product reports with local approval. It provides no general remote shell.
