# ShareS · One PC runs the AI. A second laptop tests the fix.

**[Try the React booking app](https://hajw1215-sketch.github.io/shares/orbit/)** · [Screen test](https://hajw1215-sketch.github.io/shares/fit/) · [Connect Codex or Claude Code via MCP](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/kiosk/FIT.md) · [Watch the 30s checkout test](https://hajw1215-sketch.github.io/shares/checkout/#film)

ShareS lets your development PC test a repair in a second, approved browser. The second device needs no AI account, local model or development tools.

### The kiosk charged for one latte. The customer ordered two.

[![Moru café kiosk after the repair, showing ₩11,000 and all 36 checks passed](docs/moru/basket.jpg)](https://hajw1215-sketch.github.io/shares/moru/#film)

**[Try the kiosk](https://hajw1215-sketch.github.io/shares/moru/)** · [Watch the 28-second run](https://hajw1215-sketch.github.io/shares/moru/#film) · [Read the source and test results](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/cafe)

Two lattes, toast and a coupon should cost **₩11,000**. The first build showed **₩6,500** and overflowed a 360 px screen. The host model wrote the pricing expression. ShareS applied a layout rule, checked the build and ran the browser tests again. **32/36 → 36/36** in 18 seconds.

Recorded in local Chromium with a seeded bug. The separate laptop reconnected but its older receiver could not build the new version. The demo accepts sample orders only.

### The test passed. Where did gate 08 go?

[![Watch a 30-second replay of the clipped ticket and the restored gate](docs/fit/width.jpg)](https://hajw1215-sketch.github.io/shares/fit/#film)

**[Watch 30 seconds](https://hajw1215-sketch.github.io/shares/fit/#film) · [Try your own screen](https://hajw1215-sketch.github.io/shares/fit/?screen=mine) · [Inspect the TypeScript patch and measurements](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/assets/width-run.json)**

A 1,024 px control passed. A second laptop needed 2,561 px and lost the gate. The host AI rewrote the width rule and checked ten widths. The laptop applied the equivalent built-in sizing mode and verified the edge pixel. **6.87 seconds** from first render request to retest, with no manual refresh.

The film replays a seeded bug using the recorded dimensions and the same canvas code. The [source repair preview](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/kiosk/FIT.md) keeps generated code on the host. The public demo runs locally without a model.

### Can a second laptop catch three React bugs?

We gave a local AI a scoreboard and the scoring rules. It saw the laptop's first render and wrote a test with three clicks. **Goal → Goal → Reset** should show **1 → 2 → 0**. The laptop returned **−1 → −2 → 1**. Both buttons ran off the panel.

| After Reset · original | TypeScript and CSS fixed | JSX fixed · passed twice |
| --- | --- | --- |
| ![Clipped buttons and an incorrect score](assets/rally/frame-1.webp) | ![Buttons fit but Reset still leaves one point](assets/rally/frame-2.webp) | ![Zero points after Reset](assets/rally/frame-4.webp) |

The host tested candidate edits locally and sent two revisions to the same approved browser. **73 seconds** from first build to repeat pass in this run. The three bugs were planted. These images show the app panel reconstructed from browser measurements.

**[Inspect the generated test and both patches](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/rally)** · [Replay locally](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/rally#replay-on-one-machine) · [한국어 안내](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/projects/rally/README.ko.md)

[Inspect a second run with a different TSX project](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/lumen). The import preview accepts small, self-contained React components with labeled buttons, one numeric output and simple CSS. The laptop runs the code inside an isolated browser worker.

### Two $12 tickets. Why did the laptop show $14?

A local vision model picked **Duo** from the rendered React app. The laptop clicked the button and returned the first screen below. The host blocked confirmation, traced the wrong amount to a TypeScript function and asked the model for a new expression. It replaced `ticketPrice + guests` with `ticketPrice * guests`.

| First review · $14 | After redeploy · $24 | Confirmed · $24 |
| --- | --- | --- |
| ![Incorrect two-person price](docs/orbit/frame-1.webp) | ![Corrected total on the same laptop](docs/orbit/frame-3.webp) | ![Sample pass after the Confirm click](docs/orbit/frame-4.webp) |

**84.9 seconds** in this recorded two-PC run. The fix passed 11 price checks. The model chose Duo again, read $24, selected Confirm and verified the final pass. The example has an intentional bug and a defined price rule. Clicks stay inside the sample app. No payment or desktop control is involved.

**[Step through the five renders and try the fixed app](https://hajw1215-sketch.github.io/shares/orbit/)** · [Run it on two PCs](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/orbit) · [한국어 사용법](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/projects/orbit/README.ko.md) · [Check the model output](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/projects/orbit/verified/receipt.json)

### Can a local AI spot a broken screen without a test rectangle?

The second laptop showed **COLD BRI**. The order was for **COLD BREW**. The numeric test passed both times.

| First render on the laptop | Same laptop after the repair |
| --- | --- |
| ![Coffee order with a clipped title](assets/vision-sunrise-before.webp) | ![Full COLD BREW title after a TypeScript repair](assets/vision-sunrise-after.webp) |

**59.3 seconds in this run.** The first Qwen3-VL call saw only the app canvas and a general review prompt. After the model spotted clipping, the host checked the transcription and estimated a font limit. The model wrote a TypeScript change. The laptop rebuilt it and sent a fresh frame for another blind review.

**[Run the vision preview](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/workspace/VISION.md)** · [한국어 사용법](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/workspace/VISION.ko.md) · [Inspect the patch](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/projects/sunrise/verified/repair-0.diff)

<details>
<summary>A case the model missed · two labels printed over each other</summary>

| Before | After |
| --- | --- |
| ![Overlapping film title and subtitle](assets/vision-atlas-before.webp) | ![Subtitle moved below the title](assets/vision-atlas-after.webp) |

The model called the first image clean. ShareS checked pairs of text masks and found both ink colors near an intersection. The host traced the subtitle's vertical position and prompted the model to increase the baseline by the gap. The second build had zero collisions. [Inspect the recorded run](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/atlas/verified).

</details>

Both examples have intentional faults. The preview supports isolated TypeScript layouts, generated arithmetic expressions and app canvases. It requires an approved browser workspace. The public screen test and MCP demo above use an earlier workflow.

<details>
<summary>Earlier experiments with explicit screen checks</summary>

### What happens when all the numeric tests pass but the gate is missing?

A second laptop rendered the ticket below. Both numeric checks passed. Three of four screen regions failed. The host measured pixels on the application canvas and sent the counts, test results and relevant code to local Qwen. The model wrote changes to two TypeScript files. The host tested the combined revision and sent it back in one deployment.

| Before · gate missing | After · Gate 08 visible |
| --- | --- |
| ![Original canvas with an empty ticket stub](assets/visual-before.webp) | ![Verified canvas with Gate 08 and a corrected orange stripe](assets/visual-after.webp) |

**14.379 seconds** on this pair. All four screen regions and six host checks passed. The screenshots are the actual sample canvases returned by the laptop. The model gets measurements, with no access to the rest of the screen.

[한국어 사용법](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/workspace/VISUAL.ko.md) · **[Run the visual repair agent](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/workspace/VISUAL.md)** · [Inspect both edits](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/projects/night-express/verified/repair.diff) · [Replay the evidence](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/night-express/verified)

| Device run | Files / lines edited | Screen regions passing | Elapsed |
| --- | ---: | ---: | ---: |
| [Afterglow poster](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/workspace/VISUAL.md#afterglow) | 2 / 3 | 1/3 → 3/3 | 24.231 s |
| [Meter Board](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/workspace/VISUAL.md#meter-board) | 2 / 2 | 3/5 → 5/5 | 14.874 s |
| [Night Express](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/workspace/VISUAL.md#night-express) | 2 / 2 | 1/4 → 4/4 | 14.379 s |

These reproducible examples have intentional faults and project-specific checks. The CLI preview supports isolated TypeScript calculations with sample canvas layouts. The public screen test and its MCP tools below run a separate fixed-policy demo.

</details>

<details>
<summary>Earlier source repairs · Unicode titles and frame margins</summary>

### Source repair · Two projects, one approved laptop

**[Try the fixed poster](https://hajw1215-sketch.github.io/shares/poster-studio/?case=emoji)** · [Run a source repair](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/workspace/SOURCE.md)

One moon made **MOON🌙LIGHT** too wide in the public poster editor. The renderer counted the moon twice. These screenshots show the editor before and after integrating the verified expression.

| Before · 1,056 / 960 px | After · 960 / 960 px |
| --- | --- |
| ![Original poster with overflowing title](assets/emoji-before.png) | ![Corrected poster inside the safe area](assets/emoji-after.png) |

The local model received failing tests and TypeScript modules with no preselected file or line. The host validated a one-statement patch on additional cases before the same laptop rebuilt it.

| Project and source diff | Laptop tests | Host checks | Time for this run |
| --- | ---: | ---: | ---: |
| [Poster Studio](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/poster-width) | 7 → 16 of 16 | 24/24 | 28.818 s |
| [FrameMint](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/framemint/source) | 3 → 16 of 16 | 20/20 | 18.005 s |

The poster task described the Unicode API. Its model response quoted the edit in the diagnosis. FrameMint received a layout requirement and the model wrote the new calculation directly. Both runs tested isolated calculations. The times cover successful runs only. The full editor was checked separately in Chromium. Source repair is a preview CLI feature. The MCP tools below cover the fixed ticket sample.

</details>

### Try a quick browser test

[![Night Express ticket with its gate clipped off. Run the fix in your browser.](docs/fit/preview.jpg)](https://hajw1215-sketch.github.io/shares/fit/)

### Can you see gate 08?

The ticket passed at 1,024 pixels. A real laptop needed **2,561 pixels**. The bitmap stopped before the gate. We deliberately planted the sizing bug to see whether the second browser could catch it.

| Step | Target | Bitmap | Gate edge |
| --- | ---: | ---: | --- |
| Control | 1,024 px | 1,024 px | Visible |
| Laptop | 2,561 px | 1,024 px | Missing |
| Same laptop after repair | 2,561 px | 2,561 px | Visible |

**10.563 seconds** from start to verification on this pair. Local Qwen on the host chose between two sizing policies. The browser drew the ticket again and checked the edge pixel. [See the measurements](docs/fit/run.json) and [how the probe works](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/kiosk/FIT.md#read-the-result).

* **Try it now.** Open [My screen](https://hajw1215-sketch.github.io/shares/fit/?screen=mine) on a phone or laptop and run the fix. This public demo applies the rule locally. No installation or pairing.
* **Run it on two PCs.** The [source preview](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/tools/kiosk/FIT.md) adds three MCP tools to start, check or cancel this sample. The receiver can revoke workspace access. The tools cannot open arbitrary sites or control the desktop.
* **Help test ShareS.** [Share your result](https://github.com/hajw1215-sketch/shares/issues/3) and tell us which bug only shows up on your second device.

<details>
<summary>More two-PC tests · checkout video, recovery, kiosk, posters and builds</summary>

**[Try the checkout](https://hajw1215-sketch.github.io/shares/checkout/)** · [Watch 30 seconds](https://hajw1215-sketch.github.io/shares/checkout/#film) · [MP4](https://hajw1215-sketch.github.io/shares/checkout/live.mp4) · [Test results](docs/checkout/field.json) · [Reproduce on two PCs](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/AGENT.md#checkout-recovery-on-two-pcs)

[![Apply a coupon and compare the two builds. The original charges $17.50 and the repair charges $12.50.](docs/checkout/cover.jpg)](https://hajw1215-sketch.github.io/shares/checkout/#film)

Three scoops cost $15. Why does a $2.50 coupon bring the total to **$17.50**? Try the deliberately broken checkout and the fix side by side. Both WebAssembly modules run in your browser. No signup required.

In two tests, a previously approved laptop returned **2/8** correct orders. The main PC rebuilt the pricing rule, passed 72 checks and sent it back. The laptop passed **8/8** both times. Only the main PC needed an AI model.

* **Live monitor recording · 35.97 s** — The fallback searched a small set of rules and found the fix. The film cuts out the wait.
* **Separate saved result · 25.26 s** — Qwen2.5-1.5B chose the same edit on the main PC. Subtract the coupon and stop at zero.

The [source preview](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2) runs this limited task in an open, approved browser tab. The video shows the calculator and host results. The laptop desktop stays private.

<details>
<summary>What happens if the server restarts during a test?</summary>

[Watch the earlier recovery replay](https://hajw1215-sketch.github.io/shares/replay/) · [Recovery test data](docs/replay/run.json)

| Time from start | What happened |
| --- | --- |
| 0.488 s | The laptop browser returned **2/8** passing orders. We stopped the host process after receiving these results. |
| 17.860 s | A supervisor had restarted the server. The previously approved browser resumed the same test without a refresh. |
| 24.495 s | After Qwen2.5-1.5B selected subtraction and a zero floor, the rebuilt module passed 72 host checks and **8/8** orders on the laptop. The total was **$12.50**. |

</details>

### Try the gelato kiosk

**[Try Ciao! Gelato](https://hajw1215-sketch.github.io/shares/ciao/)** · A touchscreen kiosk with six flavors, Korean and English menus, a coupon and a local pickup board. Try a double pistachio in a waffle cone, apply the ₩1,000 discount and check the ticket. The host built the price module and a second laptop tested the repair. Demo orders stay in this browser. No payment or store connection.

[![Ciao Gelato kiosk with a basket and an applied coupon](assets/ciao.png)](https://hajw1215-sketch.github.io/shares/ciao/)

### Two-PC poster experiment

Change a festival name from **DUSK** to **AFTERGLOW** and the title runs off the poster. Watch a laptop with no local AI model build the broken design, test a patch written on another PC and render the result.

**[Make a poster](https://hajw1215-sketch.github.io/shares/poster-studio/)** · [Watch the two-PC test · 32s](https://raw.githubusercontent.com/hajw1215-sketch/shares/main/assets/afterglow-240.mp4) · [한국어 자막](https://raw.githubusercontent.com/hajw1215-sketch/shares/main/assets/afterglow-240-ko.mp4) · [Run the source preview](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/tools/workspace)

[![Before and after posters rendered on a second laptop. Click to play the recorded run.](assets/afterglow-240.png)](https://raw.githubusercontent.com/hajw1215-sketch/shares/main/assets/afterglow-240.mp4)

### What happened on the two PCs

1. **Laptop · 5/12 passed.** The registered browser applied a scripted rename and built three TypeScript modules. Nine letters needed 1,584 pixels in a 960-pixel space.
2. **Main PC.** Given the failing cases, a contract and the line to edit, local Qwen2.5-1.5B generated `return Math.min(preferred, limit)`.
3. **Same laptop · 12/12 passed.** The second build took 954 pixels. The host reproduced both builds and checked every numeric result. The [full trial](assets/afterglow-240.json) took **10.421 seconds** on this pair of machines.

The video shows the live host monitor with previews returned by the laptop, followed by a separate demo of the finished editor. Try **How did ShareS fix the title? → Show original bug**. The editor uses the verified function and runs locally in your browser. Photos stay in the tab.

**v2.4.0 source preview** · [Bring your own small TypeScript project](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/tools/workspace). One revocable browser approval covers subsequent workspace runs. The sandbox supports integer tests and one model-generated return expression per retry. It provides no shell, desktop or personal file access. Stable installers predate this feature.

<details>
<summary>Earlier demo · Three built-in projects on one laptop (v2.3.1)</summary>

Share one computer’s AI with a laptop that has no model or API key. The **v2.3.1 source preview** lets an approved browser run three sample projects, return failures to the host and check a new build.

**[Watch the two-PC run · 57 seconds](https://raw.githubusercontent.com/hajw1215-sketch/shares/main/assets/laptop-ai.mp4)** · [한국어 자막](https://raw.githubusercontent.com/hajw1215-sketch/shares/main/assets/laptop-ai-ko.mp4) · [Reproduce with Qwen](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/AGENT.md#run-the-three-projects-with-embedded-qwen) · [Inspect the results](assets/laptop-ai.json)

[![Highlights from the host monitor. A local Qwen model selects fixes and a second laptop tests the new builds. Click for the full recording.](assets/laptop-ai.gif)](https://raw.githubusercontent.com/hajw1215-sketch/shares/main/assets/laptop-ai.mp4)

### Two lattes, one missing charge

The laptop reported **₩6,500** for an **₩11,000** order. The page also spilled 100 pixels past a 360px viewport. Qwen on the main PC selected two edits to count every item and let the layout shrink. The same laptop then returned the right total at all three widths.

One saved browser approval covered the café, a delivery planner and a checkout module. The three projects finished in **51.25 seconds** in this run.

| Registered laptop | Before → after | What the browser checked |
| --- | --- | --- |
| [Moru café](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/cafe) | 32/36 → 36/36 | Cart totals and layout at three widths |
| [Dispatch](https://github.com/hajw1215-sketch/shares/tree/preview/agent-v2/projects/dispatch) | 1/96 → 96/96 | Scheduling rules, then 4,096 additional cases |
| [Checkout](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/AGENT.md#checkout-experiment) | 2/8 → 8/8 | WebAssembly order totals against the host’s results |

**What the video shows.** The host monitor records live results from a second physical PC. Each example starts with deliberate bugs. Qwen2.5-1.5B-Instruct chooses between reviewed edits, ShareS applies and checks them, and the laptop runs the rebuilt code. All three receipts say `local-model`. The browser grants no shell access. [Timing and limitations](MILESTONES.md) · [Earlier local run without AI](https://raw.githubusercontent.com/hajw1215-sketch/shares/main/assets/projects-qa.mp4)

### Try the café on one computer

With Git and Node.js 22 or later, run these commands to serve the corrected shop locally.

```sh
git clone --branch preview/agent-v2 --single-branch https://github.com/hajw1215-sketch/shares.git
cd shares
npm ci --ignore-scripts
npm run cafe
```

Open the printed address. Add two Sunrise lattes and one Honey toast, then apply the coupon. You should see **₩11,000**. The order is fictional. No payment is taken.

### Run all three on a second computer

Follow the [host and browser setup](https://github.com/hajw1215-sketch/shares/blob/preview/agent-v2/AGENT.md#one-device-approval-across-projects). Keep the registered tab open, select **Allow projects on this device** once, then run `npm run projects:trial` on the host. You can revoke approval from the browser. The grant covers the three reviewed projects only. It gives no shell, file or desktop access.

**Testing a different browser?** [Report the first failing project](https://github.com/hajw1215-sketch/shares/issues/new) with the browser version, viewport width and last stage. Leave out connection links, keys and personal data.

</details>

</details>

### Stable v1.8.0 · Share AI tasks

**[Replay three AI tasks](https://hajw1215-sketch.github.io/shares/?v=180#connect)** · [Host setup](BROWSER.md) · [한국어 설정](TWO-PC.ko.md#메인-pc의-ai-공유) · [Download v1.8.0](https://github.com/hajw1215-sketch/shares/releases/tag/v1.8.0)

The stable release and public demo cover shared AI tasks. The three-project runner is available on the preview branch.

Try **Replay 3 tasks**. Name a café in chat, summarize a team memo, then save a landscape illustration. The public page simulates three devices with saved outputs from a local Qwen run. It never connects to your host.

| On the guest | On the host |
| --- | --- |
| Ask follow-up questions, draft, rewrite, summarize or translate short TXT and Markdown files | Choose llama.cpp, Ollama or explicitly enabled OpenAI text generation |
| Generate a shape illustration, a landscape or a 512 × 512 PNG | Use a local text model for drawing instructions or configure a compatible image server |
| Track queue position, cancel, download or send one result to a consenting peer | Manage tasks per browser without seeing the contents in the queue |

For a cross-network trial, [start a temporary HTTPS link](BROWSER.md#temporary-link-without-a-vpn) with the optional Cloudflare connector on the host. The public guest page expires in 20 minutes. A six-digit code, an administrator with two-factor sign-in and field approval are required. For recurring use, configure a dedicated HTTPS guest site. Model files and the connector are separate downloads.

## Monitor and recover field PCs

**[Open the device dashboard](https://hajw1215-sketch.github.io/shares/?v=180)** · [Replay a signed repair](#replay-a-signed-repair) · [v1.8.0 downloads](https://github.com/hajw1215-sketch/shares/releases/tag/v1.8.0) · [Read the experiment](https://dev.to/_3c507e8a3e1e03e5f5ce5/the-kiosk-showed-1250-did-the-patch-actually-run-o6l) · [Give feedback](https://github.com/hajw1215-sketch/shares/issues/1)

**Monitor Windows apps and services, compare uptime and restart approved apps after exit.** ShareS is a self-hosted dashboard for up to 12 paired field PCs. Monitor outages, recover a stopped worker and deploy a signed WebAssembly pricing module. The agent checks its signature and test orders before switching workers.

[Download Windows x64 Setup (self-signed)](https://github.com/hajw1215-sketch/shares/releases/download/v1.8.0/ShareS-Setup-1.8.0-win-x64.exe) · [Start a management server](#management-server) · [Windows setup](#windows-setup-and-access) · [한국어 가이드](TWO-PC.ko.md)

## View a field screen over Tailscale

**[Try two live sample screens](https://hajw1215-sketch.github.io/shares/?v=180#screens)** — Choose **Request view → Simulate approval** on the first two kiosks. Enlarge one, stop it and check that the other keeps playing. The demo sends generated video between two WebRTC peers in your own tab. It never asks for your screen.

For a real session, use **v1.8.0 on both PCs** and a desktop browser with WebRTC and window sharing. Screen viewing is opt-in and starts disabled.

1. Connect both machines to your existing [Tailscale network](https://tailscale.com/download). Run `tailscale status` and `tailscale ip -4` on each. Follow [private VPN pairing](#connect-a-branch-over-a-private-vpn) with the two distinct Tailscale IPv4 addresses. Enroll the field PC in the [management server](#management-server). Transfer only its `field/` directory privately.
2. On site, select **Field agent • Tailscale + screen approval** and the paired `field.env`. From a fresh field bundle you can instead run `node --env-file=field.env app/field/main.mjs --external --screen`. Keep the local approval tab open. Reopen it from the tray or the private link in the agent terminal. Never share this link.
3. On the management PC open the **local** console at its printed 127.0.0.1 address. Sign in as admin, select **Request view** and wait. Admins can grant the operator role permission to request individual PCs until revocation or server restart. Viewers cannot request. The remote HTTPS console cannot start sessions.
4. Within **90 seconds**, verify the requester and paired address on site. Decline or choose **Approve & choose a window**, then select a non-sensitive window in the browser. Either side can stop. An admin can revoke access. Each connection lasts up to **10 minutes**, with one viewer per PC and four slots including pending requests. Reconnecting requires fresh approval.

WebRTC carries video only. No microphone, keyboard, mouse, or session recording is included. The viewer could still copy the image. Session events go to the management audit log. Both agents check the paired addresses with the local Tailscale CLI. Signaling uses the paired TLS connection. Video needs UDP between the two Tailscale addresses and a compatible browser network interface. There is no public STUN or TURN fallback. If connectivity fails, check both CLI statuses, browser permissions and your private network policy. Keep public ports closed.

### Check video quality in 30 seconds

1. Use two consented PCs and a non-sensitive moving sample, such as a stopwatch in a separate tab. Share only that tab. Keep both browsers in the foreground.
2. Observe the tile for 10 seconds, enlarge it for 15 seconds, then close the enlarged view. Wait for a fresh sample. Choose **Save quality report** before stopping. End sharing on site and check the viewer closes.
3. Check the JSON mode. The public demo is marked `synthetic`. A real session is marked `paired`. Samples include video dimensions, decoded fps, received kbps, interval packet loss and candidate-pair round-trip time when available. RTT measures the network round trip. It cannot establish the delay from capture to display. The report excludes images, account names, device names and addresses. Statistics are sampled about every two seconds and discarded at stop unless you save them.

Preview mode requests up to 520 kbps at 8 fps and scales the source down by 1.5. Enlarging requests up to 1.8 Mbps and 15 fps. Two sustained pressure samples request 270 kbps, 5 fps and half-size video. Four clear samples restore normal settings. Browser support and network conditions determine actual quality. The demo source itself is limited to 5 fps.

Before rollout, repeat the test at the intended sites. Confirm authorization, playback, transitions and stop. Treat a missing or failed connection as an incomplete check. Never share personal data or pairing files in a bug report.

### Diagnose an incident

[Watch the 90-second Windows setup guide (v1.4.0)](https://hajw1215-sketch.github.io/shares/install-windows.mp4) · [English subtitles](https://github.com/hajw1215-sketch/shares/releases/download/v1.4.0/ShareS-1.4.0-Setup.en.srt)

The narrated guide combines rendered Windows dialogs and illustrated steps. It covers checking the self-signed installer, creating the first admin and monitoring an app. In the [simulation](https://hajw1215-sketch.github.io/shares/?v=180#programs), select **Checkout.exe → Simulate load → Incident history**. Then select **Simulate failed restart** to see a retry and the final hold. Simulated minutes take seconds. No local files are read.

On the monitored PC, open **ShareS** from Start. Select **Management server**, or **Field agent** with the correct `field.env`. Open **Diagnostics**, choose the monitored executable, then save. This never grants restart permission.

- **CPU and memory** — Three consecutive samples at or above either threshold trigger a warning. Defaults are 85% of machine CPU and 1,024 MiB of combined working set. Readings group processes by executable name. CPU uses a delta across the same process instances, so the first check and instance changes can show a dash. Pressure alone does not reduce availability or restart an app.
- **Log signals** — Optionally select a local UTF-8 `.log` or `.txt` file. At an incident transition ShareS checks the last 200 lines within 32 KiB of a file modified in the last five minutes. The most recent recognized pattern suggests a next check for memory, disk, access, connectivity, timeout or application errors. File freshness does not guarantee line freshness. Treat these as clues. The dashboard gets categories and metrics, never the log text or path.
- **Window capture** — Off by default. Get consent before enabling it. Only one matching instance with the selected executable path, window and session is eligible. ShareS requests a [window rendering](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-printwindow) on an incident, with a five-second timeout. It never falls back to the desktop. An exited, minimized, frozen or protected window may yield no image. The incident can still be recorded.
- **Incident history** — Review or delete individual records on the same PC. The latest 20 records per watch list stay under `~/.shares/diagnostics`. Images are encrypted for this Windows user. Timestamps, names, signals, measurements and local preferences are stored as plain metadata. Images are never sent to the dashboard or alert channels. To stop collection select **Diagnostics → Reset to defaults** for that app. Removing a monitor or uninstalling retains settings and history. Delete unwanted records separately.

### Watch a Windows recovery

[![ShareS detects a frozen checkout window, observes its exit and verifies it running again](docs/windows-recovery.gif)](https://hajw1215-sketch.github.io/shares/windows-recovery.mp4)

[Play the 16-second MP4](https://hajw1215-sketch.github.io/shares/windows-recovery.mp4) · [Download the recording](https://github.com/hajw1215-sketch/shares/releases/download/v1.3.0/ShareS-1.3.0-Windows.mp4)

Recorded from the v1.3 monitor panel on a Windows test PC at about 4× speed. A dedicated test window freezes and exits on its own. After two missed checks, ShareS relaunches the approved executable and observes it running. Windows Event Log stays up throughout. No customer systems or messages are involved.

### Monitor Windows programs

In the [interactive simulation](https://hajw1215-sketch.github.io/shares/?v=180) select **Checkout.exe → Settings preview**. Try **Simulate freeze** followed by **Simulate exit**. Two red checks precede a simulated restart. The demo never reads your PC or accepts credentials.

- **Management PC** — run Setup, select **Install and open** and use the one-time code from the tray app. As local administrator choose **＋ Add monitor**, search **Running apps** or **Windows services**, and click a name to register it. You can also type a name such as `notepad.exe` or `svc:EventLog`. Use × to remove a check. The watch list lives in `~/.shares/center/programs.json`.
- **Paired Windows PCs** — use the 1.8.0 agent. Save the following as UTF-8 `shares-programs.json` beside the release verification key (normally beside `field.env`) and restart the agent. Remove that file and restart to opt out.

```json
{"programs":["notepad.exe","PrintBridge.exe","svc:EventLog"]}
```

Watch up to eight apps and services combined per PC. Use a service's short name prefixed with `svc:`. Service monitoring is read-only. Stopped or paused services count as failures. Missing services, pending transitions and query errors are shown separately and excluded from uptime.

Leave out paths, arguments and wildcards. Every 10 seconds ShareS checks visible instances and their combined working set. A [Windows main window](https://learn.microsoft.com/en-us/dotnet/api/system.diagnostics.process.responding?view=net-10.0) that fails to respond makes the program **Not responding**. Background processes without a main window get presence checks only. Checks may take longer with multiple frozen windows. All signed-in dashboard users can see the results. Only a local center administrator can open the picker or edit the management list.

**Day / Week / Month** selects the last 24 hours, 7 days or 30 days, including the current minute. **Export CSV** saves the selected period by monitor. Availability is the percentage of healthy checks among known results. Exits and frozen windows count as failures. The summary combines samples and excludes agents without results for that period.

Select a name for counts, restart state, latest chat delivery and the last 12 state changes. The timeline shows observed failure signals, restart requests and confirmed recovery. It cannot identify an internal software defect. Existing v1.2 counters carry forward without inventing older history. Minute counters and events persist in a local `.uptime` file about once a minute and on clean shutdown. The latest 30 bars reset on restart.

### Allow a local restart

On the PC running the program, open **ShareS** from Start, select **Management server** or **Field agent** (choose the matching field.env) and open **Recovery policy**. Choose **Yes** to approve a monitored executable or **No** to revoke it. Set 2–6 consecutive missed checks, a 1–60 minute cooldown and 1–3 total attempts. Defaults are two checks, ten minutes and one attempt. Existing approvals keep the single attempt. After approving, run that app normally so ShareS observes the exact path. The setting applies on the next check. No dashboard user can grant this permission remotely.

For the source build, use the following commands from the repository root. For a paired agent substitute the full path to `field.env` for `center`. In the installed directory use `.\node.exe` instead of `node`.

```powershell
node field/restart.mjs approve center "C:\Apps\Checkout.exe" 2 10 1
node field/restart.mjs revoke center "C:\Apps\Checkout.exe"
```

Use only trusted, locally installed programs designed to start without arguments. An intentional exit also counts. Revoke before maintenance. Approvals live under `~/.shares/approvals` and are separate from the watch list. Removing a watch suspends monitoring but does not revoke approval. After the configured number of consecutive absences ShareS checks the path, SHA-256, approval and absence again. It launches in the current user's session. If no process appears, extra attempts require an explicit higher limit, a full cooldown, repeated confirmed absences and fresh approval checks. An unknown sample breaks the absence streak. A failed safety check, launch error or exhausted budget pauses automated recovery for local review. Start the approved application manually to rearm. The timeline and opted-in chat alerts report retries and holds. A repeat exit during the configured cooldown requires manual review. A changed binary requires new approval. ShareS never kills frozen windows. Use one monitoring instance per host and executable.

### Program alerts

In the Windows launcher select **Telegram / Discord**. Enter a Telegram bot token and chat ID, a Discord webhook URL or both. Check the option to include monitor names for program and service alerts. Save, stop the previous instance and launch again with **Send alerts to configured channels** checked. Saving alone sends nothing. Saved settings replace both chat environment destinations. **Forget saved** restores environment fallback on the next launch. Windows [DPAPI](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.protecteddata.protect?view=netframework-4.8.1) encrypts the file for this Windows user. Protect that account and remove saved credentials before uninstalling.

For environment-based configuration, set `SHARES_PROGRAM_ALERTS=1` on the management PC, configure [Telegram or Discord](#history-and-alerts) and enable **Send alerts to configured channels** at launch or run `npm run center -- --alerts`. This opts in to sharing the device ID, executable name, event, time and recovery duration with those channels. Credentials and executable paths stay on the PC. Other configured kiosk alerts remain enabled. First observed outages, state changes and recovery are sent once per transition during the session. An unknown check cannot clear an incident. Failed messages are shown without automatic retries.

### Windows tray and theme

Double-click the ShareS tray icon to reopen a local dashboard. Right-click for the initial setup code when available or **Stop ShareS and exit**. Field mode has no dashboard link. The source CLI still runs in a console. The dashboard initially follows the system theme and stores your selection in the browser.

Design references include the status history in [Uptime Kuma](https://github.com/louislam/uptime-kuma) and resource trends in [Beszel](https://beszel.dev/guide/what-is-beszel).

### Try a rollback in under a minute

[**Start the guided browser demo →**](https://hajw1215-sketch.github.io/shares/?pilot=1) · [Two-PC pilot](PILOT.md) · [한국어 시범 운영](PILOT.ko.md)

1. Schedule the sample update for Kiosk 01. The receipt stays at **$12.50** while the build ID changes.
2. Simulate a restart, then roll back. Can you find the original ID again?
3. [Tell us the first step that was unclear](https://github.com/hajw1215-sketch/shares/issues/1). A one-line result is enough. Keep addresses, screenshots and device logs private.

The browser simulates the fleet. For a real worker process, use `npm run pilot -- --local` from the main branch after [setting up dependencies](PILOT.md#prepare-the-management-pc). The optional `--pair` path only reads status. You can try the demo without an account, installer or hardware.

### Explore the full dashboard

1. In the [interactive demo](https://hajw1215-sketch.github.io/shares/?v=180), choose **＋ Add device → Read sample QR → Register and check status**.
2. Open **Batch actions → Select eligible → Review selection**. Confirm the update for Kiosk 01 and Lobby 04. Each runs a new WebAssembly build and checks the $12.50 receipt.
3. Open **Batch actions** again, choose **Roll back** and repeat the selection. Check **Audit log** for each result and select a kiosk to see CPU, memory and disk use.

The demo uses simulated device states and resource readings. It decodes a bundled sample QR locally, runs bundled modules and sends no messages. Reload to reset the simulated fleet and audit log.

### Practice recovery

1. On Kiosk 02, read the **AI recovery plan** and click **Enable auto-recovery**. Check the verified build and $12.50 receipt.
2. Click **Simulate crash** within 60 seconds. Compare the updated plan with Kiosk 03, which has lost contact. A disconnected agent cannot receive a remote restore.
3. Open **Incidents & alerts**, filter by device, then export the filtered JSON. The public site starts with three simulated kiosks and uses local storage. Alerts are previews. Reloading starts a fresh simulation with the previous incident history.

4. Switch **Preview role** to **Viewer** to see the read-only dashboard. Open **Incident report**, choose a period and export CSV. The public demo never asks for a password or connects to field PCs.

## Management server

Use one trusted host on a private subnet. The management server runs independently of browser tabs and polls all registered agents every two seconds. It keeps its own **separate accounts**, device registrations, latest deployment outcome per device and history under `~/.shares/center`. Keep this directory private. Run one server per registry. Existing `fleet.json` dashboards keep working separately.

### Start and enroll

From the source ZIP with Node.js 22+, run the following in a terminal. The Windows launcher offers **Management server → Save and launch** for the same local mode.

```sh
npm ci --ignore-scripts
npm run center
```

1. Open `http://127.0.0.1:8740` on the server. Create the first administrator using the setup code printed there. Keep the process running.
2. To register an **existing** trusted pair, run `npm run invite -- "/path/to/pair" --updates` in another terminal. On Windows you can also choose **Management server → Invite…** and select the pair's private `developer/developer.env`. Pick **No** for monitoring only or **Yes** for signed module updates. A separate `--recover` flag on the CLI allows manual recovery if the field agent also consents.
3. For a **new** device, install Python 3.10+ and the dependencies from `tools/requirements.txt` in an activated virtual environment. Run `npm run invite -- --new 192.168.1.42 --updates` with the actual field IPv4 address. This generates a unique pair under your home directory. Transfer only `field/` privately to the field PC and start its [LAN agent](#two-pc-recovery). Keep the developer folder on the server. The default field port is 8443.
4. As administrator, choose **＋ Add device → Scan QR** on the management dashboard. Take a photo of the QR on the server or choose **QR image**. You can also enter the 15-minute single-use code manually. Add a unique name and the site. Check the device ID against the invitation. The server verifies the live peer over pinned mutual TLS before saving the registration. If the code expires, issue another for the same pair. No server restart or manual JSON edits are needed to enroll.

The QR contains the short device ID and the one-time code. Keep both private. The dashboard decodes the image locally (up to 16 MiB). Only the registration fields go to the server. Check the ID before confirming. Keep the QR out of shared screenshots and photos. The QR reader is bundled with its Apache 2.0 license in [qr-reader.js](docs/qr-reader.js). Regenerate it with `node tools/qr-reader.mjs` after `npm ci --ignore-scripts`.

### Connect a branch over a private VPN

Use an existing private IPv4 VPN that preserves the source IP. The standard VPN agent relies on your VPN configuration. The optional screen mode also checks the Tailscale CLI. Allow only the management PC to reach TCP 8443 on the field interface. Keep both the agent and the console off the public Internet. This route is for the management server to contact field agents. Browser access to the server still uses localhost or the existing private-subnet HTTPS mode.

After installing the pairing prerequisites above, substitute your actual VPN addresses. In this example the kiosk is `100.70.1.42` and the management PC is `100.70.2.8`.

```sh
npm run invite -- --new 100.70.1.42 --vpn-center 100.70.2.8 --updates
```

Transfer only `field/` privately. With the VPN connected, use **Field agent (VPN)** and this pair's `field.env`, run its `start-field.cmd` or, from that directory, run `node --env-file=field.env app/field/main.mjs --external`. Enroll using the invitation above. The management client binds its VPN source IP. The field listener binds its exact local IP, checks the source IP and requires the paired management certificate. Both endpoints use TLS 1.3 with certificate verification and pinning. Use a new pair for changed addresses or old unpinned external setups. Never add a public port forward.

### Schedule by site

1. Sign in as an administrator. Open **Sites & schedules → Edit sites**. Enter a new or existing site name, select members and choose **Assign to site**. A device belongs to one site. Moving all members removes an empty group from the selector.
2. In **Schedule update**, select a site and local date and time up to 30 days ahead. Check the selected devices, current builds and target SHA-256 digests before confirming. Only eligible, update-enabled members are included. New members never join an existing schedule.
3. Use **Activity** to cancel a pending job or inspect per-device results. Close the browser if desired. Keep one center process running with a synchronized clock. A schedule is stored as an absolute time in `~/.shares/center/schedules.json`. The center keeps up to 100 jobs and never discards a pending job to make room.
4. At dispatch, ShareS checks the scheduling administrator, device identity, current site, staged build and live version. A changed account identity, missing privilege or stale target blocks the corresponding operation. Up to three devices run concurrently. Review partial results and the audit log. A job more than five minutes late expires. If the center stops during dispatch, it marks that job **Unconfirmed** on startup and does not resend it. Inspect live versions before scheduling again.

### Verify restart and recovery

A v1.0 network agent writes `shares-state.json` beside the release verification key. Keep this directory private, writable and on persistent storage. It contains the current and previous signed modules and up to 100 build events. On startup the agent verifies both signatures and tests the active module before serving requests. A damaged checkpoint stops startup. Preserve it for inspection and recover from a trusted backup. The local event history is informational. Anyone with write access to the host could replace the file with an older valid checkpoint.

After a Windows reboot start the agent again, or opt into launch at sign-in and ensure networking is ready. Check **Build & rollback history** for the restart and compare the digest. The launcher is a per-user application. A v0.9 agent cannot transfer its volatile versions. Deploy an approved initial module after upgrading and a second distinct version to enable rollback.

Run `npm run soak -- 3600` with the pairing prerequisites for one hour of two-agent loopback checks. The test creates temporary LAN and routed pairs, polls real child processes about every two seconds, restarts an agent every five minutes and verifies rollback, redeployment and the $12.50 quote. The [release](https://github.com/hajw1215-sketch/shares/releases/tag/v1.8.0) includes a shorter 320-second loopback run. Repeat on dedicated hardware before field deployment. This test does not reboot Windows or traverse a physical VPN.

For the separate center restart test, set the environment variable `SHARES_SCHEDULE_TEST_SECONDS` to `1800` and run `node --test --test-name-pattern="two pinned" test/network-pair.test.mjs`. The test registers two temporary loopback agents, schedules one update, starts the center again six times and checks both live versions throughout the wait. Without this variable the test uses a short delay and one restart.

### Verify the Windows build

**The installer and launcher are self-signed.** Windows may show an untrusted publisher. The release includes the public DER certificate `ShareS-1.8.0.cer` for comparison. Its SHA-256 is `00E889749FDB1A8BFD802F359EA1E53E800EBA783A923B4628EA43D4D1E348B5`. This local signature does not establish a publicly trusted publisher identity. Do not install the certificate as a trusted root or bypass security warnings. Follow your organization's software policy.

```powershell
Get-FileHash .\ShareS-Setup-1.8.0-win-x64.exe -Algorithm SHA256
Get-FileHash .\ShareS-1.8.0.cer -Algorithm SHA256
(Get-AuthenticodeSignature .\ShareS-Setup-1.8.0-win-x64.exe).SignerCertificate.Thumbprint
```

Compare the file hashes with the release checksum list. The signer thumbprint should be `31CAD401443CFD09362C935BC77E6B63D7097A7C`. To sign your own build, set `SHARES_SIGNTOOL` to the absolute path of the Windows SDK SignTool and `SHARES_SIGN_THUMBPRINT` to your own CurrentUser/My code signing certificate thumbprint before running `windows/build.py`. With both variables unset the build is unsigned.

### Fleet operations

- **Batch update** — open **Batch actions**, choose up to 12 eligible devices and review IDs, revisions and complete SHA-256 digests. Each request runs at most three operations concurrently. A busy, offline or changed target cannot hold back successful changes to other devices. Inspect each result before retrying. An unconfirmed result requires a fresh read.
- **Rollback** — choose **Roll back** in Batch actions or on an individual device. A v1.8.0 field agent retains the immediately preceding signed pricing module on disk. The agent validates a signed approval for this exact transition, checks the cached signature again and tests the candidate before activation. A successful rollback consumes that previous version. A fresh installation or first deployment has no rollback target. Worker recovery restarts the current version.
- **Resource use** — the field agent reports host CPU utilization between samples, used physical memory and used blocks on the volume containing the field application. Polling normally runs every two seconds and disk figures refresh about every ten seconds. A dash indicates a missing sample, unsupported agent or disconnected device. Values exclude process lists and file paths.
- **Audit log** — only central server administrators can view and export the latest 1,000 entries from `~/.shares/center/audit.json`. Entries include administrator setup, sign-ins and sign-outs, account changes, registration, manual recovery, deployments, rollbacks and selected denied attempts. Batch IDs group device results. The host owner can modify the local file. Protect exports and restrict access to this directory.

### Deploy a kiosk update

The host stages one pricing module when the server starts. The default `repaired` module is for test kiosks. To stage your own reviewed pricing module, set **both** `SHARES_KIOSK_WAT` (absolute path to a local WAT file) and `SHARES_KIOSK_REVISION` (a short release name) in the server environment and restart. For example, to stage the bundled baseline for a test device in PowerShell, run the following after stopping the existing server.

```powershell
$env:SHARES_KIOSK_WAT = (Resolve-Path .\examples\kiosk.baseline.wat).Path
$env:SHARES_KIOSK_REVISION = "pricing-2"
npm.cmd run center
```

Only administrators can approve deployments to update-enabled pairs. Select an idle or running device, review its ID, revision and SHA-256, then choose **Apply update**. The server signs the staged payload for that pair. A stale source build, invalid signature or failing pricing test blocks activation. Success requires a fresh matching revision, digest and $12.50 receipt. If delivery is uncertain, inspect the active build before retrying. The last attempt, actor and time are retained.

The browser cannot upload programs or issue shell commands. The update target is the ShareS kiosk pricing module. Windows, the agent executable and other installed applications remain outside its scope.

### Connect from a phone

Complete administrator setup locally first, then stop the server with Ctrl+C. Provide a dedicated PEM certificate chain and key for the server. The certificate must cover the selected private IPv4 address in its IP subject alternative names and be trusted by the phone. Use a trusted private subnet and keep TCP 8740 off the public internet. Do not reuse field identities.

```powershell
$env:SHARES_CENTER_CERT = "C:\private\center-chain.pem"
$env:SHARES_CENTER_KEY = "C:\private\center-key.pem"
npm.cmd run center -- --https 192.168.1.10
```

Replace the example IP with the server's own LAN address. On the same subnet, open the printed HTTPS URL, sign in and use the dashboard. This mode requires TLS 1.3. Without `--https` the server stays on loopback. Append `--alerts` last to opt into [notifications](#history-and-alerts).

## Windows setup and access

**Upgrading from 1.0.0, 1.1.0, 1.2.0, 1.3.0, 1.4.0, 1.5.0, 1.6.0 or 1.7.0** — stop active consoles first. Setup retains the old folder and moves matching ShareS Start menu and any existing sign-in shortcut to 1.8.0. Reopen the desired mode from Start after closing the center.

**Upgrading from 0.7.0, 0.8.0 or 0.9.0** — close ShareS and rerun the old installer to remove its shortcuts before installing 1.8.0. Existing dashboard accounts and monitoring data are retained. Keep existing center accounts. For telemetry and rollback, upgrade the field agent as well. On Windows, launch the new **Field agent** with the existing private `field.env`. If using a packaged folder, replace its `app/field` and `app/shared` runtime files from this release while stopped, leaving the paired identities in place. Start the agent again and deploy the approved module to the empty worker.

1. Download the [Windows x64 installer and SHA-256 checksums](https://github.com/hajw1215-sketch/shares/releases/tag/v1.8.0). The installer is [**self-signed**](#verify-the-windows-build). Windows may show an untrusted publisher. Check its hash with `Get-FileHash` and follow your organization's software policy. It uses .NET Framework 4.8 and includes Node.js 24.24.0 and wabt.
2. Choose **Install and open**. The tray application and browser open after installation under `%LOCALAPPDATA%\ShareS\1.8.0`. Open **ShareS** from Start, select **Practice dashboard** and choose **Save and launch**. For a paired fleet, choose **Fleet dashboard** and select your private `fleet.json`. **Field agent** accepts a trusted `field.env` for LAN mode. Use the VPN option for routed pairs. Recovery flags are off by default. Saved builds are verified on startup. Use the [source workflow](#two-pc-recovery) for initial pairing, signed deployments and on-site recovery flags.
3. To run the selected mode at Windows sign-in, check **Launch this mode when I sign in to Windows** and save. It uses the current user's [Startup folder](https://support.microsoft.com/en-us/windows/experience/startup-boot/configure-startup-applications-in-windows). It is off by default and requires an interactive sign-in. Clear the checkbox and save to disable it. Stop the launcher from its tray menu or press Ctrl+C in CLI mode. To uninstall, close ShareS and rerun the same installer. It retains `launch.txt` in the parent folder, accounts, history and private pairing data.

**First login for every local dashboard mode, including upgrades from v0.6.0.** Open the local dashboard, use the one-time setup code from the tray or CLI console and create an administrator. Choose a 3–32 character name starting with a lowercase letter, using lowercase letters, digits, dots, underscores and hyphens. Use a unique 12–128 character password. Keep `~/.shares/accounts.json` private. It contains salts and scrypt hashes. Use one dashboard process per Windows user. The console requires sign-in on refresh and expires sessions after eight hours. Protect the Windows account and private files too. Dashboard roles apply to the web console. Protect host access and CLI credentials separately.

| Role | Permissions |
| --- | --- |
| Viewer | Read device status and history, export reports |
| Operator | Viewer permissions, practice actions and permitted manual recovery |
| Administrator | Operator permissions plus account management and, on the central server, device enrollment and approved updates |

Changing or removing a role revokes that account's sessions. An administrator cannot edit their own role. Device-side recovery permissions still apply.

**Build Setup from source** on Windows x64 with Python 3.10+, .NET Framework 4.8 and the [official runtime ZIP](https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip). Run `npm ci --ignore-scripts`, then `python windows/build.py ShareS-Setup.exe node-v24.24.0-win-x64.zip`. The builder checks the pinned runtime SHA-256. To test installation, shortcuts, login, signed pricing and removal in an isolated temporary directory, run `(Start-Process .\ShareS-Setup.exe -ArgumentList '--self-test' -Wait -PassThru).ExitCode` in PowerShell. Expect zero.

### Run from source

To run three independent signed workers on one PC with Node.js 22+, open a checkout and run the following commands.

```sh
npm ci --ignore-scripts
npm run dashboard -- --sandbox-fleet
```

Open the printed loopback address. Kiosk 02 has automatic recovery enabled. The other two require manual intervention. Stop the sandbox with Ctrl+C.

## Manage a fleet

[Pair each field PC separately](#two-pc-recovery) on a trusted private network. Keep the developer folders and fleet configuration outside the checkout. Copy [the example](examples/fleet.example.json) to a private `fleet.json` and edit it.

```json
[
  { "name": "Lobby", "site": "North", "pair": "./pairs/lobby", "recover": true },
  { "name": "Cafe", "site": "South", "pair": "./pairs/cafe", "recover": false }
]
```

```sh
npm run dashboard -- --fleet "/path/to/fleet.json"
```

- Use 1–12 distinct pair roots. Paths resolve relative to the JSON file. Choose a unique name and a site for each device. Labels allow letters, numbers, spaces, periods, underscores and hyphens up to 36 characters.
- **Read-only by default.** Set `recover` to the boolean `true` only for approved targets. The field agent must also allow manual recovery. A separate on-site startup flag controls automatic recovery. Search by name or fingerprint prefix and filter by site or state. Different devices can recover concurrently. Each device accepts one dashboard action at a time.
- **Recovery advice** combines the local AI classification, current status, recovery permission and observed stops in the past hour. For example, repeated exits prompt an on-site review. Each plan includes a check. A recommendation never starts a recovery.

### History and alerts

The developer dashboard records transitions while its process is running, even when its tab is closed. Use one dashboard process per pair. Each full certificate fingerprint has a separate JSON file in `~/.shares/fleet-history`. Local practice uses `~/.shares/sandbox-history`. The latest 100 events per device survive restarts. If storage fails the dashboard shows a warning and keeps the current session in memory. Treat the directory and exported files as private.

Outage durations are measured between developer observations and can include monitoring gaps. Brief changes between polls may be missed. A link coming back closes only the connectivity incident. A running worker closes its outage. A separate verification entry records the field agent's automatic recovery time. Past pricing errors are observations, not new outage alerts.

**Incident report** counts the last 24 hours, 7 days or 30 days across the fleet, independent of history filters. Counts are limited to the retained 100 events per device. The mean includes the full observed duration of each worker outage cleared in the period, including those opened earlier. A blank mean indicates no samples. CSV includes UTC bounds, per-device and combined counts, mean milliseconds, verified automatic recoveries, held attempts and failed or unconfirmed alert events. One event can affect multiple channels.

**Chat delivery is optional.** Set one or more destinations privately in the dashboard process environment. Only enable the launcher alert checkbox or append `--alerts` when you want live messages. Practice events can also trigger real messages. Keep all credentials out of the browser, repository and fleet configuration.

- **Mobile push** via [Pushover](https://pushover.net/api) uses `SHARES_PUSHOVER_TOKEN` (application token) and `SHARES_PUSHOVER_USER` (recipient or group key). Configure the recipient's Pushover app and enable OS notification permissions. Start the center with `npm run center -- --alerts`, or add `--alerts` after your HTTPS arguments. While the server runs, worker outages, lost connections, recoveries and automatic recovery holds or failures can reach the mobile app even with the dashboard closed. Only a positive provider response counts as sent. Delivery to a particular handset remains unconfirmed. Never put these keys in the public demo.
- [Telegram](https://core.telegram.org/bots/api#sendmessage) uses `SHARES_TELEGRAM_TOKEN` and `SHARES_TELEGRAM_CHAT`. Give the bot permission to post in the intended destination. Use a numeric chat ID or an @channel username.
- [Discord](https://docs.discord.com/developers/resources/webhook#execute-webhook) uses `SHARES_DISCORD_WEBHOOK`. Supply the channel's HTTPS webhook URL on discord.com without query or fragment. Mentions are disabled. Both chat integrations check for a message ID and record outcomes independently.

**Generic JSON webhook.** Set `SHARES_ALERT_URL` privately in the dashboard environment to an HTTPS receiver you control. Append `--alerts` as the final flag. For a local test receiver, HTTP is allowed only on 127.0.0.1 or ::1. Keep the URL out of the repository, browser and fleet file.

```sh
npm run dashboard -- --fleet "/path/to/fleet.json" --alerts
```

Each generic webhook POST contains only the short device ID, observation time in Unix milliseconds, event type, transition and optional duration in milliseconds.

```json
{"device":"1a2b3c4d","at":1797700000000,"kind":"worker","change":"cleared","ms":4050}
```

The receiver gets worker and connection incidents opening and clearing, plus separate automatic recovery holds and failures. Repeated polls do not resend the same transition. Delivery is best effort with a four-second timeout, up to eight outstanding notifications per device, no redirects and no retries. A 2xx response means the endpoint accepted the POST. Use **Delivery failed** to find failed or unconfirmed attempts. Disabling alerts does not replay earlier events when they are enabled later.

## Recovery policy and AI diagnosis

- **Off by default.** Only a local startup flag enables automatic recovery. The field agent tracks the active child process, waits three seconds after exit, then tries once. It verifies the cached signed packet, reruns pricing tests and checks the live revision, SHA-256 and $12.50 receipt. It needs neither a model nor a dashboard connection.
- **Stop conditions.** A second exit within 60 seconds of the previous attempt stays on hold until intervention. A failed verification also stops automation. Review the incident before a manual restore or a separate signed deployment. Closing the agent cancels pending work. A replacement build invalidates the old recovery. Counters and payloads live in memory.
- **Local AI.** The [k-nearest-neighbors classifier](docs/diagnosis.js) compares the current observation to synthetic incident examples. It uses state, exit category, recovery result, journal history and a normalized price error when available. It requires two agreeing neighbors among three and limits the distance to the closest case. It can abstain. The labels are hypotheses, with no measured accuracy on production incidents. No external inference request is made by the dashboard.
- **Optional Codex report.** On a paired developer PC with a signed-in native Codex CLI, run `npm run diagnose -- --pair "<pair-root>"` and optionally append `--ko`. This requests one model turn using your account. The [report command](developer/diagnose.mjs) reads one observation and sends categories, ticket availability, receipt match and a rounded, bounded price-error ratio. It excludes identifiers, addresses, raw logs, orders, keys and source. It prints a hypothesis, evidence, uncertainty, a check, a recovery recommendation and a stop condition. It has no recovery or deployment step. The default CLI model can be overridden with `SHARES_CODEX_MODEL`.

**Test scope.** Two packaged agents with distinct identities ran concurrently over mutual TLS on one Windows PC. Tests also covered 12 simulated sources, a local webhook receiver, simulated Pushover, Telegram and Discord responses and injected Codex responses. Multiple physical PCs, production receivers and live Codex reports remain unverified.

## Two-PC recovery

Use two dedicated test PCs on the same private IPv4 subnet with Node.js 22+. The developer PC also needs Python 3.10+ in a virtual environment. Start with a fresh v1.8.0 checkout or the [release ZIP](https://github.com/hajw1215-sketch/shares/releases/download/v1.8.0/ShareS-1.8.0.zip). Older field packages lack automatic recovery.

**1. Developer PC** — In PowerShell at the project root, supply the field PC's address and create a new pair outside the checkout.

```powershell
npm.cmd ci --ignore-scripts
python -m pip install -r tools/requirements.txt
$pair = Join-Path $HOME "shares-pair-070"
$fieldIP = Read-Host "Private IPv4 address of field PC"
python tools/pair.py --address $fieldIP --out $pair
```

Transfer only the generated **field** directory to a private folder on the field PC through a trusted channel. Keep the developer directory private. The default TCP port is 8443.

**2. Field PC** — In the copied field directory, start an empty test agent. Leave this terminal open.

```sh
node --env-file=field.env app/field/main.mjs --lan --drill --auto-recover
```

**3. Developer PC** — Wait for `Kiosk listener ready.`. In the original PowerShell window, run the signed trial on the empty agent. This uses a prewritten sample and makes no AI request. It sends a baseline, a faulty update and a repair. Skip the trial if a signed kiosk module is already running.

```powershell
npm.cmd run trial -- --pair "$pair" --drill
npm.cmd run dashboard -- --recover-pair "$pair"
```

Open the printed loopback URL on the developer PC. Note the active revision and full digest. Keep the dashboard on this trusted PC.

**4. Trigger and verify** — Type `drill` in the field terminal and press Enter. This stops only the test kiosk worker. Look for **Auto-recovered · verified** and the elapsed time. The two-second refresh can miss a short interruption. Repeat the drill within 60 seconds to see **Auto-recovery paused**. Review the cause, then confirm **Restore worker**. The revision and full digest must match the pre-fault values and the reference order must return $12.50. Stop both processes with Ctrl+C.

| Situation | Behavior |
| --- | --- |
| Worker stopped | The field agent rechecks the cached signature, starts a fresh worker and reruns the pricing checks. The dashboard reads the live revision, full digest and reference total again. |
| Agent unreachable | Live values disappear. The dashboard queues no restart. An opted-in field agent can still recover locally if it is running. |
| Agent restarted | A v1.0 network agent reopens the current signed module and restores any rollback target from its checkpoint. |
| Request lost or stale | Refresh status before acting. A recovery request is bound to one incident on one device. The dashboard never retries a write automatically. |

Use `--lan --auto-recover` for automatic recovery alone. Add `--allow-recovery` to allow manual restores too. Use `--lan --drill` for the manual exercise without automation. The default `--lan` and `start-field.cmd` keep recovery disabled. On the developer side, `--pair` remains read-only and can observe automatic recovery. Use `--recover-pair` only for the devices you intend to restore. A recovery never accepts a new payload or a command to stop the remote worker.

## Monitor a device

[Open the dashboard](https://hajw1215-sketch.github.io/shares/?v=180) and choose **Kiosk 01**. Click **Apply repair**. The total stays at $12.50 while the active payload changes from `ab860b22` to `1f6b2428`. Open the full SHA-256 to compare builds. Disconnect a simulated kiosk, filter by **Offline**, then reconnect it.

| Mode | Data and controls |
| --- | --- |
| Browser demo | Three starting devices and an optional fourth use bundled WebAssembly. Repair, replay and disconnect affect only this tab. No device credentials or network access to an agent. |
| Local sandbox | A real field agent runs an isolated kiosk worker on your computer. The sandbox signs prewritten releases with an ephemeral key. Choose **Simulate crash**, then **Restore worker**. |
| Management server | Register paired devices and approve host-staged signed pricing modules from the local or HTTPS console. |
| Paired monitoring | Poll up to 12 configured agents over pinned mutual TLS. Read-only by default. Enable manual recovery per device on both ends to restore a stopped worker. |

### Start the local dashboard

Use Node.js 22+ in a fresh checkout. No Python, AI account or second machine is needed for the sandbox.

```sh
git clone https://github.com/hajw1215-sketch/shares.git
cd shares
npm ci --ignore-scripts
npm run dashboard
```

Open the printed `http://127.0.0.1` URL on the same computer. Use **Replay failed update** to return to the baseline and reject the broken candidate again. Stop with Ctrl+C. Use a trusted computer, since other local users may be able to reach this loopback service. Keep the port private.

### Monitor paired agents

After [pairing your devices](#use-a-second-laptop) and starting each field agent, run the dashboard from the checkout. Each argument is a pair root containing its private `developer` directory. Give each field agent its own pair. Omit the second flag for one device.

```sh
npm run dashboard -- --pair "/path/to/pair-a" --pair "/path/to/pair-b"
```

- The dashboard labels devices with the first eight characters of their TLS certificate fingerprint. The **active build** uses the separate module digest. Authentication uses the full certificate pin. The monitor reads the TLS identity without loading the release signing key.
- Each device is sampled every two seconds, with at most one read cycle in flight per device. The browser refreshes every two seconds. Network errors hide the current build and price. A reading older than ten seconds is marked offline. **Idle** means the agent has no release. **Worker down** means the agent responded but the worker could not report its state.
- The connection strip shows the last 30 reads for the selected device. Empty slots have no observations. Green means the agent responded, even if its worker stopped. Stripes indicate a missing response.
- Agents retain up to 50 journal entries. The dashboard shows the latest issue category. History may include rejected candidates even after a repair. The feed records the last 30 changes observed in this tab, using local observation times. Short transitions between samples can be missed. The dashboard never sends raw logs or device credentials to the browser.
- For an offline walkthrough, download [ShareS-1.8.0.html](https://github.com/hajw1215-sketch/shares/releases/download/v1.8.0/ShareS-1.8.0.html) or run `node tools/offline.mjs ShareS-1.8.0.html`. External links require connectivity.

## Try the order lab

**Did the fix run, or did the kiosk just keep the old version?** Both can display `Total 12.50`. ShareS checks which signed WebAssembly module is active and replays the exact input that failed.

Choose **No discount** in the [order lab](https://hajw1215-sketch.github.io/shares/lab.html). The candidate, the live kiosk and the expected price all say **$15.00**. Should this update ship?

1. **Release checks** shows that the candidate passed just one of four orders. The other three catch a discount added instead of subtracted. The kiosk keeps the baseline.
2. Click **Apply repair**. Four checks pass and the active build changes from `ab860b22` to `1f6b2428`. The receipt still says **$15.00**.
3. Run the signed trial below to verify the same payloads with a separate field process. The browser alone runs bundled WebAssembly locally, without a device, signing keys or model access.

For an offline demo, open [ShareS-lab-1.8.0.html](https://github.com/hajw1215-sketch/shares/releases/download/v1.8.0/ShareS-lab-1.8.0.html) in a browser. To build it from source, run `node tools/offline.mjs ShareS-lab-1.8.0.html lab` with a new output filename.

## How the Node.js prototype works

The developer process runs the Codex CLI, compiles a proposed repair and signs the release. The field agent runs a small pricing function and keeps the last healthy version if the candidate fails.

```text
Developer process                                 Field agent
Codex CLI ← failed source + observed case   ←───  bounded error journal
    ↓                                             ↑
WAT → compile → sign  ───── mutual TLS ────────→  verify → isolated worker
    ↑                                             ↓
compare revision, digest and live results   ←───  test → activate or keep healthy build
```

## Try it on one computer

With Node.js 22+ and npm, run the [repair test](test/repair.test.mjs) from the checkout. It uses a fixed proposal in place of a model call. No AI account or second device is required.

```sh
git clone https://github.com/hajw1215-sketch/shares.git
cd shares
npm ci --ignore-scripts
node --test --test-name-pattern="one proposal uses only" test/repair.test.mjs
```

The test checks that two items at 750 cents with a 250-cent discount cost **1,250 cents**. The [broken module](examples/kiosk.broken.wat) adds the discount instead. The agent rejects the 1,750-cent result, keeps the baseline and then verifies the repaired revision.

## Replay a signed repair

After the Node.js setup above, use Python 3.10+ in a virtual environment with a private home directory. Run these commands at the repository root. If Python is installed under another name, set `SHARES_TEST_PYTHON` to its executable path.

```sh
python -m pip install -r tools/requirements.txt
npm run replay
```

The command starts a temporary field agent on loopback. It signs and sends three releases over mutual TLS, retrieves the failed order, applies [the bundled repair](examples/kiosk.repaired.wat), then checks the running build and replays the order. It makes no model request. On normal completion it stops the agent and removes the temporary identities.

| Step | Payload prefix | Evidence in the JSON result |
| --- | --- | --- |
| Seed | `ab860b22` | `baseline.revision` names the initial active build. |
| Reject | `af9754f7` | The candidate returns 1750 instead of 1250 cents. `rejected.restored` equals `baseline.revision`. |
| Verify | `1f6b2428` | `verified.active` names a different revision. `verified.corrected.actual` is 1250 for the same input. |

`sourceOrigin` is `bundled-wat`. The eight-character prefixes help compare the browser and CLI results. The Node.js check uses the full payload digest. A test runs both against the same fixtures. The browser checks four visible orders. The agent runs its own pricing checks and replays the failed input.

To save the JSON locally, run `node developer/trial.mjs --local --sample > replay.json`. The sample flag only works with `--local` and cannot be combined with `--ai`.

### Run the full suite and receipt demo

With the dependencies above installed, run the following commands.

```sh
npm test
node developer/demo.mjs
```

The tests use injected proposals and a bundled repair. The small receipt-template demo uses local pipes and a scripted correction. Both run without a model account. The TLS fixture tests require Python with the dependency above.

### Try a live repair

Sign in to a native Codex CLI on the developer PC. This command requests one model turn and uses your account allowance. It creates temporary identities, runs the packaged field agent on loopback, then stops it and removes the temporary pair.

```sh
npm run trial -- --local --ai
```

Read the [trial summary](developer/trial.mjs) in three steps.

| Check | What to look for |
| --- | --- |
| Failure reproduced | `rejected.actual` is 1750 and `rejected.expected` is 1250. |
| Baseline preserved | `rejected.restored` matches the baseline revision. |
| Repair verified | `verified.active` names the repair. The agent reports the expected release digest and `verified.corrected.actual` is 1250 for the original input. |

The [verification code](developer/repair.mjs) reads the active revision and digest before and after testing. The [trial tests](test/repair-trial.test.mjs) also cover a mismatched digest and a missing replay.

## Use a second laptop

For the no-model recovery exercise follow [Two-PC recovery](#two-pc-recovery). The following optional workflow requests one Codex turn on an empty device.

Use an empty test agent on the same private IPv4 subnet. In PowerShell on the developer PC, substitute the laptop's current address. Choose a new folder outside the checkout.

```powershell
$pair = Join-Path $env:USERPROFILE "shares-pair"
python tools/pair.py --address <laptop-ipv4> --out $pair
```

Transfer only the generated `field` folder through a trusted channel to a private folder on the laptop. It includes its own TLS identity and the verification key. Keep `developer` on the PC. On Windows with Node.js 22+, open `start-field.cmd`. Alternatively, from inside the copied folder run `node --env-file=field.env app/field/main.mjs --lan`. When the listener is ready, run this on the developer PC.

```powershell
npm run trial -- --pair "$pair" --ai
```

The developer folder keeps the diagnosis and generated WAT in a unique trial directory. A trial requires an empty agent. For incremental work use `node developer/repair.mjs --help`. Run individual commands from the private developer folder using `node --env-file=developer.env <absolute-path-to-repair.mjs> ...`. Use `recover` to reconcile a missing diagnosis reply, or `verify` after an uncertain release. Stop the field process with Ctrl+C.

## Trust and scope

- The live trial sends the failed WAT, revision, one numeric failure and pricing contract to Codex. It defaults to `gpt-6.2-sol` at medium effort. Set `SHARES_CODEX_BIN` to the native executable's absolute path or `SHARES_CODEX_MODEL` to an available model. Use synthetic inputs only.
- The LAN listener checks the local subnet and mutual TLS. The repair client also pins the server certificate. A pair expires after 90 days. Generate a new pair after expiry or address changes. **Keep identities outside Git.** Use [private VPN pairing](#connect-a-branch-over-a-private-vpn) for routed field connections.
- The kiosk accepts receipt templates and small, stateless `quote(i32, i32, i32) -> i32` modules. Inputs are nonnegative integer quantities and cents whose product fits a signed 32-bit integer. The worker rejects imports, memory and start functions. It has a two-second execution budget. The live tests include fixed cases, randomized cases and the latest failed input.
- The agent keeps up to 50 diagnostic journal entries in memory. Its signed build checkpoint and version events survive restarts. General software installation, remote OS administration and protection against replacement with older valid files are outside the scope of this project.

## What evidence would you want?

[Tell us how you identified the active version](https://github.com/hajw1215-sketch/shares/issues/1). Please use invented examples only. Keep keys, addresses and real logs private.

Want to contribute? [Help explain the capped discount on the receipt](https://github.com/hajw1215-sketch/shares/issues/2). You can try the task in a browser with synthetic orders and run its tests with Node.js.

To change the browser examples, edit the WAT files in [examples](examples), run `node tools/build-browser.mjs`, then run `node --test test/browser.test.mjs`. Commit the generated `docs/modules.js` with your change.

Testing text filters instead? [RedactDiff](https://github.com/hajw1215-sketch/pii-guardrail-evals) finds a newly missed ticket even when overall accuracy improves.
