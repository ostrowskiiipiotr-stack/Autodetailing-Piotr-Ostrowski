import { authRoute, session } from './auth.js';
import { deleteOldPhotos, documentsRoute, eveningNotice, weekNotice } from './documents.js';
import { financeRoute } from './finance.js';
import { jobsRoute } from './jobs.js';
import { isPushEndpoint, notifyOwner, vapidPublicKey } from './push.js';
import { cleanStats, countBooking, countVisit, readStats } from './stats.js';
import { HttpError, json, addDays, berlinDate, getSetting, isDate, putSetting } from './util.js';

const DAYS_AHEAD = 60;
const DEFAULTS = { weekdays: [1, 2, 3, 4, 5, 6, 0], perDay: 1, noticeDays: 1 };
const SERVICES = {
  interior: 'Czyszczenie wnętrza', exterior: 'Pielęgnacja zewnętrzna', full: 'Pełny detailing', ceramic: 'Powłoka ceramiczna',
  onestep: 'Polerowanie One Step', twostage: 'Polerowanie 2 etapy', multistage: 'Polerowanie wieloetapowe'
};
const DAYTIMES = ['', 'morning', 'afternoon'];
const showDate = d => d.split('-').reverse().join('.');

async function freeDays(env) {
  const cfg = { ...DEFAULTS, ...(await getSetting(env, 'calendar', {})) };
  const from = berlinDate(cfg.noticeDays), to = berlinDate(DAYS_AHEAD);
  const [booked, blocked] = await env.DB.batch([
    env.DB.prepare("SELECT date, COUNT(*) AS n FROM bookings WHERE date BETWEEN ? AND ? AND status IN ('new', 'confirmed') GROUP BY date").bind(from, to),
    env.DB.prepare('SELECT date FROM blocked_days WHERE date BETWEEN ? AND ?').bind(from, to)
  ]);
  const count = new Map(booked.results.map(r => [r.date, r.n])), closed = new Set(blocked.results.map(r => r.date));
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (cfg.weekdays.includes(new Date(d + 'T12:00:00Z').getUTCDay()) && !closed.has(d) && (count.get(d) || 0) < cfg.perDay) days.push(d);
  }
  return { days, perDay: cfg.perDay };
}

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);

async function createBooking(request, env, ctx, body) {
  const { success } = await env.BOOKING_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'local' });
  if (!success) throw new HttpError(429, 'too_many');
  // Hidden field that people leave empty
  if (body.website) return json({ ok: true });

  const b = {
    date: body.date, daytime: DAYTIMES.includes(body.daytime) ? body.daytime : '', lang: ['de', 'pl', 'en'].includes(body.lang) ? body.lang : 'de',
    service: body.service, size: int(body.size, 3), cond: int(body.cond, 2), low: int(body.low, 9999), high: int(body.high, 9999),
    car: text(body.car, 80), note: text(body.note, 500), name: text(body.name, 80), phone: text(body.phone, 30), email: text(body.email, 120)
  };
  if (!Object.hasOwn(SERVICES, b.service) || b.size === null || b.cond === null || !isDate(b.date)) throw new HttpError(400, 'invalid');
  if (!b.name || !b.car || b.phone.replace(/\D/g, '').length < 6 || (b.email && !/^\S+@\S+\.\S+$/.test(b.email))) throw new HttpError(400, 'invalid');
  const { days, perDay } = await freeDays(env);
  if (!days.includes(b.date)) throw new HttpError(409, 'day_taken');

  const id = crypto.randomUUID(), at = new Date().toISOString();
  // The count is part of the insert, so two people cannot take the last place at the same time
  const done = await env.DB.prepare(`INSERT INTO bookings (id, created_at, updated_at, date, daytime, lang, service, size, cond, price_low, price_high, car, note, name, phone, email)
    SELECT ?1, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15
    WHERE (SELECT COUNT(*) FROM bookings WHERE date = ?3 AND status IN ('new', 'confirmed')) < ?16`)
    .bind(id, at, b.date, b.daytime, b.lang, b.service, b.size, b.cond, b.low, b.high, b.car, b.note, b.name, b.phone, b.email, perDay).run();
  if (!done.meta.changes) throw new HttpError(409, 'day_taken');
  ctx.waitUntil(countBooking(env));
  ctx.waitUntil(notifyOwner(env, { title: `Nowa rezerwacja: ${showDate(b.date)}`, body: `${b.name}, ${b.car}\n${SERVICES[b.service]}`, url: '/panel/' }));
  return json({ ok: true }, 201);
}

