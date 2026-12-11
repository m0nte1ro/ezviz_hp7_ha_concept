# EZVIZ HP7 / Home Assistant talkback proof of concept

**Experimental SDK application — not a release.** This is a working integration of the official EZUIKit browser SDK plus the EZVIZ Open Platform authentication and camera-list APIs. It is not a CPD7 implementation, nor an installed Home Assistant integration yet. Hardware compatibility remains to be tested.

## Start with Docker (recommended)

Requirements: Docker Engine or Docker Desktop with Docker Compose v2 and an internet connection. No host Node.js, npm, Python, or SDK setup.

```sh
git clone -b dev https://github.com/m0nte1ro/ezviz_hp7_ha_concept.git
cd ezviz_hp7_ha_concept
cp .env.example .env
# Edit .env: set EZVIZ_APP_KEY and EZVIZ_APP_SECRET
docker compose up --build -d
```

Open **http://localhost:8080**. If your Compose alias is `dc`, use `dc up --build -d`. The image builds the real pinned SDK and decoder assets, runs Node as an unprivileged user, and includes a healthcheck. No installation/download of npm dependencies occurs at container startup. The published port binds to the host loopback only; credentials are not required at build time or saved to volumes. The optional ignored local .env supplies credentials at runtime. The SDK still needs internet access to EZVIZ at runtime.

```sh
docker compose ps
docker compose logs -f hp7
docker compose down
```

For an existing checkout, `git switch dev && git pull --ff-only` before rebuilding. To use a private HTTPS hostname through an existing Cloudflare Tunnel running on the Docker host, set `APP_ORIGIN=https://your-private-host.example` in a local `.env` file (or shell environment), then run the same Compose command. Point the tunnel to `http://127.0.0.1:8080`, preserve the external Host header and protect the hostname with Cloudflare Access or equivalent authentication. If cloudflared is a separate container, connect it to the app's Docker network and use `http://hp7:8080` instead. Do not expose the port publicly.

## Start without Docker

Install Node.js 20+ (with npm), then:

```sh
git clone -b dev https://github.com/m0nte1ro/ezviz_hp7_ha_concept.git
cd ezviz_hp7_ha_concept
npm start
```

Open **http://localhost:8080**. The first run downloads the pinned real `ezuikit-js@9.0.26` package from npm, copies the actual SDK bundle and decoder assets, and starts the Node server. No Python, separate asset setup, manually minted token, or copied EZOPEN URL required. `npm run dev` is an alias. An internet connection is necessary. A failed SDK install stops startup rather than serving a mock.

## Use

