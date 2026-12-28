import { authRoute, session } from './auth.js';
import { availability, calendarRoute, googleBroken, stillFree } from './calendar.js';
import { deleteOldPhotos, documentsRoute, eveningNotice, weekNotice } from './documents.js';
import { financeRoute } from './finance.js';
import { jobsRoute } from './jobs.js';
import { mailRoute, receiveMail } from './mail.js';
import { purchasesRoute } from './purchases.js';
import { isPushEndpoint, notifyOwner, readNotice, retryNotice, vapidPublicKey } from './push.js';
import { addReplies, repliesRoute, replyTo } from './replies.js';
import { suppliesRoute } from './supplies.js';
import { cleanStats, countBooking, countVisit, readStats } from './stats.js';
import { HttpError, json, berlinDate, getSetting, isDate } from './util.js';

const SERVICES = {
  interior: 'Czyszczenie wnętrza', exterior: 'Pielęgnacja zewnętrzna', full: 'Pełny detailing', ceramic: 'Powłoka ceramiczna', ceramicplus: 'Ceramika + One Step',
  onestep: 'Polerowanie One Step', twostage: 'Polerowanie 2 etapy', multistage: 'Polerowanie wieloetapowe', complete: 'Komplet: polerowanie, ceramika, wnętrze'
};
const EXTRAS = { engine: 'komora silnika', hair: 'sierść zwierząt', dirt: 'mocno zabrudzone wnętrze' };
const DAYTIMES = ['', 'morning', 'afternoon'];
const showDate = d => d.split('-').reverse().join('.');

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
  // The owner reads the chosen extras as the first line of the note
  const extras = Object.keys(EXTRAS).filter(e => Array.isArray(body.extras) && body.extras.includes(e)).map(e => EXTRAS[e]);
  if (extras.length) b.note = `Dodatki: ${extras.join(', ')}\n${b.note}`.trim();
  if (!Object.hasOwn(SERVICES, b.service) || b.size === null || b.cond === null || !isDate(b.date)) throw new HttpError(400, 'invalid');
  if (!b.name || !b.car || b.phone.replace(/\D/g, '').length < 6 || (b.email && !/^\S+@\S+\.\S+$/.test(b.email))) throw new HttpError(400, 'invalid');
  const free = await availability(env, true), { days, dates } = free.services[b.service];
  if (!dates.includes(b.date)) throw new HttpError(409, 'day_taken');
  if (free.afternoon.includes(b.date)) b.daytime = 'afternoon';

  const id = crypto.randomUUID(), at = new Date().toISOString();
  const done = await env.DB.prepare(`INSERT INTO bookings (id, created_at, updated_at, date, daytime, lang, service, size, cond, price_low, price_high, car, note, name, phone, email, days, share)
    SELECT ?1, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17
    WHERE ${stillFree('?3', '?16', '?17', '?18')}`)
    .bind(id, at, b.date, b.daytime, b.lang, b.service, b.size, b.cond, b.low, b.high, b.car, b.note, b.name, b.phone, b.email, days, free.share(b.service, b.date), free.perDay).run();
  if (!done.meta.changes) throw new HttpError(409, 'day_taken');
  ctx.waitUntil(countBooking(env));
  ctx.waitUntil(notifyOwner(env, { title: `Nowa rezerwacja: ${showDate(b.date)}${days > 1 ? ` (${days} dni)` : ''}`, body: `${b.name}, ${b.car}\n${SERVICES[b.service]}`, url: '/panel/' }));
  ctx.waitUntil(replyTo(env, id, 'received'));
  return json({ ok: true }, 201);
}

