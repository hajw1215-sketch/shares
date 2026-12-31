# FrameMint · source repair

This run uses the [existing FrameMint](../) TypeScript modules. The source manifest replaces the legacy target file, line and formula hint with a requirement for equal margins around a photo. It adds four independent host tests. There is no list of known formulas. The host uses the TypeScript workspace, outside the legacy layout kernel.

On the same registered laptop after the poster test, **3/16** image layouts passed. Qwen identified the content width calculation. After an unchanged first response, the model wrote `canvas - (padding * 2)` directly in the expression field. The host verified **20/20**, then the laptop rebuilt the patch and passed **16/16** in **18.005 seconds** from the start of this run.

[Source diff](verified/repair.diff) · [Model output, failures and hashes](verified/receipt.json) · [Repaired module](verified/inset.ts)

The diagnosis in the receipt mislabels the affected edges. The width calculation omitted horizontal padding on one side. Test results verify the behavior of the generated code independently of the model's explanation.

After [setup](../../../tools/workspace/SOURCE.md), run from the preview repository root.

```powershell
node tools/workspace/replay-source.mjs projects/framemint/source projects/framemint/source/verified
node tools/workspace/trial.mjs projects/framemint/source "Test laptop" ./frame-result
```

The first command replays the saved builds locally. The second submits a fresh run to the approved workspace. It leaves the original regression fixture intact.
