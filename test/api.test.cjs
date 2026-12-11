const {test} = require('node:test');
const assert = require('node:assert/strict');
const {openSession, diagnoseDevice} = require('../scripts/ezviz-api.cjs');
const {createServer} = require('../scripts/server.cjs');
const {createSessionCache, expiryMs} = require('../scripts/session-cache.cjs');
const ok = data => ({ok:true,json:async()=>({code:'200',data})});
const auth = ok({accessToken:'test-token',expireTime:1234});
const cam = {deviceSerial:'HP7TEST',channelNo:1,channelName:'Front door',status:1,isEncrypt:1};
test('real API contract: EU form POST for token then camera list', async()=>{
  const requests=[];
  const result=await openSession({appKey:'KEY',appSecret:'SECRET'},async(url,options)=>{
    requests.push([url,options.method,Object.fromEntries(options.body)]);
    return requests.length===1 ? auth : ok([cam]);
  });
  assert.deepEqual(requests,[['https://ieuopen.ezvizlife.com/api/lapp/token/get','POST',{appKey:'KEY',appSecret:'SECRET'}],['https://ieuopen.ezvizlife.com/api/lapp/camera/list','POST',{accessToken:'test-token',pageStart:'0',pageSize:'50'}]]);
  assert.deepEqual(result.cameras,[{serial:'HP7TEST',channel:1,name:'Front door',encrypted:true,online:true}]);
  assert.equal(result.accessToken,'test-token');
});
test('authentication errors sanitized; no discovery on invalid credentials',async()=>{
  let calls=0;
  await assert.rejects(()=>openSession({appKey:'KEY',appSecret:'SECRET'},async()=>{calls++;return {ok:true,json:async()=>({code:'10030',msg:'SECRET'})};}), /Authentication failed \(EZVIZ code 10030\)/);
  assert.equal(calls,1);
});
test('discovery failure retains token for manual camera selection',async()=>{
  let calls=0;
  const result=await openSession({appKey:'KEY',appSecret:'SECRET'},async()=>++calls===1?auth:{ok:true,json:async()=>({code:'20002'})});
  assert.equal(result.accessToken,'test-token');assert.equal(result.cameras.length,0);assert.match(result.discoveryError,/20002/);
});
test('HTTP server serves actual page, validates origins, calls API and does not return secret',async()=>{
  const server=createServer({port:0,fetcher:async(url)=>url.endsWith('token/get')?auth:ok([cam])});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const base=`http://127.0.0.1:${server.address().port}`;
    const headers={origin:base,'content-type':'application/json'};
    const page=await fetch(base,{headers});assert.equal(page.status,200);assert.match(await page.text(),/Sign in and find cameras/);
    const options={method:'POST',headers,body:JSON.stringify({appKey:'KEY',appSecret:'SECRET'})};
    const denied=await fetch(base+'/api/session',{...options,headers:{...headers,origin:'https://evil.invalid'}});assert.equal(denied.status,403);
    const response=await fetch(base+'/api/session',options);assert.equal(response.status,200);const body=await response.text();assert.match(body,/test-token/);assert.doesNotMatch(body,/SECRET/);assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal((await fetch(base+'/package.json',{headers})).status,404);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});