async function adminRoute(path, request, env, body) {
  const method = request.method;
  if (path === 'bookings' && method === 'GET') {
    const { results } = await env.DB.prepare("SELECT b.*, j.id AS job_id FROM bookings b LEFT JOIN jobs j ON j.booking_id = b.id WHERE b.date >= ? OR b.status IN ('new', 'confirmed') ORDER BY b.date, b.created_at").bind(berlinDate(-90)).all();
    return json({ bookings: await addReplies(env, results), today: berlinDate() });
  }
  const id = /^bookings\/([\w-]{36})$/.exec(path)?.[1];
  if (id && method === 'PATCH') {
    const old = await env.DB.prepare('SELECT status, date FROM bookings WHERE id = ?').bind(id).first();
    if (!old) throw new HttpError(404, 'not_found');
    const status = body.status ?? old.status, date = body.date ?? old.date;
    if (!['new', 'confirmed', 'done', 'cancelled'].includes(status) || !isDate(date)) throw new HttpError(400, 'invalid');
    await env.DB.prepare('UPDATE bookings SET status = ?, date = ?, updated_at = ? WHERE id = ?').bind(status, date, new Date().toISOString(), id).run();
    // Only a change made here is news for the customer, not one that follows from a job
    const news = status !== old.status && (status === 'confirmed' || (status === 'cancelled' && old.status !== 'done'));
    return json({ ok: true, mail: news ? await replyTo(env, id, status) : null });
  }
  if (id && method === 'DELETE') {
    await env.DB.prepare('DELETE FROM bookings WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }
  if (/^(calendar|blocked|extra|google)$/.test(path)) return calendarRoute(path, method, env, body);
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
  if (path === 'notice' && method === 'GET') return json(await readNotice(env));
  if (/^(clients|jobs|invoices|invoice-settings)(\/|$)/.test(path)) return jobsRoute(path, method, env, body);
  if (/^(finance|tax|costs|stock)(\/|$)/.test(path)) return financeRoute(path, method, env, body);
  if (/^(job|job-costs|use|protocol|photos|warranty)(\/|$)/.test(path)) return documentsRoute(path, method, env, body);
  if (/^(files|file|tools|purchases)(\/|$)/.test(path)) return purchasesRoute(path, method, env, body);
  if (/^(recipes|order)(\/|$)/.test(path)) return suppliesRoute(path, method, env, body);
  if (/^replies(\/|$)/.test(path)) return repliesRoute(path, method, env, body);
  if (path === 'order-mail') return mailRoute(method, env);
  if (path.startsWith('stats/') && method === 'GET') return readStats(env, Number(path.slice(6)));
  throw new HttpError(404, 'not_found');
}

async function api(request, env, ctx) {
  const url = new URL(request.url), path = url.pathname.slice(5);
  let body = {};
  if (request.method !== 'GET') {
    if (request.headers.get('origin') !== url.origin) throw new HttpError(403, 'origin');
    if (Number(request.headers.get('content-length')) > (path === 'admin/files' ? 1990000 : path === 'admin/photos' ? 1500000 : path.startsWith('admin/protocol/') ? 90000 : 20000)) throw new HttpError(413, 'too_large');
    body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new HttpError(400, 'invalid');
  }
  if (path === 'availability' && request.method === 'GET') {
    const { services, afternoon, fridayFrom } = await availability(env);
    return json({ services, afternoon, fridayFrom });
  }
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

const MONDAY = '30 6 * * MON', RETRY = '*/10 * * * *'; // The same text as in wrangler.jsonc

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
    if (pathname === '/pl' || pathname === '/en') return Response.redirect(new URL(pathname + '/', request.url), 301);
    if (pathname === '/pl/' || pathname === '/en/') return page(request, env, pathname + 'index.html');
    if (pathname === '/panel') return Response.redirect(new URL('/panel/', request.url), 301);
    if (pathname === '/panel/') return page(request, env, '/panel/index.html');
    return env.ASSETS.fetch(request);
  },

  async email(message, env) {
    await receiveMail(message, env);
  },

  async scheduled(event, env) {
    if (event.cron === RETRY) return retryNotice(env);
    if (event.cron === MONDAY) {
      await notifyOwner(env, await weekNotice(env));
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
      env.DB.prepare('DELETE FROM challenges WHERE expires_at < ?').bind(now),
      env.DB.prepare('DELETE FROM setup_codes WHERE expires_at < ?').bind(now),
      env.DB.prepare('DELETE FROM blocked_days WHERE date < ?').bind(berlinDate(-1)),
      env.DB.prepare('DELETE FROM extra_days WHERE date < ?').bind(berlinDate(-1)),
      // Requests that did not become a job are not kept
      env.DB.prepare("DELETE FROM bookings WHERE status IN ('new', 'cancelled') AND date < ?").bind(berlinDate(-30))
    ]);
    await cleanStats(env);
    await deleteOldPhotos(env);
    const notice = await eveningNotice(env, await googleBroken(env));
    if (notice) await notifyOwner(env, notice);
  }
};
