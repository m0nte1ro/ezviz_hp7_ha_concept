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
module.exports = {openSession, ApiError};
