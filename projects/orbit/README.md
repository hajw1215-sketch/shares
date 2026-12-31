# Orbit · testing a React ticket app on a second laptop

[Try the corrected app or step through the actual frames](https://hajw1215-sketch.github.io/shares/orbit/) · [한국어](README.ko.md) · [Receipt](verified/receipt.json) · [AI patch](verified/repair.diff)

Orbit is a small React DOM ticket app. A local Qwen3-VL-2B model on the developer PC reads the rendered app and chooses an HTML button by its label. The approved browser on a second laptop clicks it, runs the TypeScript quote function and returns the updated screen. The app issues sample passes only.

## Recorded run

The example starts with a deliberately broken price calculation. The goal was to book for two guests at $12 per person. The verified sequence took 84.9 seconds on these machines, including local inference, rebuilds and transport. This is a single successful test. A previous attempt reached the correct receipt but read the banner title instead of the booking status. We clarified where to read the status and ran the entire test again.

| [Choose](verified/frame-0.webp) | [Wrong amount](verified/frame-1.webp) | [Correct amount](verified/frame-3.webp) | [Sample pass](verified/frame-4.webp) |
| --- | --- | --- | --- |
| ![Choose Duo](verified/frame-0.webp) | ![Wrong subtotal of $14](verified/frame-1.webp) | ![Correct subtotal of $24](verified/frame-3.webp) | ![Booked with $24 total](verified/frame-4.webp) |

1. The model sees the initial image and guest count. It reads **Duo**. The host checks that the selected label exists on the current page and matches the goal. The browser dispatches a programmatic click on the mounted button.
2. React calls the isolated pricing module. The model reads **$14** from the review page and identifies the confirmation button. The host compares the reading to the app state and recomputes the price independently. It blocks confirmation.
3. The host traces the incorrect output to a function in [pricing.ts](pricing.ts) by varying expressions inside a local VM. The model receives the observed mismatch, the per-person rule and a function with the defective expression blanked out. It supplies `ticketPrice * guests`. The host validates the expression and runs four project cases plus seven extra cases.
4. ShareS sends the corrected TypeScript snapshot to the same approved browser. The laptop recompiles, remounts the React component and returns [the new selection screen](verified/frame-2.webp). The model picks Duo again, reads **$24** and chooses **Confirm**. The final image and the app state both show **Booked** and $24.

## Verify without a model or paired laptop

Use Node 22.15+ and Git from the repository root.

```sh
git clone --single-branch --branch preview/agent-v2 https://github.com/hajw1215-sketch/shares.git
cd shares
npm ci --ignore-scripts
npm ci --prefix tools/workspace --ignore-scripts
npm run replay:react
npm run test:workspace
npm run build:orbit -- ./orbit-site
```

Open `orbit-site/index.html` for the recorded sequence and the local interactive sample. Replay uses saved model responses. It recomputes source, UI bundle and frame hashes, recompiles the project, validates transitions, and reruns the repair checks. It cannot authenticate a historical device or repeat a vision judgment independently.

## Run a new live test

Follow [host and browser setup](../../tools/workspace/README.md#run-a-new-repair-between-two-pcs) for the registered test device. Use this branch on the host with `SHARES_WORKSPACE=1` and the current receiver. The optional text model is unnecessary for this test. The regular `npm run center` host works with your existing registered browser and guest listener settings. Keep the admin listener on loopback.

Install [the local vision dependencies and both pinned model files](../../tools/workspace/VISION.md#try-a-project). This run used the Windows Vulkan build of llama-cpp-python 0.3.37 and the 416 × 520 frame adapter. Leave several GB of free memory. The CPU adapter defers loading the older text model and frees it before a React test.

```powershell
$env:SHARES_VISION_DIR = 'C:\Models\Qwen3-VL'
$env:SHARES_VISION_PYTHON = 'C:\Vision\Scripts\python.exe'
npm run agent:react -- "Test laptop" ./run-2 2
```

Use the exact device label, a **new** directory and a party size of 1, 2 or 4. Keep the approved guest open. Revoke workspace access there to stop further delivery. Each CLI run starts from the source project. The input directory is preserved. The result folder holds the corrected source, diff, images, model decisions and final receipt.

## Boundaries

- [App.jsx](App.jsx) and [the receiver](receiver.jsx) are trusted, versioned parts of ShareS. The host bundles the UI with React DOM. The laptop compiles and runs the replaceable TypeScript business logic in the existing QuickJS worker. No generated React or JavaScript executes in the host page.
- A frame is a rasterization of the visible SVG layers inside this app, including the button faces, taken at their DOM positions. It excludes other tabs, the page surrounding the app, browser chrome and the desktop. CSS hover effects and unrelated browser overlays are outside the capture.
- The test driver only addresses predefined sample buttons. The host and component check the active session, source revision, previous state and action. The model cannot send arbitrary selectors, URLs, scripts or desktop input. Clicking acts on test data and never creates an external reservation.
- The test objective, permitted transitions and pricing rule are explicit. The model selects actions and writes an expression. It can fail to read a label or amount. Disagreement stops the test. Up to three patch proposals and one corrected deployment are allowed. The demo site runs the verified revision locally and never contacts your ShareS host.
