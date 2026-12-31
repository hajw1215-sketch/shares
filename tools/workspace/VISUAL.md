# Visual repair agent

[한국어 사용법 및 검증 결과](VISUAL.ko.md)

ShareS builds an approved TypeScript project in a second browser, measures the rendered app, generates edits on the host and deploys one complete revision. The laptop needs a registered browser tab. It needs no AI account, compiler installation or desktop agent.

## Reproduce the measurements offline

Use Node.js 22.15 or newer. A replay rebuilds both versions, checks the source and bundle hashes, compares every returned value and decodes both WebP images to repeat the pixel tests. It cannot authenticate a physical device or reproduce the original model session.

```sh
git clone --single-branch --branch preview/agent-v2 https://github.com/hajw1215-sketch/shares.git
cd shares
npm ci --ignore-scripts
npm ci --prefix tools/workspace --ignore-scripts
npm run test:workspace
node tools/workspace/replay-visual.mjs projects/meter-board projects/meter-board/verified
```

## Start a new run on two PCs

Follow [the host and guest instructions](README.md#run-a-new-repair-between-two-pcs) with the current workspace dependencies. Use the local Qwen adapter and a registered browser with development workspace permission. Keep management on loopback. The project and the screen checks run in the approved workspace only. An older tab missing the requested renderer will not receive the job. With automatic reconnection, an idle guest can pick up new UI versions on a host with both `SHARES_WORKSPACE=1` and `SHARES_FRAME=1`.

In a second shell, use the exact registered label and a new output directory for each job.

```powershell
npm run agent:visual -- projects/afterglow/visual "Test laptop" ./poster-result
npm run agent:visual -- projects/meter-board "Test laptop" ./meter-result
npm run agent:visual -- projects/night-express "Test laptop" ./ticket-result
```

Review `receipt.json`, `repair.diff`, the exported source files and `screen-0.webp` / `screen-1.webp`. A clean first run has no edit or second capture. Never publish private code, customer data or real device identifiers. Only reviewed demo content is used here.

## How it works

1. The host builds the baseline in a separate worker. The receiver saves the source, builds it in its own worker and runs numeric cases in QuickJS WebAssembly. The application draws onto its own canvas. The receiver sends a **416 × 520** WebP of that canvas and numeric outputs. No desktop or other browser tab is captured.
2. The host checks build identity and all outputs. Its WebP decoder measures color coverage in specified rectangles. Local Qwen receives the measured counts, failed cases, requirement and relevant TypeScript function. The model reads text and measurements. It does not process raw images.
3. To locate a fault, the host temporarily varies individual expressions in isolated local copies and observes which test outputs change. Diagnostic builds never go to the laptop. Ambiguous locations stop the run. No list of replacement formulas is provided.
4. For each failed requirement the model writes a new expression. Up to three proposals per location are checked against the permitted syntax and existing tests. A proposal cannot break a passing numeric case. Only a combined build passing the public checks and the withheld host cases is sent.
5. A fresh delivery ID binds the complete source snapshot to one retry in the same approved session. The receiver rebuilds the whole revision and renders again. A missing or malformed image, stale failed screen, mismatched result, cancellation, revocation or disconnect prevents verification. Failed retests stop the run. Production files are never overwritten. The workspace retains its latest test copy.

## Bring another project

Start from [Meter Board](../../projects/meter-board/workspace.json) or [Night Express](../../projects/night-express/workspace.json). The bug fixtures are deliberately reproducible. Their requirements describe the intended behavior and may include relevant library calls. The manifest contains no file or line targets for the repairs.

* Provide up to 12 flat TypeScript modules with a `solve` export. The [workspace limits](README.md#use-a-different-project) apply. Use at most 128 cases including withheld cases. Use small deterministic integer inputs and outputs. Keep the entry dispatcher separate from the calculations.
* Set `repair.mode` to `visual`. Each requirement names a task, zero-based test indices and optional failing region indices. Include isolated cases so a single editable expression explains the failures. Up to six changes across files can ship together. Use at most 16 candidate statements, each a uniquely named local const or a single-line return in a uniquely named function. Expressions use [a restricted syntax](source.mjs). Arbitrary refactoring, native app deployment and unrestricted website control are outside this preview.
* A numeric expected value is a normal assertion. An explicit `null` marks an output checked through pixels alone. Bind it to a visible coordinate and a requirement with region checks. Workload-specific numeric holdouts are still recommended. Color thresholds cannot prove text legibility, semantic correctness or accessibility.
* A region supplies a label, a box `[left, top, width, height]`, target RGB channels, per-channel tolerance and inclusive pixel count limits. Check for missing ink as well as overflow. Provide at most 16 regions. Use colors that survive lossy WebP compression.
* The `canvas` renderer accepts up to 64 project-defined layers. Use `["rect", "#132742", x, y, width, height]` or `["text", "#fffaf0", x, baseline, fontSize, "Gate"]`. Replace a coordinate or size with `"$0"` to use result 0. No images, URLs, CSS or executable drawing code are accepted. The `bars` renderer uses the first six results. The original `poster` renderer uses the Afterglow title and first output.

## Device runs

The following measurements came from the same registered laptop. They describe individual successful runs. During development the first poster request exhausted its attempts and stopped before delivery. Its requirements were clarified and a later run rejected an unchanged expression before accepting the model's second proposal.

### Afterglow

| Original · 5/16 | Rebuilt · 16/16 |
| --- | --- |
| ![Cropped title](../../projects/afterglow/visual/verified/screen-0.webp) | ![Full Afterglow title](../../projects/afterglow/visual/verified/screen-1.webp) |

Two edits in `layout.ts` and one in `fit.ts` shipped together. Left and right overflow counts went from 520 and 979 to zero. The center retained 13,095 matching pixels. The host passed 24 numeric checks. The recorded run took 24.231 s. [Patch](../../projects/afterglow/visual/verified/repair.diff) · [Receipt](../../projects/afterglow/visual/verified/receipt.json)

### Meter Board

| Original · 4/4 numeric checks | Rebuilt · 4/4 numeric checks |
| --- | --- |
| ![Two bars overrun](../../projects/meter-board/verified/screen-0.webp) | ![Bars inside their limits](../../projects/meter-board/verified/screen-1.webp) |

Both faulty outputs had no numeric target in the browser test suite. Only the two failing screen regions triggered edits to the quota and remaining-width calculations. Both overflow counts fell from 280 to zero. All five regions and eight host checks passed. The run took 14.874 s. [Patch](../../projects/meter-board/verified/repair.diff) · [Receipt](../../projects/meter-board/verified/receipt.json)

### Night Express

| Original · 1/4 regions | Rebuilt · 4/4 regions |
| --- | --- |
| ![Ticket missing its gate](../../projects/night-express/verified/screen-0.webp) | ![Restored green Gate 08 stub and aligned rail](../../projects/night-express/verified/screen-1.webp) |

The [custom layers](../../projects/night-express/workspace.json) bind the first result to the gate's left edge and the second to the orange stripe's width. Both numeric controls already passed. The agent found missing color in the gate area and orange pixels beyond the right margin. It updated two source files, checked six cases on the host and sent one snapshot back. The laptop rendered the full stub in 14.379 s. This is a separate project from the fixed-policy MCP ticket demo. [Patch](../../projects/night-express/verified/repair.diff) · [Receipt](../../projects/night-express/verified/receipt.json)
