# A real regression in the ShareS poster editor

On the public version at [5a53973](https://github.com/hajw1215-sketch/shares/tree/5a53973/docs/poster-studio), entering **MOON🌙LIGHT** in the title box produced a 1,056 px title inside a 960 px safe area. **VIP🎟🎟🎟** reached 1,440 px. Plain Latin and Korean text passed.

The [editor](https://github.com/hajw1215-sketch/shares/blob/5a53973/docs/poster-studio/editor.js) sets the cell size using a count of Unicode code points. The [canvas renderer](https://github.com/hajw1215-sketch/shares/blob/5a53973/docs/poster-studio/art.js) multiplied by the JavaScript string length in UTF-16 code units. Those two counts can differ. This example preserves the editor's code point convention. Grapheme clusters, complex emoji sequences and font shaping are outside the test.

## What runs on the second machine

[poster.ts](poster.ts) adapts the original sizing calculation to the integer workspace. Arguments are the preferred cell size followed by the title's Unicode code points. [measure.ts](measure.ts) contains the original width expression extracted from the canvas renderer. The tests exercise this two-module calculation. The laptop never needs the rest of the site, a model, or a copy of anyone's photographs.

The [manifest](workspace.json) names the Array.from API and describes the width contract and the JavaScript behavior relevant to the bug. It lists 16 browser cases and 8 additional host checks. No test specifies the source edit or its location. A frozen failure case remains here for reproducibility.

[Run with your own test browser](../../tools/workspace/SOURCE.md)

## Verified two-PC run

[Try MOON🌙LIGHT in the corrected editor](https://hajw1215-sketch.github.io/shares/poster-studio/?case=emoji) · [Model output and measurements](verified/receipt.json) · [Source diff](verified/repair.diff) · [Retested source](verified/measure.ts)

The host received 9 failures in 16 browser cases. Local Qwen2.5-1.5B identified the function. Its first proposal repeated the original computation. A second prompt focused on that function. The model repeated the old expression again but gave an explicit subexpression replacement in its diagnosis. The generic parser applied the quoted change to the original expression. The host ran all 24 checks, sent the edit to the same approved browser and compared its second build and results. **16/16 passed in 28.818 s** from job start.

This is one successful run after several unsuccessful development attempts. The task mentions the JavaScript API used by the editor. The model's comment about receiving an array is imprecise. The test harness receives code points and constructs a string before calling the renderer. The recorded diagnosis is unedited. The parser learned to handle this quoted replacement format after an earlier model response put the change in prose. The receipt includes the inferred target for the second pass. The verified expression was reviewed and integrated in the public renderer separately from the automatic browser workspace deployment.

From the preview repository root after [workspace setup](../../tools/workspace/README.md), reproduce the recorded builds locally.

```sh
node tools/workspace/replay-source.mjs projects/poster-width projects/poster-width/verified
```

The replay compares the normalized model edit, exact diff, exported files, hashes, test failures and withheld checks. No live device is involved in replay.
