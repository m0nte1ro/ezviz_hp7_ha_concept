'use strict';
const $ = id => document.getElementById(id);
const buttons = ['play', 'sound', 'startTalk', 'stopTalk', 'disconnect'];
let player = null;
let busy = false;
let generation = 0;
const config = $('config');
let cameras = [];
let loginBusy = false;
let sessionToken = '';
let autoMode = false;
let autoExpiresAt = 0;
let diagnosticsBusy = false;
function buildLiveUrl(serial, channel, verify) {
  if (!/^[A-Za-z0-9-]{1,50}$/.test(serial) || !Number.isInteger(channel) || channel < 1 || channel > 256) throw new Error('Invalid serial or channel');
  return `ezopen://${verify ? encodeURIComponent(verify) + '@' : ''}open.ezviz.com/${serial}/${channel}.live`;
}
function chooseCamera() {
  const value = $('camera').value;
  if (value === '') return;
  const camera = cameras[Number(value)];
  if (!camera) return;
  $('serial').value = camera.serial;
  $('channel').value = String(camera.channel);
  $('verify').value = '';
  $('url').value = '';
  $('verify').placeholder = camera.encrypted ? 'Required for this encrypted camera' : 'Optional';
}
$('camera').addEventListener('change', chooseCamera);
function applySession(result, automatic) {
  sessionToken = result.accessToken;
  $('manualLogin').open = false;
  autoMode = automatic;
  autoExpiresAt = automatic ? Number(result.expiresAt) || 0 : 0;
  const previousSerial = $('serial').value;
  const previousChannel = Number($('channel').value);
  cameras = Array.isArray(result.cameras) ? result.cameras : [];
  $('camera').replaceChildren(new Option('Enter device manually', ''));
  for (const [i, camera] of cameras.entries()) $('camera').add(new Option(`${camera.name} — ${camera.serial} / ${camera.channel}${camera.online ? '' : ' (offline/unknown)'}`, String(i)));
  const match = cameras.findIndex(camera => camera.serial === previousSerial && camera.channel === previousChannel);
  if (match >= 0) $('camera').value = String(match);
  else if (!previousSerial && cameras.length === 1) { $('camera').value = '0'; chooseCamera(); }
  else $('camera').value = '';
  $('loginStatus').textContent = (automatic ? 'Signed in automatically. ' : 'Signed in. ') + (cameras.length ? `${cameras.length} camera channel(s) found.` : 'No cameras listed; enter your authorized serial/channel manually.');
  if (result.discoveryError) $('loginStatus').textContent += ' Discovery: ' + result.discoveryError;
  log('Open Platform sign-in succeeded; camera count', cameras.length);
}
async function requestAutoSession() {
  const response = await fetch('/api/session/auto', {method:'POST', headers:{'Content-Type':'application/json'}, cache:'no-store',body:'{}'});
  const result = await response.json();
  if (!response.ok) {
    $('manualLogin').open = true;
    log('Automatic sign-in failed', {code:result.code});
    $('loginStatus').textContent = 'Automatic sign-in failed: ' + (result.error || 'Unknown error');
    return false;
  }
  if (!result.configured) {
    $('manualLogin').open = true;
    $('loginStatus').textContent = 'No server credentials configured. Sign in manually or set .env.';
    return false;
  }
  if (!result.accessToken) { $('manualLogin').open = true; $('loginStatus').textContent = 'Automatic sign-in returned no token.'; return false; }
  applySession(result,true);
  return true;
}
async function autoLogin() {
  if (loginBusy || busy || player) return;
  if (!window.isSecureContext) { $('manualLogin').open = true; $('loginStatus').textContent = 'Use localhost or HTTPS before signing in.'; return; }
  $('manualLogin').open = false;
  loginBusy = true; refresh();
  $('loginStatus').textContent = 'Signing in automatically…';
  try { await requestAutoSession(); }
  catch { $('manualLogin').open = true; $('loginStatus').textContent = 'Cannot reach the local API server. Retry automatic sign-in.'; }
  finally { loginBusy = false; refresh(); }
}
$('autoLogin').addEventListener('click', autoLogin);
window.addEventListener('load', autoLogin);
$('login').addEventListener('submit', async event => {
  event.preventDefault();
  if (loginBusy || player) return;
  if (!window.isSecureContext) { $('loginStatus').textContent = 'Use localhost or HTTPS before entering credentials.'; return; }
  loginBusy = true; refresh();
  $('loginStatus').textContent = 'Contacting EZVIZ EU…';
  sessionToken = ''; autoMode = false; autoExpiresAt = 0; cameras = []; $('camera').replaceChildren(new Option('Enter device manually', '')); $('token').value = ''; $('url').value = ''; $('serial').value = ''; $('channel').value = '1'; $('verify').value = '';
  try {
    const response = await fetch('/api/session', {method:'POST', headers:{'Content-Type':'application/json'}, cache:'no-store',
      body: JSON.stringify({appKey:$('appKey').value.trim(), appSecret:$('appSecret').value.trim()})});
    const result = await response.json();
    if (!response.ok || !result.accessToken) {
      $('manualLogin').open = true;
      $('loginStatus').textContent = 'Sign-in failed: ' + (result.error || 'Unknown error');
      log('Open Platform sign-in failed', {code:result.code});
      return;
    }
    applySession(result,false);
  } catch { $('manualLogin').open = true; $('loginStatus').textContent = 'Cannot reach the local API server.'; log('Open Platform request failed'); }
  finally { $('appKey').value = ''; $('appSecret').value = ''; loginBusy = false; refresh(); }
});

