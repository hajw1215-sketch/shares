# One host model, another browser

## Sign in with the installed ShareS web app

Use the same Chrome profile and fixed HTTPS origin as the registered guest. Check that automatic reconnection and incoming work are enabled. Install ShareS from the guest page or use Chrome’s **Install page as app** menu. If Chrome opens a second window, close only the old tab with ×. Disconnecting from the page intentionally disables automatic connection.

In Chrome, open `chrome://apps`, right-click ShareS and select **Launch at startup** where permitted. [Chrome web app instructions](https://support.google.com/chrome/answer/9658361?hl=en). Leave the app window open to receive work. Verify launch at the next normal Windows sign-in. A standalone window reports its display mode to the host. That report cannot attest to the operating system’s startup settings. The service worker caches no tasks, credentials or responses.


[Public sample](https://hajw1215-sketch.github.io/shares/?v=180#connect) · [한국어 안내](TWO-PC.ko.md#메인-pc의-ai-공유)

The public sample replays saved results with three simulated browsers. The live host runs a private management console and a separate, limited guest site. The legacy ad writer remains available with the llama.cpp integration.

## Reconnect a registered device (development build)

Use the normal center and a stable guest origin. During pairing select **Remember device for reconnection**, then approve automatic reconnection on the guest. Receiving future text and artwork is a separate choice. On older registrations choose **Reconnect this device** once and enable auto-connect. These choices never authorize screen capture.

Keep the field page open or reopen the same bookmark with the same browser profile. An open tab retries after network loss. The connection manager can pause a registered device across server restarts. The owner can resume it without a new code. A closed browser cannot be started remotely. **Disconnect** on the guest turns off automatic connection and task reception. **Unregister** invalidates the credential.

The registered guest uses a streaming POST for status changes. Keep response buffering off for the guest listener. Proxies that interrupt or buffer responses may trigger frequent polling. Check request and transfer limits with your provider. Use test data when a third party terminates HTTPS.

## Send a task from the host (development build)

Start the updated center with a local text model and open a fresh guest page. A paired browser with AI enabled can choose **Allow incoming tasks** once per session. In the two-factor authenticated owner dashboard, use **Send AI task** on that device. Pick the sample café poster or send a draft, summary, translation, rewrite or landscape brief. The poster uses model-written copy and a browser illustration template. No prompt is needed at the receiving end.

**Displayed** means the browser reported rendering the result. It does not confirm a person saw or saved it. The tab can save a PNG or text file. **Stop receiving** clears incoming jobs and invalidates the session grant. This feature has no access to the desktop or other applications.

## Try it on one PC

Use the management server with Node.js 22 or newer. The Windows installer includes Node.js. Supply your own model. The host integration expects a loopback server with a compatible Chat Completions endpoint. There are no cloud credentials or model downloads in the installer.

1. Start [llama.cpp](https://github.com/ggml-org/llama.cpp/tree/master/tools/server) on the host. Example for [Qwen2.5 1.5B Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF). Adjust the paths to your local files.

```powershell
.\llama-server.exe -m .\qwen2.5-1.5b-instruct-q4_k_m.gguf --alias Qwen2.5-1.5B-Instruct --host 127.0.0.1 --port 18717 -c 4096 --no-webui
```

2. From a second PowerShell window in the source folder, run the following. If using the installed version, open its version folder under `%LOCALAPPDATA%\ShareS` and use `.\node.exe developer/center.mjs` in place of the two npm commands.

```powershell
$env:SHARES_AI_MODEL = 'Qwen2.5-1.5B-Instruct'
$env:SHARES_AI_PORT = '18717'
npm.cmd ci --ignore-scripts
npm.cmd run center
```

3. Open the local dashboard at `http://127.0.0.1:8740`. Create the first administrator with the private setup code from the console. Under **Host AI**, re-enter the password and choose **Set up two-factor sign-in**. Add the displayed secret to a time-based authenticator (six digits, 30 seconds). Enter its code, save the single-use backup code separately and hide it. Wait for the next code before signing in again.
4. Open the field link shown in the panel in a second browser. By default this is `http://127.0.0.1:8741` on the **same machine**. Select **Create a single-use code**. The administrator enters the code, chooses the device label and selects **Allow AI tasks**. Select **Remember device** only for a trusted browser. The field user checks the requesting account and permissions before accepting.
5. In **Work on the host**, select a task, provider and output language. Send a sample. Check the job list, review the result, and download it before closing the tab. Keep the tab open while the host works.

## Temporary link without a VPN

For a trial only, install the official [Cloudflare connector](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) on the host. Obtain network approval first. Read the [Quick Tunnel limits](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/). This intentionally makes the guest page public through Cloudflare, which handles HTTPS traffic. Use fictional data. Do not share the link publicly or send setup credentials. No port forwarding or software on the guest is needed.

With the model running and the variables from step 2 set, stop the regular center. Leave `SHARES_JOIN_ORIGIN` unset. From the installed folder run the following, substituting the actual connector path. From source, use `npm.cmd run quick` for the last line.

```powershell
$env:SHARES_CLOUDFLARED = 'C:\Tools\cloudflared.exe'
.\node.exe developer/quick.mjs
```

Open the local dashboard and sign in with two factors. Give just the temporary guest URL to the tester. Follow steps 4 and 5. The link expires after 20 minutes and a visit lasts up to 10 minutes. Registration, screen requests and the OpenAI adapter are disabled in this mode. Stop with Ctrl+C, then restart for a fresh URL. A connector failure closes the guest listener. If network controls or security software block it, stop and use the loopback demo.

## Choose providers

Configure only the services you intend to use on the management PC. Restart after changes. Providers are listed by configuration, so verify each service is running.

| Host configuration | Capability |
| --- | --- |
| `SHARES_AI_MODEL` and `SHARES_AI_PORT` (default 8080) | Local Chat Completions, ad writer, Vector and Landscape |
| `SHARES_OLLAMA_MODEL` and `SHARES_OLLAMA_PORT` (default 11434) | [Ollama chat](https://docs.ollama.com/api/chat), Vector and Landscape. Use a locally installed model |
| `SHARES_IMAGE_MODEL` and `SHARES_IMAGE_PORT` (default 7860) | Compatible loopback POST `/v1/images/generations` with one 512×512 PNG in `data[0].b64_json`. No URL downloads |
| `SHARES_OPENAI_MODEL` and `SHARES_OPENAI_KEY` | Optional [OpenAI Chat Completions](https://platform.openai.com/docs/api-reference/chat/create) for text. Supply a host-only secret through private environment configuration. A general OPENAI_API_KEY alone has no effect |

Local ports must be on 127.0.0.1. Do not expose model ports. Check the upstream logs and data policies. OpenAI needs a registered browser, **Allow paid OpenAI** from its owner and explicit consent per submission. Inputs and recent turns then leave the host. Charges may apply. This process accepts up to 20 cloud jobs until restart. Set separate provider spending limits. Cancelling may not stop upstream billing.

- Chat carries up to two recent pairs, limited to 1,200 characters each. Start a new chat to clear them. Documents use pasted text or UTF-8 TXT/MD up to 4,000 characters. The field browser sends text, omitting the filename. Choose English or Korean output. A small model can make mistakes or run out of context.
- For images, Landscape uses the model's palette and sun coordinates in a fixed mountain scene. Vector extracts simple shapes from model output. The browser draws both to a 512×512 canvas. Results vary with model quality. For general prompt-to-image generation configure a compatible image server. Review all outputs.
- One queue runs up to 12 active requests across browsers, two per browser with 1.5 seconds between submissions. The legacy ad writer runs separately. The host lists task type, provider, device, state, position or elapsed time. No estimated percentage. Administrators can cancel their own devices' jobs.
- Enable receiving on a second authorized browser under the same administrator. This makes its label visible to peers. Choose the recipient and confirm **Send result only**. One copy per result. A copy can contain sensitive source details, so check it before sending. Already delivered copies and downloads cannot be recalled.
- Keep both tabs open. Tasks, chat and results are temporary. Each browser keeps up to six finished tasks, 32 total across the process, for up to 15 minutes. Leaving, revocation, heartbeat loss or host restart clears associated jobs. Audit entries record device and action without the input and result. Model and proxy logs are separate.

## Connect from a different network

Self-host the field portal at a dedicated trusted HTTPS origin. This path does not require Tailscale. It is distinct from the older pinned agent and the private dashboard HTTPS mode. Only run the normal loopback management server for this feature.

- Set `SHARES_JOIN_ORIGIN` to the exact HTTPS origin without a trailing slash, such as `https://join.example.org`. Set `SHARES_JOIN_PORT` only if the local guest port must change. Restart the management server. The guest listener binds to loopback and checks the original Host and Origin headers.
- Use an approved TLS reverse proxy on the same host for **only the guest listener**. Preserve the original Host. Apply access controls and rate limits at the proxy. Do not publish port 8740, the model port or the agent. For example, an administrator with a working domain and [Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) can route the guest site as follows.

```caddyfile
join.example.org {
    reverse_proxy 127.0.0.1:8741
}
```

- AI requests use HTTPS. Video uses WebRTC. Without relay credentials, video needs a direct network path. For separated networks, configure a trusted [TURN server](https://github.com/coturn/coturn) that supports time-limited REST credentials. Set `SHARES_TURN_URL` to its URL, such as `turns:relay.example.org:5349?transport=tcp`, and supply `SHARES_TURN_SECRET` through the host's private environment. Use a random shared secret of at least 24 characters. The configured mode requests relay-only ICE and issues short-lived credentials after window approval. Apply relay quotas and restrict permitted destinations. Never paste the secret into the browser, a repository or a support ticket.

## Permissions and limits

- The host console keeps sign-in tokens in memory. The new browser features require two-factor authentication for the administrator and any operator. Once enrolled, that account needs a code at login. The password plus backup code resets enrollment. Enroll again and relink devices. Protect the management account directory, which stores the authenticator seed. Legacy tools can still be used by accounts without enrollment.
- The six-digit code expires in five minutes, can be claimed once and requires field confirmation within 90 seconds. A single-use connection lasts up to ten minutes. A registered browser stores a private key value in local storage, and the server retains its digest. A browser registration persists across restarts. Each session lasts up to eight hours. Reconnection uses the registration and starts a new session. Unregister before clearing browser data or disposing of a device.
- Only the registering administrator can request a view by default. An administrator can allow the operator role to request that device with on-site approval. Viewers cannot request it. Account changes invalidate existing sessions. AI permission can be revoked independently of viewing.
- Approve a window or tab on each request, or locally select one in advance for the registering administrator for up to one hour. The sharing indicator stays visible. No automatic capture after closing the tab, losing the capture track or rebooting. An individual view ends within ten minutes. Click **Stop sharing and pre-authorization** to end the hold. No remote keyboard, microphone, mouse or recording. A recipient can still copy what they see.
- Tested using isolated local services, browser tabs, a synthetic video source, and a local Qwen model. Validate your HTTPS and TURN configuration and actual window picker on two devices before field use. No production service or external relay is provided by GitHub Pages.
