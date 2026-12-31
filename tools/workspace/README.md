# ShareS 2.4.0 · TypeScript workspace preview

**[Import a local React project](../../projects/rally/)** and generate a test from the app panel and product rules. Compare [a TSX example with a different entry point](../../projects/lumen/).

**[Test a React booking with a local vision model](../../projects/orbit/)**. Read the app screen, choose a button, verify its effect and repeat after a TypeScript repair.

**[Screenshot-first repairs](VISION.md)** send the application canvas to a local vision model. Start with [the two-PC example](../../projects/sunrise/verified/) or [한국어 안내](VISION.ko.md).

**[Visual checks and multi-file repairs](VISUAL.md)** combine failing tests and measured pixels, then ship one complete revision for a second browser build. [Compare the device runs](VISUAL.md#device-runs).

**[Source repair from failing tests](SOURCE.md)** lets the local model find a statement in the project and write a new expression. Use this mode when you do not know which file or line is broken. The original line-targeted workflow below is still supported.

[Edit a poster in your browser](https://hajw1215-sketch.github.io/shares/poster-studio/) · [Example project](../../projects/afterglow) · [Run receipt](../../assets/afterglow-240.json)

A four-letter festival name fits. Nine letters run off the page. In our two-PC test the laptop built three TypeScript files, applied the requested rename and reported seven failures. A local Qwen model on the host proposed one expression. The laptop applied the second edit and passed all twelve checks. The host independently rebuilt both versions and compared source digests, build digests and numeric results. The returned thumbnails show the sample canvas only. The public poster editor uses the reviewed result offline once loaded.

## Reproduce the builds on one PC

Use Node.js 22.13 or newer and Git. From a fresh checkout run

```sh
git clone --branch preview/agent-v2 --single-branch https://github.com/hajw1215-sketch/shares.git
cd shares
npm ci --ignore-scripts
npm ci --prefix tools/workspace --ignore-scripts
node --test tools/workspace/check.mjs
```

This rebuilds both versions from the recorded change and fix. It also checks an unrelated module graph, isolation, invalid model output and permission revocation. It requires neither a model nor a paired device. Run the rest of the suite with `npm test`.

## Run a new repair between two PCs

1. Set up [the center and HTTPS guest site](../../BROWSER.md) on the host. Select one AI-enabled browser by following [host setup](../../AGENT.md#host-setup). Keep the same PowerShell session, including `SHARES_REPORT_DEVICE`, guest settings and default data directory. Stop the center before restarting with new options. Keep management on loopback.
2. Get the [pinned Qwen model](../../AGENT.md#run-the-three-projects-with-embedded-qwen) on the host. Use a supported prebuilt CPU backend. The three built-in project options are optional here. From the repository root, set your model path and run

```powershell
npm ci --prefix tools/qwen --ignore-scripts
$env:SHARES_QWEN_GGUF = 'C:\Models\qwen2.5-1.5b-instruct-q4_k_m.gguf'
$env:SHARES_WORKSPACE = '1'
node tools/qwen/center.mjs
```

3. In the registered browser, allow incoming AI tasks and projects, then select **Allow development workspace** once. Keep the current guest tab open. The earlier built-in grant alone cannot authorize new source. Further projects within this scope can run without another prompt. The browser can revoke workspace access and stop an active run.
4. From a second host terminal at the repository root, substitute the exact device label and a **new** output directory.

```sh
node tools/workspace/trial.mjs projects/afterglow "Test laptop" ./afterglow-output
git diff --no-index projects/afterglow/fit.ts afterglow-output/fit.ts
```

Inspect the exported files and receipt before integrating any changes. Git exits with status 1 when the files differ. The input files remain untouched. Model output and timing can vary. A rejected patch or a failing retry stops the job. There is no prewritten repair fallback.

## Use a different project

Start from [workspace.json](../../projects/afterglow/workspace.json). Pick a small deterministic calculation and supply independent expected values. Share only reviewed sample code. Source copies remain in browser site storage and the host retains run data. Clearing the site's data also clears its registration.

- List 1–12 flat files such as `pricing.ts` with lowercase names, each up to 8 KiB. Keep the manifest under 32 KiB and the serialized source map under 32,768 characters. Use relative imports like `./fit`.
- Export a synchronous `solve` function from the entry module. Each of up to 128 tests supplies up to 12 safe integer arguments and one expected safe integer.
- The optional `change` replaces one exact line, numbered from 1. The required `repair` identifies a single return line and describes the contract. On a numeric test failure the model gets the contract, a source excerpt and up to four failing examples. It may generate one replacement expression.
- The worker transpiles TypeScript without full type checking. QuickJS in WebAssembly runs the result with a 12 MiB VM limit and a 900 ms interrupt budget. No shell, network API, desktop, package installer or native filesystem is exposed to project code. Keep untrusted repositories out of this pilot.
- The optional poster renderer belongs to the guest UI. Numeric verification does not establish pixel equivalence, prove device identity by itself or certify correctness beyond the supplied tests.

See the [verified sources](../../projects/afterglow/verified) and [studio implementation](../../docs/poster-studio). To refresh the editor after reviewing a new fix, bundle the reviewed `fit.ts` from the repository root with `node tools/workspace/node_modules/esbuild/bin/esbuild projects/afterglow/verified/fit.ts --bundle --format=iife --global-name=PosterFit --outfile=docs/poster-studio/fit.js`.
