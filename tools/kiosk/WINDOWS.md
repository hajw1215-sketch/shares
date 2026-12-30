# Ciao for Windows · native update pilot

[Acceptance record](../../assets/native-260.json) · [Kiosk overview](README.md)

The main PC compiles Ciao.exe and its bundled user interface, runs a regression, asks a local model to pick a pricing correction and tests a rebuilt executable. A single kiosk can report eight synthetic amounts, its executable hash and version. The host accepts only the preconfigured Ciao build. The model can select addition or subtraction and a zero floor. It cannot supply code, URLs or commands.

| Check | Evidence |
| --- | --- |
| Development PC, unpackaged x64 executable | 2 of 8 prices correct, exit 11. After repair, 8 of 8, exit 0, including a separate cart, discount and demo ticket check. |
| Paired laptop browser | Both WebAssembly hashes and both sets of amounts matched the host. The browser executed only the price modules. |
| Host report replay | An authenticated replay rebuilt the fixed package. Windows rejected the unsigned package and the feed remained empty. |
| Installed MSIX on a second PC | Pending a trusted publisher, authorized HTTPS deployment and first installation. No field update or restart has been measured. |

The [second paired run and local signing check](../../assets/native-signing-260.json) record two separate tests. Windows SignTool added a signature and a code integrity catalog to the first passing MSIX. All original payload files matched. The untrusted signer failed the Windows trust gate. The new host build reproduced both results from the second computer's browser. No Windows package was sent to that computer.

## Reproduce on the development PC

Use x64 Windows, the Windows SDK with MakeAppx and SignTool, .NET Framework 4.8 with its compiler, WebView2 Runtime, Python 3.10+ and Node 22.15+. Install the repository dependencies and the optional CPU model adapter in `tools/qwen`. Use [Microsoft.Web.WebView2 1.0.4402.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50) and Qwen2.5-1.5B-Instruct Q4_K_M. Both inputs are checked against pinned hashes. Use fresh private output directories outside the repository.

```powershell
npm ci --ignore-scripts
npm ci --prefix tools/qwen
node --test tools/kiosk/native-check.mjs
python tools/kiosk/test_package_contents.py
node tools/kiosk/native-cycle.mjs $run $sdkPackage $model $optionalBrowserReceipt
node tools/kiosk/native-replay.mjs $replay $run $sdkPackage $model
```

The optional browser input is the host's verified checkout job JSON. Omit the argument for a host-only run. The default origin is deliberately unusable. The replay uses a disposable loopback listener, copies an unsigned candidate into the verifier and expects a signing failure. Never deploy these test outputs. The intentionally faulty regression package exists only to test the repair on the development PC.

## Deployment contract

1. Use a dedicated HTTPS origin and a publisher already trusted by the target. Set `CIAO_ORIGIN` to the origin without a path or trailing slash and `CIAO_PUBLISHER` to the certificate subject before the acceptance run and when starting the controller. Do not change trust settings to make a test pass.
2. For one new installation, set `CIAO_INITIAL_BUILD` to the validated run folder. The controller stages only its passing package. Provision a random 32-byte report credential as 64 lowercase hexadecimal characters via `CIAO_RECEIPT_TOKEN` in the controller and kiosk process environments through approved device management. Keep it out of source, packages, logs and browser storage.
3. Run `node tools/kiosk/channel.mjs $channel $sdkPackage $model` on the main PC. Protect this private folder and route only `/ciao-win/` through the authorized TLS server to loopback port 8786. Restrict access to the pilot network. Downloads rely on that access restriction. Preserve HEAD, byte ranges and the health POST authorization header.
4. For first installation, an independently authorized signing service must pick up `sign-request.msix` and return `signed.msix` atomically. That service and certificate are external requirements. The controller checks every ten seconds, verifies Windows trust and compares package contents against the tested copy. Without an accepted signature there is no download. Review a held build on the main PC.
5. Install via the origin's `/ciao-win/Ciao.appinstaller` once, confirm the publisher and launch Ciao. Direct installation of a loose EXE does not associate the feed. The kiosk needs Windows 10 build 19041 or later, x64, App Installer, the .NET Framework and WebView2 Runtime. It needs no compiler, model or development IDE.

For a **known existing pricing regression**, use a fresh private channel directory, unset `CIAO_INITIAL_BUILD` and pass the previously recorded local build manifest as the fourth argument after the script name. The manifest must match the installed Ciao executable and known regression kernel. A matching report triggers one repair, an incremented version, tests and a signing request. Unknown faults require host review. The healthy bootstrap build does not manufacture a fault on the kiosk.

While running, Ciao checks its associated package feed every 90 seconds. An active basket, dialog, cart view or input within the past 15 seconds defers the in-app update. An incorrect pricing result disables orders. The app requests Windows-managed replacement and restart. It does not start a stopped application or configure Windows login. A successful upload alone proves no field update. Require a new matching receipt and verify the installed version on the target. Reports authenticate the sender through the shared credential and do not constitute hardware attestation.

See [Microsoft's MSIX signing requirements](https://learn.microsoft.com/en-us/windows/msix/package/signing-package-overview) and [non-Store app update APIs](https://learn.microsoft.com/en-us/windows/msix/non-store-developer-updates).

## Optional host signing for a known repair

The normal handoff supports an independent signing service. For the specific repair of a previously identified Ciao regression, the host can instead use a Windows code signing provider that already allows unattended signing. Set both of the following on the build host only.

* `CIAO_SIGNER_THUMBPRINT` selects exactly one authorized certificate in the user's Personal store. The SHA-1 thumbprint identifies the certificate. File and timestamp digests use SHA-256.
* `CIAO_TIMESTAMP_URL` is the approved RFC 3161 HTTPS timestamp endpoint.

The certificate subject must match `CIAO_PUBLISHER`. The guard requires the code signing EKU, private key access, a valid chain and online revocation verification. It rejects self-signed identities. The signing step only receives a fresh fixed build after the local checks. Browser input cannot supply a package, command, timestamp service or key identifier. No automatic signing is available for the initial import. Protect the build directory and use a dedicated publisher identity.

On both paths Windows SignTool must validate the returned package. The verifier checks the unsigned baseline hash, Ciao.exe hash, package identity, payload and content types. Only the signature and its optional Windows code integrity catalog can be new parts. Earlier pilot records without a baseline hash require a new acceptance run. No production signer or positive installed-update test was available for this preview.
