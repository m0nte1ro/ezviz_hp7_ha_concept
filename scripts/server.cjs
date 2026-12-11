'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const {openSession, ApiError, diagnoseDevice} = require('./ezviz-api.cjs');
const {createSessionCache} = require('./session-cache.cjs');
const root = path.resolve(__dirname, '../public');
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.woff':'font/woff','.woff2':'font/woff2','.mp3':'audio/mpeg','.wav':'audio/wav'};
function send(res, status, data) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
}
async function readJson(req) {
  let size = 0; const chunks = [];
  for await (const chunk of req) {
    size += chunk.length; if (size > 8192) { throw new Error('Request too large'); }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function createServer({fetcher = fetch, publicOrigin = process.env.APP_ORIGIN || '', port = Number(process.env.PORT || 8080), credentials = {appKey:process.env.EZVIZ_APP_KEY || '', appSecret:process.env.EZVIZ_APP_SECRET || ''}, now = Date.now} = {}) {
  const autoSession = createSessionCache({credentials,fetcher,now});
  let inFlight = false, diagnosticInFlight = false;
  return http.createServer(async (req,res) => {
    const actualPort = port || req.socket.localPort;
    const allowedOrigins = new Set([`http://localhost:${actualPort}`, `http://127.0.0.1:${actualPort}`, ...(publicOrigin ? [new URL(publicOrigin).origin] : [])]);
    const allowedHosts = new Set([...allowedOrigins].map(origin => new URL(origin).host));
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cache-Control','no-store');
    if (!allowedHosts.has(req.headers.host)) return send(res,403,{error:'Unrecognized host; configure APP_ORIGIN for your private HTTPS address'});
    try {
      if (req.url === '/health' && req.method === 'GET') {
        try {
          await Promise.all(['index.html', 'vendor/ezuikit.js', 'vendor/ezuikit_static'].map(name => fs.access(path.join(root, name))));
          return send(res,200,{status:'ok'});
        } catch { return send(res,503,{status:'unavailable'}); }
      }
      if (req.url === '/api/diagnostics') {
        if (req.method !== 'POST') return send(res,405,{error:'POST required'});
        if (!allowedOrigins.has(req.headers.origin) || new URL(req.headers.origin).host !== req.headers.host || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return send(res,403,{error:'Same-origin JSON requests only'});
        if (diagnosticInFlight) return send(res,429,{error:'Diagnostics already running'});
        let input;
        try { input = await readJson(req); } catch { return send(res,400,{error:'Invalid JSON'}); }
        if (typeof input?.accessToken !== 'string' || !input.accessToken.trim() || input.accessToken.length > 4096 ||
            typeof input.deviceSerial !== 'string' || !/^[A-Za-z0-9-]{1,50}$/.test(input.deviceSerial) ||
            !Number.isInteger(input.channelNo) || input.channelNo < 0 || input.channelNo > 65535) return send(res,400,{error:'Valid token, serial and channel required'});
        if (diagnosticInFlight) return send(res,429,{error:'Diagnostics already running'});
        diagnosticInFlight = true;
        try { return send(res,200,await diagnoseDevice(input,fetcher)); }
        catch { return send(res,502,{error:'Device diagnostics failed'}); }
        finally { diagnosticInFlight = false; }
      }
      if (req.url === '/api/session/auto') {
        if (req.method !== 'POST') return send(res,405,{error:'POST required'});
        if (!allowedOrigins.has(req.headers.origin) || new URL(req.headers.origin).host !== req.headers.host || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return send(res,403,{error:'Same-origin JSON requests only'});
        try {
          try { await readJson(req); } catch { return send(res,400,{error:'Invalid JSON'}); }
          return send(res,200,await autoSession.get());
        } catch (error) {
          return send(res,502,{error:error instanceof ApiError ? error.message : 'Automatic sign-in failed',code:error instanceof ApiError ? error.code : undefined});
        }
      }
      if (req.url === '/api/session') {
        if (req.method !== 'POST') return send(res,405,{error:'POST required'});
        if (!allowedOrigins.has(req.headers.origin) || new URL(req.headers.origin).host !== req.headers.host || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return send(res,403,{error:'Same-origin JSON requests only'});
        if (inFlight) return send(res,429,{error:'Authentication already in progress'});
        inFlight = true;
        try {
          let input;
          try { input = await readJson(req); } catch { return send(res,400,{error:'Invalid JSON'}); }
          if (typeof input?.appKey !== 'string' || typeof input.appSecret !== 'string' || !input.appKey.trim() || !input.appSecret.trim() || input.appKey.length > 512 || input.appSecret.length > 512) return send(res,400,{error:'AppKey and AppSecret required'});
          return send(res,200,await openSession(input,fetcher));
        } catch (error) {
          return send(res,502,{error:error instanceof ApiError ? error.message : 'EZVIZ request failed',code:error instanceof ApiError ? error.code : undefined});
        } finally { inFlight = false; }
      }
      if (!['GET','HEAD'].includes(req.method)) return send(res,405,{error:'Method not allowed'});
      const pathname = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
      const target = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!target.startsWith(root + path.sep)) return send(res,404,{error:'Not found'});
      let data;
      try { data = await fs.readFile(target); } catch { return send(res,404,{error:'Not found'}); }
      res.writeHead(200,{'Content-Type':types[path.extname(target)] || 'application/octet-stream','Content-Length':data.length});
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch { if (!res.headersSent) send(res,400,{error:'Invalid request'}); else res.end(); }
  });
}
if (require.main === module) {
  const port = Number(process.env.PORT || 8080), host = process.env.HOST || '127.0.0.1';
  if (!['127.0.0.1','localhost','::1'].includes(host) && !process.env.APP_ORIGIN) throw new Error('Non-loopback binding requires APP_ORIGIN and a protected HTTPS reverse proxy.');
  const server = createServer({port});
  server.listen(port,host,() => console.log(`HP7 test ready: ${process.env.APP_ORIGIN || 'http://localhost:' + port}`));
}
module.exports = {createServer};
