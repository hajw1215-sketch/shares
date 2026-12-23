# One host model, another browser

[Public sample](https://hajw1215-sketch.github.io/shares/?v=170#connect) · [한국어 안내](TWO-PC.ko.md#메인-pc의-ai-공유)

In a café, a staff member opens a browser on a tablet. They enter a product and an offer. The host PC writes the copy. The tablet lays out a square PNG locally. Screen sharing is optional. The public page replays saved Qwen output and uses a simulated device. It cannot reach your PC.

## Try it on one PC

Use the management server with Node.js 22 or newer. The Windows installer includes Node.js. Supply your own model. The host integration expects a loopback server with a compatible Chat Completions endpoint. There are no cloud credentials or model downloads in the installer.

1. Start [llama.cpp](https://github.com/ggml-org/llama.cpp/tree/master/tools/server) on the host. Example for [Qwen2.5 1.5B Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF). Adjust the paths to your local files.

```powershell
.\llama-server.exe -m .\qwen2.5-1.5b-instruct-q4_k_m.gguf --alias Qwen2.5-1.5B-Instruct --host 127.0.0.1 --port 18717 -c 2048 --no-webui
```

2. From a second PowerShell window in the source folder, run the following. If using the installed version, open its version folder under `%LOCALAPPDATA%\ShareS` and use `.\node.exe developer/center.mjs` in place of the two npm commands.

```powershell
$env:SHARES_AI_MODEL = 'Qwen2.5-1.5B-Instruct'
$env:SHARES_AI_PORT = '18717'
npm.cmd ci --ignore-scripts
npm.cmd run center
```

3. Open the local dashboard at `http://127.0.0.1:8740`. Create the first administrator with the private setup code from the console. Under **Host AI**, re-enter the password and choose **Set up two-factor sign-in**. Add the displayed secret to a time-based authenticator (six digits, 30 seconds). Enter its code, save the single-use backup code separately and hide it. Wait for the next code before signing in again.
4. Open the field link shown in the panel in a second browser. By default this is `http://127.0.0.1:8741` on the **same machine**. Select **Create a single-use code**. The administrator enters the code, chooses the device label and selects **Allow ad writer**. Select **Remember device** only for a trusted browser. The field user checks the requesting account and permissions before accepting.
5. On the field page enter a brief and choose **Generate on host**. Review the wording before saving the 1080×1080 PNG. The model writes text. The browser supplies the typography and background. No image generation model is required.

Omitting `SHARES_AI_MODEL` disables generation. The server accepts two short fields and a language, fixes the upstream destination to the configured port on 127.0.0.1, disallows redirects and limits concurrency to one generation. Allow ten seconds between requests per browser. The host receives the brief. Keep private data out of prompts and check any logging in the model server and proxy.

## Connect from a different network

Self-host the field portal at a dedicated trusted HTTPS origin. This path does not require Tailscale. It is distinct from the older pinned agent and the private dashboard HTTPS mode. Only run the normal loopback management server for this feature.

- Set `SHARES_JOIN_ORIGIN` to the exact HTTPS origin without a trailing slash, such as `https://join.example.org`. Set `SHARES_JOIN_PORT` only if the local guest port must change. Restart the management server. The guest listener binds to loopback and checks the original Host and Origin headers.
- Use an approved TLS reverse proxy on the same host for **only the guest listener**. Preserve the original Host. Apply access controls and rate limits at the proxy. Do not publish port 8740, the model port or the agent. For example, an administrator with a working domain and [Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) can route the guest site as follows.

```caddyfile
join.example.org {
    reverse_proxy 127.0.0.1:8741
}
```

- Ad requests use HTTPS. Video uses WebRTC. Without relay credentials, video needs a direct network path. For separated networks, configure a trusted [TURN server](https://github.com/coturn/coturn) that supports time-limited REST credentials. Set `SHARES_TURN_URL` to its URL, such as `turns:relay.example.org:5349?transport=tcp`, and supply `SHARES_TURN_SECRET` through the host's private environment. Use a random shared secret of at least 24 characters. The configured mode requests relay-only ICE and issues short-lived credentials after window approval. Apply relay quotas and restrict permitted destinations. Never paste the secret into the browser, a repository or a support ticket.

## Permissions and limits

- The host console keeps sign-in tokens in memory. The new browser features require two-factor authentication for the administrator and any operator. Once enrolled, that account needs a code at login. The password plus backup code resets enrollment. Enroll again and relink devices. Protect the management account directory, which stores the authenticator seed. Legacy tools can still be used by accounts without enrollment.
- The six-digit code expires in five minutes, can be claimed once and requires field confirmation within 90 seconds. A single-use connection lasts up to ten minutes. A registered browser stores a private key value in local storage, and the server retains its digest. A browser registration persists across restarts. Choose **Reconnect this device** for a new session of up to eight hours. Unregister before clearing browser data or disposing of a device.
- Only the registering administrator can request a view by default. An administrator can allow the operator role to request that device with on-site approval. Viewers cannot request it. Account changes invalidate existing sessions. AI permission can be revoked independently of viewing.
- Approve a window or tab on each request, or locally select one in advance for the registering administrator for up to one hour. The sharing indicator stays visible. No automatic capture after closing the tab, losing the capture track or rebooting. An individual view ends within ten minutes. Click **Stop sharing and pre-authorization** to end the hold. No remote keyboard, microphone, mouse or recording. A recipient can still copy what they see.
- Tested using isolated local services, browser tabs, a synthetic video source, and a local Qwen model. Validate your HTTPS and TURN configuration and actual window picker on two devices before field use. No production service or external relay is provided by GitHub Pages.
