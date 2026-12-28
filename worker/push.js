// Web Push without a payload: the push service only learns that something happened.
// The service worker then fetches the text from /api/admin/notice with the owner's session.
import { b64url, getSetting, putSetting } from './util.js';

async function vapidKeys(env) {
  let keys = await getSetting(env, 'vapid');
  if (!keys) {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const fresh = { publicKey: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)), privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey) };
    await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('vapid', ?)").bind(JSON.stringify(fresh)).run();
    keys = await getSetting(env, 'vapid');
  }
  return keys;
}

export const vapidPublicKey = async env => (await vapidKeys(env)).publicKey;

async function vapidHeader(keys, endpoint) {
  const enc = o => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = enc({ typ: 'JWT', alg: 'ES256' }) + '.' +
    enc({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://piotr-ostrowski-autodetailing.de' });
  const key = await crypto.subtle.importKey('jwk', keys.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${b64url(sig)}, k=${keys.publicKey}`;
}

export async function notifyOwner(env, notice) {
  await putSetting(env, 'notice', { ...notice, at: Date.now() });
  return sendPush(env);
}

// The service worker fetches the text when a push arrives, so this shows that it did.
export async function readNotice(env) {
  const notice = await getSetting(env, 'notice', null);
  if (notice && !notice.seen) await env.DB.prepare("UPDATE settings SET value = json_set(value, '$.seen', 1) WHERE key = 'notice' AND json_extract(value, '$.at') = ?").bind(notice.at).run();
  return notice;
}

// A sleeping phone can lose a push that the push service has accepted. Sends an unread notice again.
const RETRY_MINUTES = [10, 60, 240];
export async function retryNotice(env) {
  const notice = await getSetting(env, 'notice', null), tries = notice?.tries || 0;
  if (!notice || notice.seen || !(Date.now() - notice.at >= RETRY_MINUTES[tries] * 60000)) return;
  const { meta } = await env.DB.prepare("UPDATE settings SET value = json_set(value, '$.tries', ?) WHERE key = 'notice' AND json_extract(value, '$.at') = ?").bind(tries + 1, notice.at).run();
  if (meta.changes) console.log('push sent again', tries + 1, await sendPush(env));
}

async function sendPush(env) {
  const { results } = await env.DB.prepare('SELECT endpoint FROM push_subscriptions').all();
  if (!results.length) return 0;
  const keys = await vapidKeys(env);
  const sent = await Promise.all(results.map(async ({ endpoint }) => {
    try {
      const res = await fetch(endpoint, { method: 'POST', headers: { authorization: await vapidHeader(keys, endpoint), ttl: '86400', urgency: 'high', topic: 'notice' } });
      if (res.status === 404 || res.status === 410) await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
      else if (!res.ok) console.error('push failed', res.status, await res.text());
      return res.ok ? 1 : 0;
    } catch (e) { console.error('push failed', e.message); return 0; }
  }));
  return sent.reduce((a, b) => a + b, 0);
}

// Only the push services of the big browsers, so the endpoint cannot point the server elsewhere
export const isPushEndpoint = s => {
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(u.hostname);
  } catch { return false; }
};
