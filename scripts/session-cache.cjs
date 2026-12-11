'use strict';
const {openSession} = require('./ezviz-api.cjs');
const RENEW_MARGIN_MS = 60_000;
function expiryMs(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  // EZVIZ returns an epoch timestamp in milliseconds; also tolerate seconds.
  return number < 1e12 ? number * 1000 : number;
}
function createSessionCache({credentials, fetcher = fetch, now = Date.now} = {}) {
  const configured = Boolean(credentials?.appKey?.trim() && credentials?.appSecret?.trim());
  let cached = null, pending = null;
  async function get() {
    if (!configured) return {configured:false};
    if (cached && expiryMs(cached.expiresAt) > now() + RENEW_MARGIN_MS) return cached;
    if (!pending) {
      pending = (async () => {
        const session = await openSession(credentials, fetcher);
        cached = {...session, configured:true, expiresAt:expiryMs(session.expiresAt)};
        return cached;
      })().finally(() => { pending = null; });
    }
    return pending;
  }
  return {get};
}
module.exports = {createSessionCache, expiryMs};
