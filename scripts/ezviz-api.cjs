'use strict';
const API = 'https://ieuopen.ezvizlife.com/api/lapp/';
class ApiError extends Error {
  constructor(stage, code) {
    super(`${stage} failed${code ? ' (EZVIZ code ' + code + ')' : ''}`);
    this.stage = stage; this.code = code;
  }
}
async function ezvizPost(path, fields, fetcher = fetch) {
  const stage = path === 'token/get' ? 'Authentication' : 'Camera discovery';
  let response, body;
  try {
    response = await fetcher(API + path, {method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body:new URLSearchParams(fields), redirect:'error', signal:AbortSignal.timeout(15000)});
    body = await response.json();
  } catch { throw new ApiError(stage); }
  const code = /^\d{1,8}$/.test(String(body?.code)) ? String(body.code) : undefined;
  if (!response.ok || code !== '200') throw new ApiError(stage, code);
  return body;
}
async function openSession({appKey, appSecret}, fetcher = fetch) {
  const auth = await ezvizPost('token/get', {appKey, appSecret}, fetcher);
  const accessToken = auth.data?.accessToken;
  if (typeof accessToken !== 'string' || !accessToken) throw new ApiError('Authentication');
  const cameras = [];
  let discoveryError;
  try {
    for (let pageStart = 0; pageStart < 20; pageStart++) {
      const result = await ezvizPost('camera/list', {accessToken, pageStart:String(pageStart), pageSize:'50'}, fetcher);
      if (!Array.isArray(result.data)) throw new ApiError('Camera discovery');
      for (const item of result.data) {
        const serial = String(item.deviceSerial || '');
        const channel = Number(item.channelNo);
        if (!/^[A-Za-z0-9-]{1,50}$/.test(serial) || !Number.isInteger(channel) || channel < 1 || channel > 256) continue;
        cameras.push({serial, channel, name:String(item.channelName || serial).slice(0,200), encrypted:Number(item.isEncrypt) === 1, online:Number(item.status) === 1});
      }
      if (result.data.length < 50 || (Number.isFinite(Number(result.page?.total)) && (pageStart + 1) * 50 >= Number(result.page.total))) break;
    }
  } catch (error) { discoveryError = error instanceof ApiError ? error.message : 'Camera discovery failed'; }
  return {accessToken, expiresAt:auth.data?.expireTime, cameras, discoveryError};
}
// Read-only probes. Return a fixed schema, never upstream response text, URLs,
// credentials, device names, serial numbers or arbitrary fields.
async function diagnoseDevice({accessToken, deviceSerial, channelNo}, fetcher = fetch) {
  async function probe(endpoint, fields, paginated) {
    const report = {endpoint, httpStatus:null, apiCode:null, records:0, selectedDeviceRecords:0,
      channels:[], invalidChannelRecords:0, selectedChannelFound:false, pages:0, complete:false};
    const channels = new Set();
    for (let page = 0; page < (paginated ? 5 : 1); page++) {
      let response, body;
      try {
        response = await fetcher(API + endpoint, {method:'POST',
          headers:{'Content-Type':'application/x-www-form-urlencoded'},
          body:new URLSearchParams({accessToken, ...fields, ...(paginated ? {pageStart:String(page),pageSize:'50'} : {})}),
          redirect:'error', signal:AbortSignal.timeout(15000)});
        report.httpStatus = Number.isInteger(response.status) ? response.status : null;
        body = await response.json();
      } catch {
        report.result = response ? 'invalid-response' : 'network-error';
        break;
      }
      const code = String(body?.code ?? body?.meta?.code ?? '');
      report.apiCode = /^\d{1,8}$/.test(code) ? Number(code) : null;
      if (!response.ok || report.apiCode !== 200) { report.result = 'api-error'; break; }
      if (!Array.isArray(body.data)) {
        report.result = 'unexpected-data-shape';
        report.dataShape = body.data === null ? 'null' : typeof body.data;
        break;
      }
      report.pages++;
      report.records += body.data.length;
      for (const item of body.data) {
        if (!item || typeof item !== 'object') continue;
        const selected = String(item.deviceSerial ?? '') === deviceSerial;
        if (!selected && endpoint !== 'device/camera/list') continue;
        // A per-device response can omit its serial; do not attribute an explicit
        // different device to the selected one.
        if (!selected && item.deviceSerial != null) continue;
        report.selectedDeviceRecords++;
        if (endpoint === 'device/list') continue;
        const n = Number(item.channelNo);
        if (item.channelNo == null || item.channelNo === '' || !Number.isInteger(n) || n < 0 || n > 65535) {
          report.invalidChannelRecords++; continue;
        }
        channels.add(n);
      }
      const total = body.page?.total;
      if (!paginated || body.data.length < 50 || (total != null && Number.isFinite(Number(total)) && (page+1)*50 >= Number(total))) {
        report.complete = true; break;
      }
    }
    report.channels = [...channels].sort((a,b)=>a-b);
    report.selectedChannelFound = channels.has(channelNo);
    report.result ??= report.complete ? 'ok' : 'partial';
    return report;
  }
  return {requestedChannel:channelNo, probes:await Promise.all([
    probe('device/list',{},true),
    probe('camera/list',{},true),
    probe('device/camera/list',{deviceSerial},false)
  ])};
}
module.exports = {openSession, ApiError, diagnoseDevice};
