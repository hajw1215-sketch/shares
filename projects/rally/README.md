# Rally · from React source to a replayable repair

[한국어 안내](README.ko.md) · [Input](src/) · [Model-generated test](verified/plan.json) · [Fixed source](verified/fixed/src/) · [Receipt](verified/receipt.json)

A developer PC sent a small scoreboard to a second laptop. The only product input was a plain-language rule.

> The score starts at zero. Each Goal adds one point to the current score. Reset clears the score to zero. All controls must fit the panel.

The local Qwen3-VL-2B model saw the [initial panel](verified/frame-0.webp) and the available labels. It wrote a three-click test. ShareS saved the expected results before clicking. The score bugs and oversized buttons were intentional. The runner received no file names to fix, edit locations, or candidate patches.

| Laptop run | Goal | Goal again | Reset | Buttons fit |
| --- | ---: | ---: | ---: | --- |
| Original | −1 | −2 | 1 | No |
| [First patch](verified/patch-0.json) | 1 | 2 | 1 | Yes |
| [Second patch](verified/patch-1.json) | 1 | 2 | 0 | Yes |
| Fresh repeat | 1 | 2 | 0 | Yes |

| Original after Reset | Repaired layout, still wrong | Both repairs applied |
| --- | --- | --- |
| ![Buttons clipped, 1 point](verified/frame-1.webp) | ![Buttons fit, 1 point](verified/frame-2.webp) | ![Buttons fit, zero points](verified/frame-4.webp) |

The first deployment changed `score - points` to `score + points` in TypeScript and replaced the fixed 510px width with 100% in CSS. A subsequent click exposed the remaining error in JSX. Reset called `setScore(1)`. The second patch changed its argument to zero. Each run mounted a fresh copy and clicked the same buttons. The successful sequence took 73 seconds on our two machines. Earlier development attempts hit memory pressure and an invalid CSS suggestion. The runner now uses a shorter model context and requests a numeric percentage.

## Replay on one machine

With Git and Node 22.15+ on the development machine, run these commands from a new checkout.

```sh
git clone --single-branch --branch preview/agent-v2 https://github.com/hajw1215-sketch/shares.git
cd shares
npm ci --ignore-scripts
npm ci --prefix tools/workspace --ignore-scripts
npm run replay:import
npm run test:workspace
```

Replay reconstructs each revision, recompiles it, reruns React state transitions and compares the stored hashes. It checks saved frames for changes. It cannot prove the origin of the historical frames, repeat inference, or remeasure the browser layout.

## Test another local project

Set up an [approved workspace on two PCs](../../tools/workspace/README.md#run-a-new-repair-between-two-pcs) with the current preview on the host and the [local model and Python environment](../../tools/workspace/VISION.md#try-a-project). Leave several GB of memory available. Review the reachable source before sharing it with the registered device. Do not include credentials or private data. The guest stores the most recent source on that site.

```sh
npm run agent:import -- projects/rally "Test laptop" ./my-run "The score starts at zero. Each Goal adds one point to the current score. Reset clears the score to zero. All controls must fit the panel."
npm run replay:import -- projects/rally ./my-run
```

Pass a directory, exact registered device label, new output folder, rules, and optional relative entry path. The default entry is App.tsx, App.jsx or App.js under src or the project root. The original stays intact. Review the generated plan, patches and `fixed/` copy before merging. Model-generated expectations can be wrong. Use your project's independent tests too.

## What runs

- The loader follows local JS, JSX, TS, TSX and CSS imports. No ShareS manifest is needed. It skips unrelated files and package scripts. Limits are 24 files, 16 KiB per source and 32,768 characters of serialized project source.
- This preview targets synchronous default-export React components using React as their only external runtime dependency. Use one numeric `<output>` and one to five distinct, visible text buttons. Flat class and tag CSS rules support a small set of layout, spacing, color and font properties. See [the accepted syntax](../../tools/workspace/lab-core.mjs).
- The laptop transpiles source inside a worker. React 19 and the test renderer run inside QuickJS/WASM. A closed shadow tree projects allowed elements. Programmatic clicks on those buttons drive component state. The host independently checks build digests and every state. The returned images are canvas reproductions of the panel based on browser layout. They omit desktop pixels and may differ from native paint, especially for multiline text.
- The host probes return expressions and inline state updates locally. It asks the model to write arithmetic, a numeric setter argument or a percentage for an overflowing fixed width. Candidates must pass syntax and prefix checks before redeployment. Up to four repairs may be attempted. A passing result requires two matching complete runs.
- This mode does not run Vite, npm hooks, arbitrary dependencies, browser extensions, backend requests, forms or an entire Next.js application. TypeScript is transpiled without full type checking. Unsupported markup and properties may be rejected or omitted. A pass covers the tested sequence and measured overflows only.
