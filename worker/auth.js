// The panel has one owner, who signs in with a passkey (fingerprint, face or screen lock).
// The first passkey needs a one-time setup code; more can be added while signed in.
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { HttpError, json, randomToken, sha256, b64url, unb64url } from './util.js';

const SESSION_DAYS = 90;
const now = () => Math.floor(Date.now() / 1000);

export async function session(request, env) {
  const token = /(?:^|;\s*)session=([\w-]+)/.exec(request.headers.get('cookie') || '')?.[1];
  if (!token) return null;
  const hash = await sha256(token);
  const row = await env.DB.prepare('SELECT token_hash FROM sessions WHERE token_hash = ? AND expires_at > ?').bind(hash, now()).first();
  return row ? hash : null;
}

const cookie = (request, value, age) =>
  `session=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Strict${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;

async function startSession(request, env) {
  const token = randomToken(), age = SESSION_DAYS * 86400;
  await env.DB.prepare('INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)').bind(await sha256(token), now() + age).run();
  return json({ ok: true }, 200, { 'set-cookie': cookie(request, token, age) });
}

const saveChallenge = (env, challenge, kind) =>
  env.DB.prepare('INSERT INTO challenges (challenge, kind, expires_at) VALUES (?, ?, ?)').bind(challenge, kind, now() + 300).run();
const useChallenge = kind => env => async challenge =>
  !!(await env.DB.prepare('DELETE FROM challenges WHERE challenge = ? AND kind = ? AND expires_at > ? RETURNING challenge').bind(challenge, kind, now()).first());

const checkSetupCode = async (env, code) =>
  typeof code === 'string' && !!(await env.DB.prepare('SELECT code_hash FROM setup_codes WHERE code_hash = ? AND expires_at > ?').bind(await sha256(code), now()).first());

export async function authRoute(path, request, env, body) {
  const { hostname, origin } = new URL(request.url);
  const { success } = await env.LOGIN_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'local' });
  if (!success) throw new HttpError(429, 'too_many');

  if (path === 'register-options') {
    if (!(await session(request, env)) && !(await checkSetupCode(env, body.code))) throw new HttpError(403, 'bad_code');
    const { results } = await env.DB.prepare('SELECT id FROM credentials').all();
    const options = await generateRegistrationOptions({
      rpName: 'Detailing Panel', rpID: hostname, userName: 'Piotr', userID: new TextEncoder().encode('owner'), attestationType: 'none',
      excludeCredentials: results.map(r => ({ id: r.id })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
    });
    await saveChallenge(env, options.challenge, 'register');
    return json(options);
  }
  if (path === 'register') {
    const signedIn = await session(request, env);
    if (!signedIn && !(await checkSetupCode(env, body.code))) throw new HttpError(403, 'bad_code');
    const { verified, registrationInfo } = await verifyRegistrationResponse({
      response: body.response, expectedChallenge: useChallenge('register')(env), expectedOrigin: origin, expectedRPID: hostname, requireUserVerification: true
    }).catch(e => { console.error('register', e.message); return {}; });
    if (!verified) throw new HttpError(400, 'not_verified');
    // Using up the code and saving the passkey belong together: a code works once
    if (!signedIn && !(await env.DB.prepare('DELETE FROM setup_codes WHERE code_hash = ? RETURNING code_hash').bind(await sha256(body.code)).first())) throw new HttpError(403, 'bad_code');
    const c = registrationInfo.credential;
    await env.DB.prepare('INSERT INTO credentials (id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(c.id, b64url(c.publicKey), c.counter, JSON.stringify(c.transports || []), new Date().toISOString()).run();
    return startSession(request, env);
  }
  if (path === 'login-options') {
    const options = await generateAuthenticationOptions({ rpID: hostname, userVerification: 'required' });
    await saveChallenge(env, options.challenge, 'login');
    return json(options);
  }
  if (path === 'login') {
    const row = await env.DB.prepare('SELECT * FROM credentials WHERE id = ?').bind(String(body.response?.id)).first();
    if (!row) throw new HttpError(403, 'unknown_passkey');
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response: body.response, expectedChallenge: useChallenge('login')(env), expectedOrigin: origin, expectedRPID: hostname, requireUserVerification: true,
      credential: { id: row.id, publicKey: unb64url(row.public_key), counter: row.counter, transports: JSON.parse(row.transports) }
    }).catch(e => { console.error('login', e.message); return {}; });
    if (!verified) throw new HttpError(403, 'not_verified');
    await env.DB.prepare('UPDATE credentials SET counter = ? WHERE id = ?').bind(authenticationInfo.newCounter, row.id).run();
    return startSession(request, env);
  }
  if (path === 'logout') {
    const hash = await session(request, env);
    if (hash) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run();
    return json({ ok: true }, 200, { 'set-cookie': cookie(request, '', 0) });
  }
  throw new HttpError(404, 'not_found');
}
