# EZVIZ HP7 / Home Assistant talkback proof of concept

**Experimental, not a release.** Minimal browser harness to find out whether the official EZUIKit SDK can send microphone audio to a real HP7 (CS-HP7-R105-1W2TFC), without the consumer EZVIZ app's incoming-call flow. No Home Assistant integration yet. It uses the official cloud SDK, not local CPD7 or WebRTC through HA. No door/gate controls or recording.

## Run

Requirements: Node.js 20+ / npm, Python 3, and an authorized EU EZVIZ Open Platform account. From this directory:

```sh
npm install
npm run prepare:sdk
npm start
```

Open `http://localhost:8080` on the same PC. Localhost is a secure context for the browser microphone. For iPhone, serve **only** `public/` over a trusted HTTPS origin using an existing private reverse proxy or Cloudflare Tunnel protected by access control; point the tunnel to `http://127.0.0.1:8080` when cloudflared runs on the same machine. For another host/container, bind to the appropriate private address and restrict the firewall. Plain HTTP on a LAN IP will not allow microphone access. Do not expose the test publicly. Do not open the HTML using file://.

## Credentials and device setup

1. Sign in to the [EU Open Platform](https://ieuopen.ezvizlife.com/) and create/authorize an application for your own camera. Obtain an Open Platform access token and the device's EZOPEN live URL from the console. The consumer-app session is not an Open Platform token. Account/device linking and API permissions may depend on the plan; do not remove or rebind the doorbell from your consumer account just to try this test.
2. Obtain the actual device/channel from the console. A typical EU live URL is `ezopen://open.ezviz.com/SERIAL/1.live`; if encrypted, the console documents `ezopen://VERIFICATION_CODE@open.ezviz.com/SERIAL/1.live`. Keep encryption on. Paste the actual URL and token into the masked inputs, then click Connect. Do not commit credentials, app secrets, or real device URLs. This tool deliberately does not collect AppSecret or mint tokens.
3. Click Play if needed, then Enable sound. Check live video and audio.
4. Without ringing the bell, press Start talk, allow microphone permission, and have someone at the door verify that they hear your voice. Press Stop talk. Repeat after a real ring, and again after dismissing the consumer app's incoming call. Confirm a second conversation works after Disconnect/reconnect. Test desktop first and then iPhone Safari over HTTPS; the Companion App is a later test.
5. Report model/firmware, browser, whether video/listening/talking actually worked, and the diagnostic event codes. The displayed diagnostics deliberately omit free-text SDK errors and payloads; do not post raw developer console output, network traces, tokens, serials or verification codes. The vendor SDK itself may log/transmit data to its own servers.

## Implementation

Static HTML/JS; pinned published `ezuikit-js@9.0.26` installed locally, no framework or backend. `prepare:sdk` copies the UMD bundle and its decoder resources into the served directory. Uses `EZUIKit.EZUIKitPlayer`, EU `env.domain`, `play`, `openSound`, `startTalk`, `stopTalk`, `destroy`, and documented SDK event subscriptions. SDK return values and events are not proof that audio reached the speaker. No storage of user credentials in app code; they remain in SDK/browser memory while in use. The form clears after initialization. Close the page after testing. No app analytics, no credentials in request URLs to our static server. EZVIZ's own SDK/network behavior is outside our control. If talks hang, close/reload the page and check the doorbell has released the session.

Known unknowns: HP7-specific SDK authorization and compatibility, EU plan/cost requirements, iOS microphone/runtime compatibility, concurrent HA live stream and SDK talkback, and whether dismissing a ring blocks a new talk session. No real device or SDK runtime has been verified here. The page uses the SDK's own cloud transport, so TURN is not part of this test.

## Development workflow

`main` is releases only. Branch each feature from `dev`, commit code and documentation together, open a PR targeting `dev` describing what/how/why and test evidence, review and merge. Release later via a separate `dev` → `main` PR. No release before hardware validation.

## References

- [Official EZUIKit JS SDK](https://github.com/Ezviz-OpenBiz/EZUIKit-JavaScript-npm)
- [Official mobile demo](https://github.com/Ezviz-OpenBiz/EZUIKit-JavaScript-npm/blob/master/demos/base-demo/mobileLive.html)
- [npm package](https://www.npmjs.com/package/ezuikit-js/v/9.0.26)
- [EU live URL console](https://ieuopen.ezviz.com/console/setnormallive.html)
- [HA HP7 upstream talkback request](https://github.com/Bobsilvio/ezviz_hp7/issues/93)

## Tests

`npm test` runs offline mocked DOM/SDK tests using Node's built-in test runner (no dependencies required). It checks the harness, not the proprietary SDK or real doorbell.
