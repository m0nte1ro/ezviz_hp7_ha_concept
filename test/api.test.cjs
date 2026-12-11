const {test} = require('node:test');
const assert = require('node:assert/strict');
const {openSession} = require('../scripts/ezviz-api.cjs');
const {createServer} = require('../scripts/server.cjs');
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
  const server=createServer({publicOrigin:'http://localhost:8080',port:8080,fetcher:async(url)=>url.endsWith('token/get')?auth:ok([cam])});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const base=`http://127.0.0.1:${server.address().port}`;
    const headers={host:'localhost:8080',origin:'http://localhost:8080','content-type':'application/json'};
    const page=await fetch(base,{headers});assert.equal(page.status,200);assert.match(await page.text(),/Sign in and find cameras/);
    const options={method:'POST',headers,body:JSON.stringify({appKey:'KEY',appSecret:'SECRET'})};
    const denied=await fetch(base+'/api/session',{...options,headers:{...headers,origin:'https://evil.invalid'}});assert.equal(denied.status,403);
    const response=await fetch(base+'/api/session',options);assert.equal(response.status,200);const body=await response.text();assert.match(body,/test-token/);assert.doesNotMatch(body,/SECRET/);assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal((await fetch(base+'/package.json',{headers})).status,404);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});
