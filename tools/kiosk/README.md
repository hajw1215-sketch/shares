# Ciao! Gelato and FrameMint · 2.5 preview

**[Try the kiosk](https://hajw1215-sketch.github.io/shares/ciao/)** · [Two physical-device layout runs](../../assets/kiosk-250.json)

The development PC holds the source, compiler and local model. The second computer only needs a registered browser for the paired tests. Ciao! is also available as a standalone public demo and a Windows WebView2 app. There is no remote terminal, desktop capture or arbitrary native updater.

## Ciao! Gelato

Choose a flavor, size and cup or cone, apply the discount, then review the demo order. The local board tracks the most recent 50 tickets on this browser profile. No payment, printer or shared store backend is connected.

The pricing kernel in `docs/ciao/price.js` is the corrected WebAssembly build from the checkout trial. The browser runs it without a TypeScript compiler. The generator can compare the exact source and module hash against a receipt saved on the host. From the repository root on the host, use Node 22.15 or newer.

```sh
npm ci --ignore-scripts
npm ci --prefix tools/workspace --ignore-scripts
node tools/kiosk/price.mjs
node tools/kiosk/release.mjs
node --test tools/kiosk/check.mjs
```

For a new physical checkout run, follow [the paired device instructions](../../AGENT.md#checkout-experiment). Pass the host's local `report-agent/build-<job-id>.json` to `node tools/kiosk/price.mjs` before generating the release. Keep private host state out of the web folder.

Publish the complete `docs/ciao/` folder together over HTTPS. The worker validates each asset against the SHA-256 manifest. A partial update must fail installation. A registered app checks every minute and on reconnect. The browser schedules background timers. A waiting update activates once the basket is empty, the dialog and mobile order view are closed and at least eight seconds have passed since interaction. A second open page also checks its own idle state before reloading. The kiosk clears abandoned carts after two minutes and dismisses an unattended ticket after 18 seconds. A successful load with the worker installed is required for offline operation. There is no automatic rollback for a logically wrong release that already passed validation. Republish the known-good bundle to roll back.

To test interrupted deployment and offline recovery locally, install Python Playwright with Chromium and run `python tools/kiosk/update-test.py`. This uses a temporary local server and two copies of the kiosk UI.

## Windows x64

For the separate 2.6 packaged prototype, see [Windows update pilot](WINDOWS.md). The following instructions build the original 2.5 launcher.

On the development PC, obtain [Microsoft.Web.WebView2 1.0.4402.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50). The packaging script checks the pinned package digest. With Python and the .NET Framework compiler run

```powershell
python tools/kiosk/windows.py Microsoft.Web.WebView2.1.0.4402.50.nupkg new-output
```

The complete output folder includes the launcher, WebView2 loader, managed libraries, license files and offline web assets. It contains no development kit. Use a device with .NET Framework 4.8 and the Microsoft Edge WebView2 Runtime. The build is unsigned. Use your approved distribution and signing process before deployment. Do not dismiss security warnings.

The launcher uses the public kiosk HTTPS origin. When unavailable at startup it can show a bundled snapshot with a separate local queue. The automatic updates cover the hosted web app. The Windows launcher and bundled snapshot require separate deployment. The app does not install a service, modify startup or enter an OS lockdown mode.

The local `--self-test` and live `--check-site` flags place a sample order in a separate test profile. Exit 0 means the UI loaded, a discount was applied and the ticket appeared.

## FrameMint diagnostic loop

Use the [paired workspace setup](../workspace/README.md). Set `SHARES_FRAME=1` along with `SHARES_WORKSPACE=1` on the host before starting the center with the local Qwen adapter. With the updated receiver and existing workspace opt-in, run

```sh
node tools/kiosk/trial.mjs "Test laptop"
```

The host checks the layout formula, compiles a tiny fixed-interface WebAssembly kernel and sends that binary with 16 public numerical fixtures. The receiver pins the two reviewed module hashes. It runs the module without imports in a disposable worker and measures painted widths and output heights. Only those measurements return to the host. The model gets failing cases, a contract and the source line. The host checks its proposed expression against 112 additional inputs and sends a verified rebuild. A wrong receipt, stale session, revoked grant or unapproved formula stops the run. This checks sample geometry, not arbitrary UI correctness.

The registered field page checks its UI version every 45 seconds when automatic reconnection is enabled. Pending work, live sharing, draft input or recent interaction defers the update. A previous tab without the checker has to load the new receiver through a normal navigation or restart first. Module retries on an already compatible tab need no navigation.