1. Obtain your AppKey and AppSecret in the [EU EZVIZ Open Platform console](https://ieuopen.ezviz.com/console/home.html). Authorize the HP7 under your developer account. This is not the consumer app email/password; Open Platform terms, quotas and device authorization apply. Do not remove/rebind your device just for this test.
2. Configure `EZVIZ_APP_KEY` and `EZVIZ_APP_SECRET` in `.env` for Compose. On page load, the app automatically signs in and lists cameras. Successful sign-in collapses the manual login fields and displays the account status above them. The manual fallback is expandable and opens automatically on failure. Account sign-in is separate from the live video connection. If not configured or automatic sign-in fails, enter both values in the browser and select **Sign in and find cameras**. The server calls the real EU `/api/lapp/token/get` and `/api/lapp/camera/list` endpoints. Select the HP7 channel (one camera auto-selects). If discovery is empty, enter its authorized serial and channel manually.
3. Enter the device verification/encryption code if required. Leave encryption enabled. **Connect** initializes the real SDK with the generated EU EZOPEN live URL, then press Play if needed and Enable sound.
4. Press **Start talk**, grant microphone access, and have someone at the HP7 confirm they hear you. Press Stop talk, then Disconnect. Try with no incoming ring first; repeat after ringing and dismissing the app call. SDK events do not prove physical audio output.
5. The advanced section supports an existing Open Platform access token and an explicit EZOPEN URL if discovery/URL generation needs troubleshooting. Use Disconnect before reconnecting.

### Persistent automatic sign-in

For an existing checkout, pull the new dev branch, copy `.env.example` to `.env` only if you do not already have one, and edit these values:

```dotenv
EZVIZ_APP_KEY=your_app_key
EZVIZ_APP_SECRET=your_app_secret
```

Run `docker compose up --build -d` to apply changes. Restrict .env to your user (on Linux: `chmod 600 .env`). Never commit the file or share `docker inspect` / `docker compose config` output. The file is ignored by Git and excluded from the Docker build. Docker administrators can inspect runtime environment variables; this is a private single-user test service, not a multi-user authentication system.

For native Node, export those environment variables before `npm start` (or use `node --env-file=.env scripts/start.cjs` after dependencies have been installed). Compose reads .env automatically. No dependency or secret is bundled into the image.

The backend caches the session/token in memory, coalesces concurrent renewal requests and obtains a fresh token when a page loads or a new connection is made within 60 seconds of expiry. Reloading the browser or restarting the container no longer requires entering the AppKey/AppSecret. A currently active SDK player is not interrupted; disconnect/reconnect if its token expires mid-session. The manual fallback is still page-session only. Device verification codes are still entered manually.

The AppSecret is never returned to the browser. The SDK necessarily receives the access token and live URL. Tokens are not stored in localStorage/cookies. The diagnostic log omits arbitrary SDK messages and credentials; the vendor SDK itself can transmit/log data. Do not share raw browser/network logs. Anyone who can reach the trusted app origin can request the configured token, so keep the service on loopback or behind authenticated HTTPS access; do not make it public.

## iPhone / remote

First test on desktop localhost. For iPhone Safari use a **trusted HTTPS** origin: plain LAN HTTP cannot access the microphone. Keep the service private. Example for an existing Cloudflare Tunnel with cloudflared running on the same host, pointing to `http://127.0.0.1:8080`:

```sh
APP_ORIGIN=https://your-private-host.example npm start
```

Set the actual external hostname, preserve the original Host header (do not override it to localhost), and protect the hostname with Cloudflare Access or equivalent authentication before exposing it. PowerShell: `$env:APP_ORIGIN='https://your-private-host.example'; npm start`. For non-Docker execution the server binds to loopback by default; optional `HOST`/`PORT` environment variables configure binding/port. Non-loopback binding requires APP_ORIGIN and a protected proxy. The server serves only public/ and rejects unexpected Host/Origin for API calls. Do not expose directly on a public interface. TURN is not required for this particular cloud SDK experiment.

## Troubleshoot zero cameras / failed streaming

Sign in, enter your device serial and channel (even if the camera dropdown is empty), and click **Device Diagnostics** before attempting playback. It compares the official read-only EU endpoints `/api/lapp/device/list`, `/api/lapp/camera/list`, and `/api/lapp/device/camera/list` using the signed-in access token. The report shows HTTP and API codes, record counts, selected-device matches, channel numbers (including 0), unexpected response shapes and pagination completeness (up to five 50-record pages for account lists). It does not expose tokens, verification codes, serials, raw upstream messages or device names. Copy the report, not browser developer-console logs.

An equipment listed in the web console can still be missing from the camera API. The report distinguishes empty lists, device membership, missing channels, API errors and parsing issues; it does not change authorization or infer a working stream. If VTM WebSockets fail on TCP 20006, test connectivity to the actual regional VTM hosts from the browser's machine or another network. Do not disable browser security or expose the service publicly. SDK issue [#293](https://github.com/Ezviz-OpenBiz/EZUIKit-JavaScript-npm/issues/293) documents a similar overseas appKey/get 404 which may be nonfatal.

## Development

`npm test` runs Node unit/HTTP tests with mocked SDK and API responses. `npm run prepare:sdk` copies SDK assets after installing dependencies (normally automatic). CI also installs the pinned real SDK from a clean checkout, verifies the served bundle byte-for-byte, and checks that EZUIKit loads in a headless browser. A separate CI job also builds the Docker image, waits for a healthy container, checks the real SDK assets and exercises the page in headless Chrome. The SDK itself is not mocked in the application. No physical HP7 or live authorized account is available in development; actual two-way audio, HP7 API compatibility, and Safari/HA Companion support remain unverified. No recordings, door/gate control, or call control yet.

Feature branches originate from `dev`. Each PR targets `dev` with what/how/why, tests and documentation. Merge to `main` only for a separately validated release.

## References

- [Official SDK](https://github.com/Ezviz-OpenBiz/EZUIKit-JavaScript-npm) and [mobile demo](https://github.com/Ezviz-OpenBiz/EZUIKit-JavaScript-npm/blob/master/demos/base-demo/mobileLive.html)
- [Pinned npm version](https://www.npmjs.com/package/ezuikit-js/v/9.0.26)
- [Token API](https://open.ys7.com/help/81), [camera list API](https://open.ys7.com/help/en/476), [EU EZOPEN URL format](https://ieuopen.ezviz.com/console/setnormallive.html)
- [HP7 upstream talkback request](https://github.com/Bobsilvio/ezviz_hp7/issues/93)
