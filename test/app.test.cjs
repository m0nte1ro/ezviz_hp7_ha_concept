const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const code = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
function harness({ secure = true, sdk = true, rejectTalk = false } = {}) {
  const nodes = {}, calls = [], events = {}, windowEvents = {};
  const node = id => nodes[id] ??= { value: '', textContent: '', disabled: false, clientWidth: 350,
    handlers: {}, addEventListener(name, fn) { this.handlers[name] = fn; }, replaceChildren() { calls.push('clear video'); } };
  class Player {
    static EVENTS = { startTalk: 'talkStarted' };
    constructor(options) { calls.push(['constructor', options]); }
    on(name, fn) { events[name] = fn; }
    play() { calls.push('play'); }
    openSound() { calls.push('openSound'); }
    startTalk() { calls.push('startTalk'); if (rejectTalk) return Promise.reject({code: 123, message: 'SECRET TOKEN'}); events.talkStarted({code: 0, token: 'SECRET TOKEN'}); return true; }
    stopTalk() { calls.push('stopTalk'); }
    stop() { calls.push('stop'); }
    destroy() { calls.push('destroy'); }
  }
  const window = { isSecureContext: secure, EZUIKit: sdk ? { EZUIKitPlayer: Player } : undefined,
    addEventListener(name, fn) { windowEvents[name] = fn; } };
  vm.runInNewContext(code, { window, document: { getElementById: node, baseURI: 'https://test.invalid/' }, navigator: { mediaDevices: { getUserMedia() {} } }, URL, Date });
  function connect() { node('token').value = 'SECRET TOKEN'; node('url').value = 'ezopen://SECRET@open.ezviz.com/SERIAL/1.live'; node('config').handlers.submit({preventDefault(){}}); }
  return {node, calls, events, connect, windowEvents, click: id => node(id).handlers.click()};
}
const tick = () => new Promise(resolve => setImmediate(resolve));
test('connect uses EU settings, masks inputs, subscribes and enables controls', () => {
  const h = harness(); assert.equal(h.node('startTalk').disabled, true); h.connect();
  const opts = h.calls[0][1]; assert.equal(opts.env.domain, 'https://ieuopen.ezvizlife.com');
  assert.equal(opts.staticPath, 'https://test.invalid/vendor/ezuikit_static/');
  assert.equal(h.node('token').value, ''); assert.equal(h.node('url').value, '');
  assert.equal(h.node('startTalk').disabled, false); assert.ok(h.events.talkStarted);
});
test('reject insecure context and missing SDK without connecting', () => {
  for (const opts of [{secure:false},{sdk:false}]) { const h = harness(opts); h.connect(); assert.equal(h.calls.length, 0); assert.equal(h.node('startTalk').disabled, true); }
});
test('invoke talk immediately and redact SDK callback payload', async () => {
  const h = harness(); h.connect(); h.click('startTalk'); assert.ok(h.calls.includes('startTalk')); await tick();
  assert.match(h.node('status').textContent, /verify at the doorbell/); assert.doesNotMatch(h.node('log').textContent, /SECRET|SERIAL/);
  h.click('stopTalk'); await tick(); assert.ok(h.calls.includes('stopTalk'));
});
test('rejected talk logs numeric code, not secret text, controls recover', async () => {
  const h = harness({rejectTalk:true}); h.connect(); h.click('startTalk'); await tick();
  assert.match(h.node('log').textContent, /code=123/); assert.doesNotMatch(h.node('log').textContent, /SECRET/); assert.equal(h.node('startTalk').disabled, false);
});
test('disconnect stops talk, video, destroys player and ignores stale events', async () => {
  const h = harness(); h.connect(); h.click('disconnect'); await tick();
  assert.deepEqual(h.calls.slice(1), ['stopTalk','stop','destroy','clear video']); assert.equal(h.node('startTalk').disabled, true);
  h.events.talkStarted(); assert.equal(h.node('status').textContent, 'Disconnected'); h.connect(); assert.equal(h.node('startTalk').disabled, false);
});
test('SDK error callback keeps only safe diagnostic fields', () => {
  const h = harness(); h.connect(); h.calls[0][1].handleError({type:'handleRunTimeInfoError',data:{nErrorCode:5,token:'SECRET TOKEN'}});
  assert.match(h.node('log').textContent, /nErrorCode=5/); assert.doesNotMatch(h.node('log').textContent, /SECRET/);
});