const safeTypes = new Set(['handleRunTimeInfoError', 'handleError', 'NotAllowedError', 'NotFoundError', 'NotReadableError', 'SecurityError', 'AbortError', 'TypeError', 'Error']);
// Never log SDK payloads, URLs, credentials or arbitrary exception messages.
function details(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  const result = [];
  for (const object of [value, value.data, value.error]) {
    if (!object || typeof object !== 'object') continue;
    for (const key of ['code', 'nErrorCode', 'errorCode', 'status']) {
      const v = object[key];
      if (typeof v === 'number' && Number.isFinite(v) || typeof v === 'string' && /^-?\d{1,8}$/.test(v)) result.push(`${key}=${v}`);
    }
    for (const key of ['type', 'name']) if (safeTypes.has(object[key])) result.push(`${key}=${object[key]}`);
  }
  return [...new Set(result)].join(' ') || '[details omitted]';
}
function log(message, value) {
  const suffix = details(value);
  const line = `${new Date().toISOString()} ${message}${suffix ? ' — ' + suffix : ''}\n`;
  $('log').textContent = ($('log').textContent + line).slice(-18000);
}
function status(message) { $('status').textContent = message; log(message); }
function refresh() {
  $('connect').disabled = !!player || busy || loginBusy;
  $('loginButton').disabled = !!player || loginBusy || busy;
  $('autoLogin').disabled = !!player || loginBusy || busy;
  $('deviceDiagnostics').disabled = diagnosticsBusy || loginBusy;
  for (const id of buttons) $(id).disabled = !player || busy;
}
function subscribe(p, Player, id) {
  for (const name of ['init', 'play', 'firstFrameDisplay', 'videoInfo', 'audioInfo', 'startTalk', 'stopTalk', 'stop', 'error']) {
    const event = Player.EVENTS?.[name] ?? name;
    const cb = value => {
      if (id !== generation) return;
      log(`SDK event: ${name}`, value);
      if (name === 'firstFrameDisplay') $('status').textContent = 'Live video connected';
      if (name === 'startTalk') $('status').textContent = 'SDK reports talk started — verify at the doorbell';
      if (name === 'stopTalk') $('status').textContent = 'SDK reports talk stopped';
    };
    try {
      if (typeof p.on === 'function') p.on(event, cb);
      else if (p.eventEmitter?.on) p.eventEmitter.on(event, cb);
    } catch { log(`Could not subscribe: ${name}`); }
  }
}
config.addEventListener('submit', async event => {
  event.preventDefault();
  if (player || busy || loginBusy) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    status('Microphone requires HTTPS or localhost.'); return;
  }
  const Player = window.EZUIKit?.EZUIKitPlayer;
  if (!Player) { status('SDK missing. Restart with npm start and check the terminal.'); return; }
  // An existing SDK player is never interrupted for token rotation.
  // Refresh only before a new connection, while no player is active.
  if (!$('token').value.trim() && autoMode && autoExpiresAt <= Date.now() + 60_000) {
    busy = true; refresh();
    try {
      if (!await requestAutoSession()) { status('Automatic sign-in failed. Retry or sign in manually.'); return; }
    } catch { status('Could not renew access token. Retry automatic sign-in.'); return; }
    finally { busy = false; refresh(); }
  }
  const token = $('token').value.trim() || sessionToken;
  let url = $('url').value.trim();
  try {
    if (!url && $('serial').value.trim()) url = buildLiveUrl($('serial').value.trim(), Number($('channel').value), $('verify').value.trim());
  } catch { status('Invalid device serial or channel.'); return; }
  if (!token || !/^ezopen:\/\//i.test(url) || /\s/.test(url)) { status('Sign in and select a camera, or provide an existing token and live URL.'); return; }
  const id = ++generation;
  try {
    const width = Math.max(240, Math.min(720, $('video-container').clientWidth || 320));
    player = new Player({
      id: 'video-container', accessToken: token, url,
      width, height: Math.round(width * 9 / 16), template: 'mobileLive', language: 'en',
      env: { domain: 'https://ieuopen.ezvizlife.com' },
      staticPath: new URL('vendor/ezuikit_static/', document.baseURI).href,
      loggerOptions: { level: 'ERROR', name: 'ezuikit', showTime: true },
      handleError: err => { if (id === generation) { log('SDK error', err); $('status').textContent = 'SDK error — see diagnostics'; } }
    });
    subscribe(player, Player, id);
    $('token').value = ''; $('url').value = ''; $('verify').value = '';
    status('Player created. Press Play if video does not start automatically.');
  } catch (error) { player = null; log('Player construction failed', error); $('status').textContent = 'Initialization failed'; }
  refresh();
});
async function action(method) {
  if (!player || busy) return;
  if (method === 'startTalk' && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)) { status('Microphone unavailable: use HTTPS or localhost.'); return; }
  busy = true; refresh();
  log(`Request: ${method}`);
  try {
    // Invoke immediately on the click stack to preserve browser user activation.
    if (typeof player[method] !== 'function') throw new TypeError('SDK method unavailable');
    const result = await player[method]();
    log(`${method} returned (not hardware confirmation)`, result);
  } catch (error) { log(`${method} failed`, error); }
  finally { busy = false; refresh(); }
}
async function disconnect() {
  if (!player || busy) return;
  const old = player; busy = true; refresh(); ++generation;
  try {
    for (const method of ['stopTalk', 'stop', 'destroy']) {
      try { if (typeof old[method] === 'function') await old[method](); }
      catch (error) { log(`Cleanup ${method} failed`, error); }
    }
  } finally { player = null; busy = false; $('video-container').replaceChildren(); status('Disconnected'); refresh(); }
}
for (const [id, method] of Object.entries({ play: 'play', sound: 'openSound', startTalk: 'startTalk', stopTalk: 'stopTalk' })) $(id).addEventListener('click', () => action(method));
$('disconnect').addEventListener('click', disconnect);
$('deviceDiagnostics').addEventListener('click', async () => {
  if (diagnosticsBusy || loginBusy) return;
  const token = $('token').value.trim() || sessionToken;
  const deviceSerial = $('serial').value.trim();
  const channelNo = Number($('channel').value);
  if (!token || !deviceSerial || !Number.isInteger(channelNo) || channelNo < 0 || channelNo > 65535) {
    $('deviceReport').textContent = 'Sign in and enter the device serial and channel first.'; return;
  }
  diagnosticsBusy = true; refresh();
  $('deviceReport').textContent = 'Querying official EU device and channel APIs…';
  try {
    const response = await fetch('/api/diagnostics', {method:'POST', headers:{'Content-Type':'application/json'},
      cache:'no-store',body:JSON.stringify({accessToken:token,deviceSerial,channelNo})});
    if (!response.ok) { $('deviceReport').textContent = 'Diagnostics request failed (HTTP ' + response.status + ').'; return; }
    $('deviceReport').textContent = JSON.stringify(await response.json(),null,2);
  } catch { $('deviceReport').textContent = 'Could not complete device diagnostics.'; }
  finally { diagnosticsBusy = false; refresh(); }
});
$('clear').addEventListener('click', () => { $('log').textContent = ''; });
window.addEventListener('pagehide', () => {
  const old = player; player = null; ++generation; busy = false;
  if (old) for (const method of ['stopTalk', 'stop', 'destroy']) {
    try { Promise.resolve(old[method]?.()).catch(() => {}); } catch {}
  }
});
log(`Secure context: ${window.isSecureContext ? 'yes' : 'no'}; microphone API: ${navigator.mediaDevices?.getUserMedia ? 'available' : 'unavailable'}`);
log(typeof window.EZUIKit?.EZUIKitPlayer === 'function' ? 'EZUIKit SDK loaded' : 'EZUIKit SDK failed to load');
refresh();
