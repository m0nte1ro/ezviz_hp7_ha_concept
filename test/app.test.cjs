const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const code = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
function harness({ secure = true, sdk = true, rejectTalk = false, loginResult = null, autoResult = null, diagnosticResult = null } = {}) {
  const nodes = {}, calls = [], events = {}, windowEvents = {};
  const node = id => nodes[id] ??= { value: '', textContent: '', disabled: false, clientWidth: 350,
    handlers: {}, addEventListener(name, fn) { this.handlers[name] = fn; }, replaceChildren() { calls.push('clear video'); }, add(option) { (this.options ??= []).push(option); } };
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
  vm.runInNewContext(code, { window, document: { getElementById: node, baseURI: 'https://test.invalid/' }, navigator: { mediaDevices: { getUserMedia() {} } }, URL, Date, Option: class { constructor(text,value) { this.text=text; this.value=value; } }, fetch: async (url,options) => { calls.push(['fetch',url,JSON.parse(options.body)]); if(url==='/api/diagnostics') return {ok:true,json:async()=>diagnosticResult}; if(url==='/api/session/auto') return {ok:true,json:async()=>typeof autoResult==='function'?autoResult():autoResult||{configured:false}}; return {ok:!!loginResult,json:async()=>loginResult || {error:'Authentication failed',code:10030}}; } });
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

test('sign in discovers HP7, builds EU live URL and invokes real SDK interface', async () => {
  const h = harness({loginResult:{accessToken:'token-from-api',cameras:[{name:'Door',serial:'HP7TEST',channel:1,encrypted:true,online:true}]}});
  h.node('appKey').value='KEY'; h.node('appSecret').value='SECRET';
  await h.node('login').handlers.submit({preventDefault(){}});
  assert.equal(h.node('appSecret').value,'');
  assert.equal(h.node('manualLogin').open,false);
  assert.equal(h.node('serial').value,'HP7TEST');
  h.node('verify').value='ABCDEF';
  h.node('config').handlers.submit({preventDefault(){}});
  const opts=h.calls.find(c=>Array.isArray(c)&&c[0]==='constructor')[1];
  assert.equal(opts.url,'ezopen://ABCDEF@open.ezviz.com/HP7TEST/1.live');
  assert.equal(opts.accessToken,'token-from-api');
  assert.equal(h.node('verify').value,'');
  h.click('startTalk'); await tick(); assert.ok(h.calls.includes('startTalk'));
  assert.doesNotMatch(h.node('log').textContent,/SECRET|ABCDEF|token-from-api/);
});

test('page load automatically signs in, chooses single camera, and sends no credentials',async()=>{
  const h=harness({autoResult:{configured:true,accessToken:'auto-token',expiresAt:Date.now()+3600000,cameras:[{name:'Door',serial:'HP7TEST',channel:1,encrypted:true,online:true}]}});
  await h.windowEvents.load();
  assert.match(h.node('loginStatus').textContent,/Signed in automatically/);
  assert.equal(h.node('manualLogin').open,false);
  assert.equal(h.node('serial').value,'HP7TEST');
  assert.deepEqual(h.calls.find(x=>Array.isArray(x)&&x[0]==='fetch'),['fetch','/api/session/auto',{}]);
  h.node('verify').value='ABCDEF';
  await h.node('config').handlers.submit({preventDefault(){}});
  assert.equal(h.calls.find(x=>Array.isArray(x)&&x[0]==='constructor')[1].accessToken,'auto-token');
  assert.doesNotMatch(h.node('log').textContent,/auto-token|ABCDEF/);
});
test('expired automatic token renewed before connect without losing verification code',async()=>{
  let count=0;
  const h=harness({autoResult:()=>({configured:true,accessToken:'token-'+(++count),expiresAt:Date.now()+(count===1?10:3600000),cameras:[{name:'Door',serial:'HP7TEST',channel:1,online:true}]})});
  await h.windowEvents.load();h.node('verify').value='ABCDEF';
  await h.node('config').handlers.submit({preventDefault(){}});
  const opts=h.calls.find(x=>Array.isArray(x)&&x[0]==='constructor')[1];
  assert.equal(opts.accessToken,'token-2');assert.equal(opts.url,'ezopen://ABCDEF@open.ezviz.com/HP7TEST/1.live');
});
test('unconfigured auto login falls back to manual without blocking controls',async()=>{
  const h=harness();await h.windowEvents.load();
  assert.match(h.node('loginStatus').textContent,/No server credentials/);
  assert.equal(h.node('manualLogin').open,true);
  assert.equal(h.node('loginButton').disabled,false);
});

test('account sign-in is distinct from live video connection',async()=>{
  const h=harness({autoResult:{configured:true,accessToken:'token',expiresAt:Date.now()+3600000,cameras:[]}});
  await h.windowEvents.load();
  assert.match(h.node('loginStatus').textContent,/Signed in automatically/);
  h.connect();assert.match(h.node('status').textContent,/Player created/);
  h.events.firstFrameDisplay();assert.equal(h.node('status').textContent,'Live video connected');
});

test('device diagnostics uses signed-in token and displays only returned report',async()=>{
  const report={requestedChannel:1,probes:[{endpoint:'device/list',records:1,selectedDeviceRecords:1}]};
  const h=harness({autoResult:{configured:true,accessToken:'private-token',expiresAt:Date.now()+3600000,cameras:[]},diagnosticResult:report});
  await h.windowEvents.load();h.node('serial').value='HP7TEST';h.node('channel').value='1';
  await h.click('deviceDiagnostics');
  const request=h.calls.find(x=>Array.isArray(x)&&x[1]==='/api/diagnostics');
  assert.deepEqual(request[2],{accessToken:'private-token',deviceSerial:'HP7TEST',channelNo:1});
  assert.deepEqual(JSON.parse(h.node('deviceReport').textContent),report);
  assert.doesNotMatch(h.node('deviceReport').textContent,/private-token|HP7TEST/);
});
