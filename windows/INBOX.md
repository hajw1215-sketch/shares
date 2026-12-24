# ShareS Inbox for Windows x64

Inbox receives work from a registered ShareS host. It uses the guest HTTPS origin and the host's existing two-factor pairing flow. Quick links expire and cannot enroll an app. A trusted distributor may put the guest origin alone in a UTF-8 file named `ShareS-Address.txt` next to the portable executable. This only pre-fills the address. Never include pairing credentials in a package.

## Build on Windows

Run from the repository root with .NET Framework 4.8, Python, Node.js and the official Node x64 ZIP. The build checks the archive digest. Use new output paths. For signing, set `SHARES_SIGNTOOL` to the full SignTool path and `SHARES_SIGN_THUMBPRINT` to the code signing certificate thumbprint in CurrentUser/My. With both unset the build is unsigned.

```powershell
npm ci --ignore-scripts
python windows/build.py ShareS-Setup.exe C:\build\node-v24.24.0-win-x64.zip ShareS-Inbox.exe
node windows/inbox-smoke.mjs
$setup = Start-Process -FilePath "$PWD\ShareS-Setup.exe" -ArgumentList '--self-test' -PassThru -Wait -WindowStyle Hidden
if ($setup.ExitCode -ne 0) { throw 'Setup self-test failed' }
```

The loopback probe uses the client, rendering and shortcut sources with a temporary directory and two processes. It checks pairing, Windows DPAPI, resuming after exit, a streamed task, PNG rendering, a receipt and revocation. To use a running local Qwen2.5-1.5B-Instruct endpoint on port 18717, run `node windows/inbox-smoke.mjs --model sample.png`. The probe does not enable startup or operate a real desktop.

Run `node windows/inbox-window-smoke.mjs` to exercise the Windows Forms window in a temporary profile with test-only shortcut paths. To inspect the two app renders with a live local model, pass `--model` followed by an existing output directory. This test invokes the sign-in argument directly. A real Windows sign-in still needs a separate check.

## Windows HTTPS checks

The receiver and the installer target .NET Framework 4.8 and use the Windows TLS defaults. A failed validation stops setup before any enrollment request is sent. The separate diagnostic connection always rejects the handshake and displays only reason codes and local time. It does not add certificates or change Windows policy. Run `python windows/inbox-tls-smoke.py` after installing the project's Python requirements to confirm both connections reject a local self-signed certificate for the wrong hostname.

## Offer a one-approval installer to a registered browser

On the build machine, set `SHARES_INBOX_ORIGIN` to the fixed guest HTTPS origin and add a fourth output argument `ShareS-Inbox-Setup.exe` to the build command. The program embeds the public origin and the signed receiver. It contains no registration key. On the host, configure the following before launch.

- `SHARES_INBOX_DEVICE` selects an existing device by its 16-character ID. The browser must have AI permission. A display name is insufficient.
- `SHARES_INBOX_FORMAT=setup` selects Windows setup. Omitting this setting selects legacy portable ZIP delivery.
- `SHARES_INBOX_PACKAGE` points to the local EXE or legacy ZIP of at most 1 MiB.
- `SHARES_INBOX_SHA256` is its lowercase SHA-256 digest. Verify the binary independently before setting this value.

The user keeps the registered tab open, downloads the setup and runs it with its original filename. A short-lived download reference associates the launch with this tab. The filename cannot authorize enrollment. Only the initiating session may approve the matching mark. New downloads replace unapproved requests. Start setup within 15 minutes, approve within three minutes and collect the one-use credential within 30 seconds. Rejection, browser disconnect or host restart invalidates pending setup.

The per-user installer puts ShareS Inbox in Start and optionally in Startup. The installed app receives host results only. Both clients appear under the original device. **Unlink Inbox** removes app access while keeping the browser. Use this to recover from an interrupted installation after approval. If local state still exists, unregister in the installed app before reinstalling. No remote uninstall is performed.

To exercise the upgrade with an existing receiver build, use `node windows/inbox-window-smoke.mjs --model C:\test-output --upgrade .\ShareS-Inbox.exe` with the local model running and an existing output directory. The fixture uses temporary Windows folders and a simulated browser decision.

## Two-PC acceptance test

- Follow the [pairing guide](../README.md#receive-work-on-windows-with-shares-inbox-v190-development-build). Verify that the same device row now indicates Windows Inbox. Close guest tabs and keep the app visible.
- Send a sample text to that app from the host. Verify the correct text, save a TXT file and check the display receipt. This receipt records a refresh of the app window, not that someone read it.
- Exit Inbox from the tray and reopen it. Wait for automatic reconnection. Pause and resume that device on the host. Send the sample poster and verify the saved 1080 × 1350 PNG.
- Enable the per-user sign-in option. After saving any open work, on the next normal Windows sign-in confirm the window opens once, connects without a new code and receives a fresh task. Both the host and the HTTPS relay must be available.
- To stop sign-in launch, clear the checkbox. Unregister before removing a portable copy. If the host was offline, revoke its device entry there as well.