async function adminRoute(path, request, env, body) {
  const method = request.method;
  if (path === 'bookings' && method === 'GET') {
    const { results } = await env.DB.prepare("SELECT b.*, j.id AS job_id FROM bookings b LEFT JOIN jobs j ON j.booking_id = b.id WHERE b.date >= ? OR b.status IN ('new', 'confirmed') ORDER BY b.date, b.created_at").bind(berlinDate(-90)).all();
    return json({ bookings: results, today: berlinDate() });
  }
  const id = /^bookings\/([\w-]{36})$/.exec(path)?.[1];
  if (id && method === 'PATCH') {
    const old = await env.DB.prepare('SELECT status, date FROM bookings WHERE id = ?').bind(id).first();
    if (!old) throw new HttpError(404, 'not_found');
    const status = body.status ?? old.status, date = body.date ?? old.date;
    if (!['new', 'confirmed', 'done', 'cancelled'].includes(status) || !isDate(date)) throw new HttpError(400, 'invalid');
    await env.DB.prepare('UPDATE bookings SET status = ?, date = ?, updated_at = ? WHERE id = ?').bind(status, date, new Date().toISOString(), id).run();
    return json({ ok: true });
  }
  if (id && method === 'DELETE') {
    await env.DB.prepare('DELETE FROM bookings WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }
  if (path === 'calendar' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT date FROM blocked_days WHERE date >= ? ORDER BY date').bind(berlinDate()).all();
    return json({ ...DEFAULTS, ...(await getSetting(env, 'calendar', {})), blocked: results.map(r => r.date) });
  }
  if (path === 'calendar' && method === 'PUT') {
    const weekdays = Array.isArray(body.weekdays) ? [...new Set(body.weekdays)].filter(d => int(d, 6) !== null) : null;
    const perDay = int(body.perDay, 10), noticeDays = int(body.noticeDays, 30);
    if (!weekdays || !perDay || noticeDays === null) throw new HttpError(400, 'invalid');
    await putSetting(env, 'calendar', { weekdays, perDay, noticeDays });
    return json({ ok: true });
  }
  if (path === 'blocked' && (method === 'POST' || method === 'DELETE')) {
    if (!isDate(body.date)) throw new HttpError(400, 'invalid');
    await env.DB.prepare(method === 'POST' ? 'INSERT OR IGNORE INTO blocked_days (date) VALUES (?)' : 'DELETE FROM blocked_days WHERE date = ?').bind(body.date).run();
    return json({ ok: true });
  }
  if (path === 'push' && method === 'GET') return json({ key: await vapidPublicKey(env) });
  if (path === 'push' && method === 'POST') {
    if (!isPushEndpoint(body.endpoint)) throw new HttpError(400, 'invalid');
    await env.DB.prepare('INSERT OR IGNORE INTO push_subscriptions (endpoint, created_at) VALUES (?, ?)').bind(body.endpoint, new Date().toISOString()).run();
    return json({ ok: true });
  }
  if (path === 'push' && method === 'DELETE') {
    await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(String(body.endpoint)).run();
    return json({ ok: true });
  }
  if (path === 'push-test' && method === 'POST') {
    return json({ sent: await notifyOwner(env, { title: 'Powiadomienia działają', body: 'Tak zobaczysz nową rezerwację.', url: '/panel/' }) });
  }
  if (path === 'notice' && method === 'GET') return json(await getSetting(env, 'notice', null));
  if (/^(clients|jobs|invoices|invoice-settings)(\/|$)/.test(path)) return jobsRoute(path, method, env, body);
  if (/^(finance|costs|stock)(\/|$)/.test(path)) return financeRoute(path, method, env, body);
  if (/^(job|job-costs|use|protocol|photos|warranty)(\/|$)/.test(path)) return documentsRoute(path, method, env, body);
  if (path.startsWith('stats/') && method === 'GET') return readStats(env, Number(path.slice(6)));
  throw new HttpError(404, 'not_found');
}

async function api(request, env, ctx) {
  const url = new URL(request.url), path = url.pathname.slice(5);
  let body = {};
  if (request.method !== 'GET') {
    if (request.headers.get('origin') !== url.origin) throw new HttpError(403, 'origin');
    if (Number(request.headers.get('content-length')) > (path === 'admin/photos' ? 1500000 : path.startsWith('admin/protocol/') ? 90000 : 20000)) throw new HttpError(413, 'too_large');
    body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new HttpError(400, 'invalid');
  }
  if (path === 'availability' && request.method === 'GET') return json({ days: (await freeDays(env)).days });
  if (path === 'bookings' && request.method === 'POST') return createBooking(request, env, ctx, body);
  if (path === 'visit' && request.method === 'POST') return countVisit(request, env, body);
  if (path === 'auth/session' && request.method === 'GET') return json({ signedIn: !!(await session(request, env)) });
  if (path.startsWith('auth/') && request.method === 'POST') return authRoute(path.slice(5), request, env, body);
  if (path.startsWith('admin/')) {
    if (!(await session(request, env))) throw new HttpError(401, 'signed_out');
    return adminRoute(path.slice(6), request, env, body);
  }
  throw new HttpError(404, 'not_found');
}

const page = (request, env, path) => env.ASSETS.fetch(new Request(new URL(path, request.url), request));

const MONDAY = '30 6 * * MON'; // The same text as in wrangler.jsonc

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), { pathname } = url;
    // One address for everyone: the owner's passkey works for a single hostname
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url, 301);
    }
    if (pathname.startsWith('/api/')) {
      try {
        return await api(request, env, ctx);
      } catch (e) {
        if (e instanceof HttpError) return json({ error: e.code }, e.status);
        console.error(e.stack || e);
        return json({ error: 'server' }, 500);
      }
    }
    if (pathname === '/') return page(request, env, '/index.html');
    if (pathname === '/panel') return Response.redirect(new URL('/panel/', request.url), 301);
    if (pathname === '/panel/') return page(request, env, '/panel/index.html');
    return env.ASSETS.fetch(request);
  },

  async scheduled(event, env) {
    if (event.cron === MONDAY) {
      const week = await weekNotice(env);
      if (week) await notifyOwner(env, week);
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
      env.DB.prepare('DELETE FROM challenges WHERE expires_at < ?').bind(now),
      env.DB.prepare('DELETE FROM setup_codes WHERE expires_at < ?').bind(now),
      env.DB.prepare('DELETE FROM blocked_days WHERE date < ?').bind(berlinDate(-1)),
      // Requests that did not become a job are not kept
      env.DB.prepare("DELETE FROM bookings WHERE status IN ('new', 'cancelled') AND date < ?").bind(berlinDate(-30))
    ]);
    await cleanStats(env);
    await deleteOldPhotos(env);
    const notice = await eveningNotice(env);
    if (notice) await notifyOwner(env, notice);
  }
};
