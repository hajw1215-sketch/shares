# Screenshot-first repairs on two computers

[한국어 안내](VISION.ko.md) · [Earlier region-based tests](VISUAL.md)

A developer runs a local Qwen3-VL model on the host. A registered second browser builds TypeScript, runs it in QuickJS and returns the project's 416 × 520 WebP canvas. Its desktop, camera, other tabs and files are outside this protocol. No cloud inference or model installation on the receiver is needed.

## Device evidence

For Sunrise, the recorded run predates the extra collision check. Offline replay also checks both Sunrise frames for collisions. Both examples contain intentional layout faults. Neither manifest names an error, a target line, a test rectangle or an expected picture. Each numeric invariant passed before and after. Timings are individual successful runs on the same approved second laptop. During development the small model misclassified a truncated heading in one probe, repeated unchanged expressions and proposed a change that failed a numeric test. The prompts and cross-checks were refined during these trials.

| [Sunrise](../../projects/sunrise/verified/) · before | After · 59.3 seconds |
| --- | --- |
| ![Clipped coffee title](../../projects/sunrise/verified/screen-0.webp) | ![Fully visible coffee title](../../projects/sunrise/verified/screen-1.webp) |

The model read **COLD BRI** and flagged right-edge clipping. The host compared this reading with **COLD BREW**. The code model capped the scaled size at 61 px, down from 84 px for this order. The next independent review read the full label. [Source change](../../projects/sunrise/verified/repair-0.diff) · [Review record](../../projects/sunrise/verified/receipt.json)

| [Atlas](../../projects/atlas/verified/) · before | After · 52.1 seconds |
| --- | --- |
| ![Two overlapping labels](../../projects/atlas/verified/screen-0.webp) | ![Separated title and subtitle](../../projects/atlas/verified/screen-1.webp) |

The model alone missed the overlap. The glyph check found 630 intersecting mask pixels and both ink colors in the returned frame. The host isolated one vertical dependency. For a function with baseline and gap parameters it hid the old expression and asked for a larger screen coordinate. The model filled the blank. The next render had no label collisions. [Source change](../../projects/atlas/verified/repair-0.diff) · [Review record](../../projects/atlas/verified/receipt.json)

To verify the recorded examples locally, run `node tools/workspace/replay-vision.mjs` with Pillow and the matching font installed. This reuses recorded model outputs and recomputes builds and collisions. Short model explanations may be truncated. The English and Korean summaries describe the observed outcomes.

## Try a project

Use Node 22.15+ and Python 3.11 in an isolated environment. Run these commands from a checkout of `preview/agent-v2`.

```sh
npm ci --ignore-scripts
npm ci --prefix tools/workspace --ignore-scripts
npm run test:workspace
```

Install Pillow and a compatible build of llama-cpp-python with MTMD. The test machine used [llama-cpp-python 0.3.37 for Windows x64 with Vulkan](https://github.com/abetlen/llama-cpp-python/releases/tag/v0.3.37-vulkan) and Pillow 13.0.0. Choose a build that works on your system. The adapter uses CPU layers, and the runtime can also allocate GPU scratch buffers. Allow several GB of free system memory. The model is loaded separately for each inference to release memory before compilation. These runs used the workspace without the older Qwen2.5 text model resident. On a memory-constrained machine, avoid keeping both loaded. No executable is bundled.

Download both files from [the pinned Qwen model revision](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF/tree/52d6c8ffea26cc873ac5ad116f8631268d7eb503) into one folder and verify SHA-256.

| Filename | Digest |
| --- | --- |
| `Qwen3VL-2B-Instruct-Q4_K_M.gguf` | `089d75c52f4b7ffc56ba998ffc50aae89fcafc755f9e7208aacca281dca6c2ae` |
| `mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf` | `f9a68fabba69c3b81e153367b2c7521030b0fa8bb0de400c9599c8e6725f9c82` |

Follow the [workspace setup](README.md) to register a browser with project access and approve the isolated workspace. Start the updated host with `SHARES_WORKSPACE=1`. The plain `npm run center` supports this flow without loading a separate text model. Keep management on loopback. Use the exact registered label and a fresh output directory. The updated host also works with the previous canvas-capable receiver.

```powershell
$env:SHARES_VISION_DIR = 'C:\Models\Qwen3-VL'
$env:SHARES_VISION_PYTHON = 'C:\Vision\Scripts\python.exe'
npm run agent:vision -- projects/sunrise "Test laptop" ./sunrise-run
```

The font fallback is `arialbd.ttf`. On other systems set `SHARES_VISION_FONT` to a matching bold font. A matching font is required for text. Each pair of label masks is checked for intersecting ink. The host looks for both colors near that intersection in the received image. These checks can be wrong if fonts differ, text colors are similar or overlapping text is intentional. Hardware, runtime, font and sampling differences can affect results.

## What the agent sees

1. The first model request contains just the returned image and generic UI review instructions. No source, test results, regions, labels, approval codes or device names are included. The model transcribes the largest text, describes visible evidence and returns a verdict.
2. The host compares the transcription with text drawn by the project. A partial match can expose a contradictory “clean” assessment. A missing match on a text layout is inconclusive. The independent overlap check can also reject a clean model opinion. A clean first screen with no conflicting measurements results in zero edits.
3. If a defect is reported, the second call receives the observation, TypeScript, dynamic bindings, measured outputs and tests. Pillow estimates text extents across the layout and supplies context for overlaps or overflow. For horizontal overflow the prompt suggests using Math.min with a measured limit. For collisions the host traces which TypeScript expressions affect the relevant coordinates, and suggests placing the later label below the earlier one. The model selects targets and writes expressions. No per-project list of replacement formulas is supplied.
4. The host validates the proposed syntax, scopes and current source, compiles in a separate worker, rejects unchanged results or numerical regressions and sends the complete revision to the same authorized session. The browser rebuilds it. A new image-only review runs without the previous diagnosis. Duplicate images, changed sessions, revoked grants and mismatched builds stop the run.
5. Inspect the saved TypeScript, diffs, WebP images and receipt. The CLI leaves the input directory untouched. The browser stores the working revision in the isolated workspace. `captured` acknowledges an image, `rechecked` indicates a subsequent clean model verdict. A stopped run may leave the last trial on the browser. No production release is promoted automatically.

## Adapt your own layout

Copy [the sample manifest](../../projects/sunrise/workspace.json). Define a flat TypeScript project with an exported numeric `solve` entry. Place text and rectangles in drawing order. Bind any x, y, font size or extent to a numeric result with `$0`, `$1` and so on. Use null for ungraded visual outputs and integer expectations for invariants. The vision manifest accepts only `mode` and `layers` in `repair`. See [the drawing primitives](VISUAL.md) for limits.

The model can edit up to six existing one-line local constant initializers or returns per revision, with three proposal attempts and two redeployments. The VM accepts up to 12 source files. The small model context can fill before those limits. This preview cannot modify the static drawing manifest, arbitrary browser DOM/CSS or native Windows programs. Layout estimates, transcription and model opinions may be wrong. Preserve independent tests for critical behavior. Replay tests check saved outputs against fresh builds and hashes. They cannot independently authenticate a remote device or prove the model's visual judgment.