test('auto cache reuses valid token across calls, coalesces renewal, renews before expiry',async()=>{
  let now=1800000000000, tokens=0;
  const cache=createSessionCache({credentials:{appKey:'KEY',appSecret:'SECRET'},now:()=>now,fetcher:async(url)=>{
    if(url.endsWith('token/get'))return ok({accessToken:'token-'+(++tokens),expireTime:now+3600000});
    return ok([cam]);
  }});
  const [a,b]=await Promise.all([cache.get(),cache.get()]);
  assert.equal(a.accessToken,'token-1');assert.equal(b.accessToken,a.accessToken);
  assert.equal((await cache.get()).accessToken,'token-1');assert.equal(tokens,1);
  now+=3540001;assert.equal((await cache.get()).accessToken,'token-2');assert.equal(tokens,2);
  assert.equal(expiryMs(1800000000),1800000000000);
});
test('auto cache does not call cloud without complete credentials; can retry errors',async()=>{
  let calls=0;
  const off=createSessionCache({credentials:{appKey:'KEY',appSecret:''},fetcher:async()=>{calls++;throw Error('unexpected')}});
  assert.deepEqual(await off.get(),{configured:false});assert.equal(calls,0);
  const retry=createSessionCache({credentials:{appKey:'KEY',appSecret:'SECRET'},fetcher:async(url)=>{
    if(++calls===1)throw Error('network');
    return url.endsWith('token/get')?ok({accessToken:'retry',expireTime:Date.now()+3600000}):ok([cam]);
  }});
  await assert.rejects(retry.get(),/Authentication failed/);
  assert.equal((await retry.get()).accessToken,'retry');
});
test('auto session endpoint is same-origin, no-store, caches and never returns secret',async()=>{
  let tokens=0;
  const server=createServer({port:0,credentials:{appKey:'KEY',appSecret:'SECRET'},fetcher:async(url)=>{
    if(url.endsWith('token/get')){tokens++;return ok({accessToken:'auto-token',expireTime:Date.now()+3600000})}
    return ok([cam]);
  }});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const base='http://127.0.0.1:'+server.address().port;
    const url=base+'/api/session/auto';
    const options={method:'POST',headers:{origin:base,'content-type':'application/json'},body:'{}'};
    assert.equal((await fetch(url)).status,405);
    assert.equal((await fetch(url,{...options,headers:{...options.headers,origin:'https://evil.invalid'}})).status,403);
    for(let i=0;i<2;i++){
      const res=await fetch(url,options);assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
      const body=await res.text();assert.match(body,/auto-token/);assert.doesNotMatch(body,/SECRET|KEY/);
    }
    assert.equal(tokens,1);
    assert.equal((await fetch(base+'/.env')).status,404);
  }finally{await new Promise(resolve=>server.close(resolve))}
});

test('diagnostics distinguishes device membership, empty camera list and channel zero without leaking secrets',async()=>{
  const requests=[];
  const result=await diagnoseDevice({accessToken:'PRIVATE-TOKEN',deviceSerial:'PRIVATE-SERIAL',channelNo:1},async(url,options)=>{
    requests.push([url,Object.fromEntries(options.body)]);
    if(url.endsWith('/device/list'))return {status:200,...ok([{deviceSerial:'PRIVATE-SERIAL',deviceName:'PRIVATE-NAME'}])};
    if(url.endsWith('/device/camera/list'))return {status:200,...ok([{deviceSerial:'PRIVATE-SERIAL',channelNo:0,verifyCode:'PRIVATE-CODE'},{deviceSerial:'PRIVATE-SERIAL',channelNo:null}])};
    return {status:200,...ok([])};
  });
  assert.equal(result.probes[0].selectedDeviceRecords,1);
  assert.equal(result.probes[1].records,0);
  assert.deepEqual(result.probes[2].channels,[0]);
  assert.equal(result.probes[2].invalidChannelRecords,1);
  assert.equal(result.probes[2].selectedChannelFound,false);
  assert.equal(requests.find(x=>x[0].endsWith('/device/camera/list'))[1].deviceSerial,'PRIVATE-SERIAL');
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
});
test('diagnostics preserves HTTP and API codes without echoing upstream messages',async()=>{
  const result=await diagnoseDevice({accessToken:'secret',deviceSerial:'TEST',channelNo:1},async()=>({
    status:403,ok:false,json:async()=>({meta:{code:20032,message:'PRIVATE-MESSAGE'}})
  }));
  assert.ok(result.probes.every(p=>p.httpStatus===403 && p.apiCode===20032 && p.result==='api-error'));
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
});
test('diagnostics endpoint rejects wrong origins and uses the caller token for fixed read-only APIs',async()=>{
  const server=createServer({port:0,fetcher:async(url,opts)=>{
    assert.match(url,/^https:\/\/ieuopen\.ezvizlife\.com\/api\/lapp\/(?:device\/list|camera\/list|device\/camera\/list)$/);
    assert.equal(opts.body.get('accessToken'),'test-token');
    return {status:200,...ok([])};
  }});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const base='http://127.0.0.1:'+server.address().port,url=base+'/api/diagnostics';
    const options={method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({accessToken:'test-token',deviceSerial:'TEST',channelNo:1})};
    assert.equal((await fetch(url,{...options,headers:{...options.headers,origin:'https://evil.invalid'}})).status,403);
    const res=await fetch(url,options);assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
    const body=await res.text();assert.doesNotMatch(body,/test-token/);assert.equal(JSON.parse(body).probes.length,3);
  }finally{await new Promise(resolve=>server.close(resolve))}
});
