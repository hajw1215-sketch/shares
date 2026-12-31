# Repair a project from test results

A host-side model reads the project and the failing examples, identifies a faulty statement and writes its replacement. The source manifest supplies the behavioral requirement and tests. It contains no target file, line number, replacement menu or answer expression.

## Run it on a registered test browser

Use the [workspace setup](README.md) on the preview branch. Keep the approved tab open. The host needs the local Qwen adapter and the updated workspace code. Select the registered receiver on the host, keep management on loopback and use the default center data directory.

```powershell
node --test --test-concurrency=1 tools/workspace/check.mjs tools/workspace/source-check.mjs
node tools/workspace/trial.mjs projects/poster-width "Test laptop" ./poster-result
node tools/workspace/replay-source.mjs projects/poster-width ./poster-result
```

Replace the label with your registered test device. Use a fresh directory for each run. Review the resulting source, `repair.diff` and `receipt.json` locally. A clean first run has no patch. The replay command checks a completed repair with two builds. It runs on the host without a model or connection to the receiver. Source and run history remain in the host directory and the current project copy remains in browser storage. Use only code you are comfortable sharing with this receiver. Receipts can contain snippets and test data.

## How a patch reaches the second browser

1. The host builds the submitted sources in a worker. The approved browser stores its copy in IndexedDB, compiles TypeScript and runs the test inputs in QuickJS WebAssembly. The host compares source and build hashes and every reported numeric value with its own execution.
2. Only a matching failure starts inference. The local model sees the project files, the task, up to two failures and one passing example. It proposes a diagnosis and the original and corrected statements. The host resolves a unique match across the files.
3. The host checks the replacement syntax, applies the edit in memory, rebuilds and runs all public and withheld cases. Rejected proposals can be revised up to two more times. No predetermined repair is used. If all attempts fail, the receiver gets no patch.
4. After validation the same session receives a single edit against its saved version, checks the base hash, rebuilds and executes all public tests again. Only matching passing results produce a verified export. Disconnect, revocation, cancellation or expiration stops the run.

## Bring another project

Start from [workspace.json](../../projects/poster-width/workspace.json). Use `repair.mode` set to `source`, a short `task` and optional `holdout` cases. Do not supply a change or a repair location. Keep the serialized sources below 2,000 characters, the task below 400 characters and the combined test count at most 128. Use small inputs so the full prompt fits 4,000 characters.

The preview supports one single-line local const initializer or return expression in a top-level function. It accepts local variables, arithmetic, comparisons, conditionals and a small set of pure operations. The calculation can span multiple flat TypeScript modules. Inputs and outputs use safe integers. Transpilation checks syntax, not full static types. The model has no desktop control, shell or file tools. A passing receipt verifies the test cases in the workspace. It does not publish to production.
