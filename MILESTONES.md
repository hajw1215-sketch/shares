# Building ShareS across two PCs

The goal is to let one AI work on a second computer, see what happened there, and use that evidence to improve the next attempt. A laptop should be able to participate without its own AI model or API key.

## v2.4.0 preview · A festival poster built on a second PC

[Try the editor](https://hajw1215-sketch.github.io/shares/poster-studio/) · [Recording](https://raw.githubusercontent.com/hajw1215-sketch/shares/main/assets/afterglow-240.mp4) · [Receipt](assets/afterglow-240.json) · [Source and replay instructions](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/tools/workspace)

Afterglow deliberately lengthens a title in one source file. On the first build, the layout used the preferred letter width even when it exceeded the available space. Seven tests caught it. On the host, Qwen2.5-1.5B-Instruct Q4_K_M wrote a single expression in a different file. The registered laptop applied it and passed all twelve tests.

In this recorded trial, measured from host validation, repair began at 2.552 s, patching at 7.527 s and verification completed at 10.421 s. This excludes setup and model loading. The second browser returned two sample poster previews. The host independently compared source and compiled module digests and numeric outputs. Human review covered the two previews. The model received text and failed cases only.

A project manifest declares the optional initial edit, tests, repair location and contract. The isolated browser workspace requires its own revocable permission. An existing approval for the built-in labs does not open this capability.

## v2.3.1 preview · One browser approval across projects

A registered browser can opt into repeated builds, tests and retries across reviewed ShareS projects. The host still validates the permitted artifacts. The approval excludes shell commands, personal files, screen sharing and native installations.

### December 30 · Three repairs on a second physical laptop

The main PC ran Qwen2.5-1.5B-Instruct Q4_K_M locally. The laptop reconnected with its existing browser approval. The host monitored one sequential trial, from the first request to the last verified result in 51,248 ms. The [full recording](assets/laptop-ai.mp4) includes the introduction and end screen. The [JSON results](assets/laptop-ai.json) omit connection details. This is a single trial with seeded bugs and a small set of permitted source edits.

| Project | Host model selection | Laptop result | Elapsed from start |
| --- | --- | --- | ---: |
| Moru | Multiply by quantity and use a fluid layout | 32/36 → 36/36 at 360, 768 and 1080 px | 26.976 s |
| Dispatch | Subtract operating cost and allow an exact handoff | 1/96 → 96/96 and 4,096 extra schedules | 42.869 s |
| Checkout | Subtract the discount and clamp the total at zero | 2/8 → 8/8 after 72 checks on the host | 51.248 s |

Each job recorded both prior approval and device approval. We matched the model response times and choices to the host’s saved patches and the returned build digests. All three used the model’s proposal. No fallback search was needed. Moru completed the second and third viewports that previously timed out. Passing once does not establish a timeout rate or prove that arbitrary applications can be repaired.

[Set up the optional CPU adapter](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/AGENT.md#run-the-three-projects-with-embedded-qwen) · [한국어 자막 영상](assets/laptop-ai-ko.mp4)

### December 29 · Local browser recovery and retest

Two separate process tests on a Windows host measured **9.1 seconds** to bring back its guest tunnel and **12.2 seconds** to restore the server and tunnel together. We checked the guest script over HTTPS after each interruption. These timings describe one setup with a per-user logon task. We started the task through Task Scheduler and have yet to measure a full reboot.

For a separate local Chromium test we shut down the guest API for eight seconds, recreated the service on the same port and left the browser open. The host saw the browser again **10.684 seconds** after shutdown. The browser reused its grant for Moru, Dispatch and Checkout. The test counted one approval across the entire session and revoked it at the end. It started the projects after reconnection. Resuming a partially completed build remains untested.

[Watch the uninterrupted local run and the shop demo](https://raw.githubusercontent.com/hajw1215-sketch/shares/main/assets/projects-qa.mp4) · [Compare both local runs](assets/projects-recovery.json)

All three projects used bounded search in these runs. The test compared permitted source changes without a model. In a separate storefront test the corrected order returned ₩11,000 without horizontal overflow at nine widths from 360 to 1,440 px. The second-laptop results below are from an earlier run.

### December 24 · Earlier registered laptop trial

One device grant covered **Checkout** and **Dispatch** in the same registered browser. The two projects started with saved device approval. The host model selected the permitted fixes. Checkout went from 2/8 to 8/8. Dispatch went from 1/96 to 96/96 and passed 4,096 additional schedules. The grant survived a host restart. [Laptop results](assets/device-trial-231.json)

Moru returned its 360 px measurements but timed out at the next viewport on two attempts. We changed the renderer to create a separate sandbox for each viewport so a delayed load from a previous frame cannot receive the new message port. The [renderer change](https://github.com/hajw1215-sketch/shares/commit/1049f4e) passed the local three-project test. We keep local and laptop results separate.

### Local browser trial

In a local Chromium integration run, one approval covered three successive tasks. We counted browser approval requests and checked the host receipts. The first job was queued before the click. The next two started with the saved grant.

| Project | Before repair | Retest | Additional check |
| --- | ---: | ---: | --- |
| Moru pickup | 32/36 | 36/36 | Three viewports |
| Dispatch | 1/96 | 96/96 | 4,096 new schedules |
| Checkout | 2/8 | 8/8 | Host compared the returned values |

The [three-project command](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/project-trial.mjs) also passed in a second local browser test. The shop used bounded search over the permitted edits. The local model supplied the successful choices for Dispatch and Checkout. [Run summary](assets/projects-231.json)

![Local QA browser showing device approval active and all three projects checked](assets/projects-231.png)

### Previous single-project permission

Before device opt-in, the laptop reused its existing Dispatch-only permission after upgrading. The host model chose the two permitted edits. Retesting and the additional 4,096 schedules passed in 9.277 seconds from build to verification. We rebuilt the saved source and compared all result hashes. This check verifies compatibility with the earlier project grant.

[Device approval guide](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/AGENT.md#one-device-approval-across-projects) · [Laptop Dispatch receipt](assets/dispatch-231.json)

## v2.3 preview · Moru coffee pickup

Moru has a TypeScript storefront, an order service and a browser test. The recorded integration trial ran in a local Chromium browser on the host. It exercises the same browser worker and guest API used for a registered laptop. The video concludes with a separate checkout in the standalone shop.

| Rendered width | Initial checks | Recheck | What changed |
| --- | ---: | ---: | --- |
| 360 px | 10/12 | 12/12 | The cart total and a 100 px horizontal overflow |
| 768 px | 11/12 | 12/12 | The cart total |
| 1080 px | 11/12 | 12/12 | The cart total |

The two initial defects were deliberate. The local model selected quantity pricing and a flexible minimum width from four allowed combinations. ShareS verified both build hashes. The recorded local trial took 17.054 seconds from the first build through verification. A separate fallback run passed the same checks using bounded search.

Each build produced three orders, three duplicate retries with no new order and three receipt lookups. The test checked the discounted cart at ₩11,000, then removed one latte before placing a ₩6,500 order. The standalone checkout kept both lattes and confirmed ₩11,000 at nine widths from 360 to 1440 px.

During integration we also found an unintended issue. The three browser frames reused one order key, so the server treated distinct orders as retries. Scoping keys to each frame fixed this while preserving duplicate protection within a frame.

The browser measures rendered content width and checks the hit target at the center of the checkout button. It returns test results without sending desktop images. The reviewed task is limited to the sample application and its two build variants.

[Source and instructions](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/cafe) · [Local run data](assets/moru-qa.json) · [English video](assets/moru-qa-en.mp4) · [한국어 영상](assets/moru-qa-ko.mp4)

## v2.2 preview · The laptop found 95 failures. The host rebuilt the project.

One vehicle must choose among overlapping deliveries. The test project contains two intentional defects. It adds operating costs to revenue and rejects a delivery that starts exactly when the vehicle is ready. These bugs interact when a profitable combination includes two consecutive trips.

The developer PC compiled three AssemblyScript files into WebAssembly. A registered laptop ran the project in an isolated browser worker and reported the failing cases. A local model selected the two edits from four permitted combinations. The host applied the edits, rebuilt the module and sent it back. No logs or patches were copied by hand.

| Trial | Approval | First build | Corrected build | New schedules | Build to verification |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | Approved on laptop | 1/96 | 96/96 | 4,096/4,096 | 11.520 s |
| 2 | Reused | 1/96 | 96/96 | 4,096/4,096 | 7.380 s |
| 3 · recorded | Reused | 1/96 | 96/96 | 4,096/4,096 | 7.807 s |

Each run intentionally began with the same broken revision. The stress test checked all subsets of twelve orders across 4,096 schedules, totaling 16,777,216 subsets per run. The browser and host compared the planner with an exhaustive search. Rebuilding from the recorded policy reproduced both build digests and all three test digests. Times are measurements from this setup and exclude the initial approval.

[English video](https://raw.githubusercontent.com/hajw1215-sketch/shares/main/assets/dispatch-en.mp4) · [한국어 영상](https://raw.githubusercontent.com/hajw1215-sketch/shares/main/assets/dispatch-ko.mp4) · [Sanitized results and timings](assets/dispatch-results.json) · [Source and instructions](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/dispatch)

The screen recording shows the host's live monitor. It contains no footage of the laptop desktop. The saved grant covers this registered browser and the two pinned builds of this project. The browser needs to stay open. The user can revoke approval. No general-purpose shell or file access is granted.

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

**Verified on two PCs.** A registered laptop returned the failing values. After one approval, the host selected a fix with a local model, rebuilt the module and sent it back. The same laptop ran all eight orders again without a second prompt.

Three items at 500 cents each, with a 250-cent discount, should cost 1,250 cents. The deliberately faulty [checkout function](https://github.com/hajw1215-sketch/shares/blob/7c898f478bf04605e04110e57ee46727786ee3af/examples/kiosk.broken.wat) charged 1,750 cents. It added the discount. Subtraction alone would still let a large discount produce a negative total.

| Step | Result |
| --- | --- |
| Browser runs the first WebAssembly build | 2 of 8 orders pass |
| Local Qwen model receives the failing cases | Selects subtraction and a minimum total of zero |
| Host edits the WAT source and recompiles | All 72 checks pass before delivery |
| Browser runs the new build against the original orders | 8 of 8 pass. The first total is 1,250 cents. |

![Isolated Chromium run showing the before and after counts and build IDs](assets/checkout-preview.png)

*This screenshot illustrates the isolated Chromium test. The table below comes from a separate run on the registered laptop.*

### Two-PC results

Prices are in cents. The two columns identify the first twelve characters of each build’s SHA-256 digest.

| Order | Expected | First · `b93cb513811b` | Retry · `45ba4d7608d6` |
| --- | ---: | ---: | ---: |
| 1 | 1,250 | 1,750 | 1,250 |
| 2 | 0 | 1,600 | 0 |
| 3 | 900 | 900 | 900 |
| 4 | 0 | 125 | 0 |
| 5 | 0 | 720 | 0 |
| 6 | 595 | 605 | 595 |
| 7 | 0 | 0 | 0 |
| 8 | 5,928 | 6,048 | 5,928 |

The host received the two results 2.252 seconds apart in this run. That interval excludes approval time. Recompiling the saved sources on the host reproduced both digests and all 16 reported values. The corrected module also passed 882 additional checks on the host, including discounts greater than the order total.

### Scope

The browser uses an in-memory worker. One approval covers the example, one retry and a baseline check if needed. The model selects between four permitted combinations of arithmetic edits. A bounded search takes over if the model is unavailable or its proposal fails. The receipt identifies which one produced the accepted edit.

The receipt recorded `local-model` and `verified`. Neither fallback search nor baseline recovery was needed. The result covers the bundled pricing function in a browser worker. It does not demonstrate arbitrary project deployment, native Windows execution or independent hardware attestation.

[Run the checkout experiment](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/AGENT.md#checkout-experiment) · [Compiler and worker](https://github.com/hajw1215-sketch/shares/commit/c0650a6) · [Codex and browser integration](https://github.com/hajw1215-sketch/shares/commit/7c898f4)
