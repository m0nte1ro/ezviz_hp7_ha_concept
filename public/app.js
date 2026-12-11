'use strict';
const $ = id => document.getElementById(id);
const buttons = ['play', 'sound', 'startTalk', 'stopTalk', 'disconnect'];
let player = null;
let busy = false;
let generation = 0;
const config = $('config');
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
  $('connect').disabled = !!player || busy;
  for (const id of buttons) $(id).disabled = !player || busy;
}
function subscribe(p, Player, id) {
  for (const name of ['init', 'play', 'firstFrameDisplay', 'videoInfo', 'audioInfo', 'startTalk', 'stopTalk', 'stop', 'error']) {
    const event = Player.EVENTS?.[name] ?? name;
    const cb = value => {
      if (id !== generation) return;
      log(`SDK event: ${name}`, value);
      if (name === 'startTalk') $('status').textContent = 'SDK reports talk started — verify at the doorbell';
      if (name === 'stopTalk') $('status').textContent = 'SDK reports talk stopped';
    };
    try {
      if (typeof p.on === 'function') p.on(event, cb);
      else if (p.eventEmitter?.on) p.eventEmitter.on(event, cb);
    } catch { log(`Could not subscribe: ${name}`); }
  }
}
config.addEventListener('submit', event => {
  event.preventDefault();
  if (player || busy) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    status('Microphone requires HTTPS or localhost.'); return;
  }
  const Player = window.EZUIKit?.EZUIKitPlayer;
  if (!Player) { status('SDK missing. Run npm install and npm run prepare:sdk.'); return; }
  const token = $('token').value.trim();
  const url = $('url').value.trim();
  if (!token || !/^ezopen:\/\//i.test(url) || /\s/.test(url)) { status('Enter an access token and a valid EZOPEN URL.'); return; }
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
    $('token').value = ''; $('url').value = '';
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
$('clear').addEventListener('click', () => { $('log').textContent = ''; });
window.addEventListener('pagehide', () => {
  const old = player; player = null; ++generation; busy = false;
  if (old) for (const method of ['stopTalk', 'stop', 'destroy']) {
    try { Promise.resolve(old[method]?.()).catch(() => {}); } catch {}
  }
});
log(`Secure context: ${window.isSecureContext ? 'yes' : 'no'}; microphone API: ${navigator.mediaDevices?.getUserMedia ? 'available' : 'unavailable'}`);
refresh();
