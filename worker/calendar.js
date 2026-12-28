// Which days customers can book. The owner has a job from Monday to Friday, so cars are possible
// on Friday after work, at weekends, on public holidays and on days off that he adds himself.
import ICAL from 'ical.js';
import { HttpError, json, addDays, berlinDate, getSetting, isDate, putSetting } from './util.js';

const DAYS_AHEAD = 180, FRIDAY = 5;
// days: how long the car stays; friday: can start on Friday after work; perDay: how many of these cars fit into one full day;
// notice: days in advance; leave: the owner takes time off for it, so every weekday is possible;
// warm: only from May to September, because a ceramic coating needs 10 °C and the hall has no heating
const usual = { days: 1, friday: false, perDay: 1, notice: 0, leave: false, warm: false };
const PACKAGES = {
  interior: usual, exterior: { ...usual, friday: true, perDay: 2 }, full: { ...usual, days: 2 }, ceramic: { ...usual, days: 2, warm: true }, ceramicplus: { ...usual, days: 3, friday: true, warm: true },
  onestep: { ...usual, days: 2 }, twostage: { ...usual, days: 3, friday: true }, multistage: { ...usual, days: 4, notice: 14, leave: true },
  // Polishing, coating and interior together. Not offered on the website yet.
  complete: { ...usual, days: 4, notice: 14, leave: true, warm: true }
};
const DEFAULTS = { weekdays: [5, 6, 0], holidays: true, fridayFrom: '14:00', perDay: 1, noticeDays: 1, packages: PACKAGES };
const ICAL_URL = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/\s?#]+\/private-[\w-]+\/basic\.ics$/;
const weekday = d => new Date(d + 'T12:00:00Z').getUTCDay();
const range = (from, days) => Array.from({ length: days }, (_, i) => addDays(from, i));

export async function calendarSettings(env) {
  const saved = await getSetting(env, 'calendar', {});
  return { ...DEFAULTS, ...saved, packages: Object.fromEntries(Object.entries(PACKAGES).map(([k, p]) => [k, { ...p, ...saved.packages?.[k] }])) };
}

// Public holidays that are the same in Schleswig-Holstein, Hamburg and Niedersachsen
export function holidays(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7, f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  const easter = `${year}-${String(Math.floor(f / 31)).padStart(2, '0')}-${String((f % 31) + 1).padStart(2, '0')}`;
  return [...['01-01', '05-01', '10-03', '10-31', '12-25', '12-26'].map(d => `${year}-${d}`), ...[-2, 1, 39, 50].map(n => addDays(easter, n))];
}

/* Google Calendar, read through its secret iCal address */
const berlinDay = date => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(date);
// Every day between from and to that has an entry. Titles are not kept.
export function busyDays(ics, from, to) {
  const root = new ICAL.Component(ICAL.parse(ics)), days = new Set();
  root.getAllSubcomponents('vtimezone').forEach(z => ICAL.TimezoneService.register(z));
  const events = root.getAllSubcomponents('vevent').map(v => new ICAL.Event(v)), series = new Map(events.filter(e => !e.isRecurrenceException()).map(e => [e.uid, e]));
  events.filter(e => e.isRecurrenceException()).forEach(e => series.get(e.uid)?.relateException(e));
  const take = (start, end, item) => {
    if (item.component.getFirstPropertyValue('status') === 'CANCELLED') return;
    const first = start.isDate ? start.toString() : berlinDay(start.toJSDate());
    // The end is not part of the entry any more: an all-day entry ends on the next day, a late one at midnight
    const last = !end || end.compare(start) <= 0 ? first : end.isDate ? addDays(end.toString(), -1) : berlinDay(new Date(end.toJSDate() - 1000));
    for (let d = first < from ? from : first; d <= last && d <= to; d = addDays(d, 1)) days.add(d);
  };
  for (const e of events) {
    if (e.isRecurrenceException() && series.has(e.uid)) continue;
    if (!e.isRecurring()) { take(e.startDate, e.endDate, e); continue; }
    const steps = e.iterator();
    for (let next, i = 0; (next = steps.next()) && i < 5000; i++) {
      if (next.toString().slice(0, 10) > addDays(to, 1)) break;
      const { startDate, endDate, item } = e.getOccurrenceDetails(next);
      take(startDate, endDate, item);
    }
  }
  return [...days].sort();
}
// Asks Google at most every ten minutes, or right away before a booking is accepted. Keeps the last answer if Google fails.
async function googleDays(env, fresh = false) {
  const url = await getSetting(env, 'ical', null);
  if (!url) return { connected: false, days: [] };
  const old = await getSetting(env, 'busy', { ok: 0, tried: 0, days: [] }), now = Date.now();
  if (now - old.tried < (fresh ? 20000 : 600000)) return { connected: true, ...old };
  let busy;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), cf: { cacheTtl: 0 } });
    const ics = res.ok ? await res.text() : '';
    if (!ics.startsWith('BEGIN:VCALENDAR')) throw new Error('status ' + res.status);
    busy = { ok: now, tried: now, days: busyDays(ics, berlinDate(), berlinDate(DAYS_AHEAD + 31)) };
  } catch (e) {
    // The address is secret, so only the reason goes to the log
    console.error('Google calendar: ' + e.message.replaceAll(url, ''));
    busy = { ...old, tried: now };
  }
  await putSetting(env, 'busy', busy);
  return { connected: true, ...busy };
}
export async function googleBroken(env) {
  const g = await googleDays(env);
  return g.connected && Date.now() - g.ok > 86400000;
}

/* Free days */
// What already takes days: planned jobs, and bookings that are not a job yet
const TAKEN = `SELECT date, days, share FROM jobs WHERE status = 'planned'
  UNION ALL SELECT date, days, share FROM bookings WHERE status IN ('new', 'confirmed') AND id NOT IN (SELECT booking_id FROM jobs WHERE booking_id IS NOT NULL)`;

export async function availability(env, fresh) {
  const cfg = await calendarSettings(env), google = await googleDays(env, fresh);
  const from = berlinDate(cfg.noticeDays), to = berlinDate(DAYS_AHEAD), end = addDays(to, 31);
  const [taken, blocked, extra] = (await env.DB.batch([
    env.DB.prepare(`SELECT * FROM (${TAKEN}) WHERE date BETWEEN ? AND ?`).bind(addDays(from, -31), end),
    env.DB.prepare('SELECT date FROM blocked_days WHERE date BETWEEN ? AND ?').bind(from, end),
    env.DB.prepare('SELECT date FROM extra_days WHERE date BETWEEN ? AND ?').bind(from, end)
  ])).map(r => r.results);
  const count = new Map();
  taken.forEach(t => range(t.date, t.days).forEach(d => count.set(d, (count.get(d) || 0) + t.share)));
  const closed = new Set([...blocked.map(r => r.date), ...google.days]), added = new Set(extra.map(r => r.date));
  if (cfg.holidays) [0, 1].forEach(n => holidays(Number(from.slice(0, 4)) + n).forEach(d => added.add(d)));
  const fits = (d, share) => !closed.has(d) && (count.get(d) || 0) + share <= cfg.perDay;
  const open = d => added.has(d) || cfg.weekdays.includes(weekday(d));
  const mild = d => d.slice(5) >= '05-01' && d.slice(5) <= '09-30';
  const afterWork = d => weekday(d) === FRIDAY && !added.has(d);
  // After work there is time for one car only
  const share = (name, d) => (cfg.packages[name].days > 1 || afterWork(d) ? 1 : 1 / cfg.packages[name].perDay);
  const days = range(from, DAYS_AHEAD - cfg.noticeDays + 1), services = {};
  for (const [name, p] of Object.entries(cfg.packages)) {
    const first = berlinDate(Math.max(cfg.noticeDays, p.notice));
    services[name] = { days: p.days, dates: days.filter(d => d >= first && (p.leave || (open(d) && (p.friday || !afterWork(d)))) && range(d, p.days).every(x => fits(x, share(name, d)) && (p.leave || open(x)) && (!p.warm || mild(x)))) };
  }
  return { services, share, afternoon: days.filter(d => afterWork(d) && open(d)), fridayFrom: cfg.fridayFrom, perDay: cfg.perDay };
}

// Condition for an INSERT: none of the days is full. Two people cannot take the same days at the same moment.
// Parameters: first day, number of days, part of a day, places per day
export const stillFree = (date, days, share, places) => `NOT EXISTS (
  WITH RECURSIVE d (day, n) AS (SELECT ${date}, 1 UNION ALL SELECT date(day, '+1 day'), n + 1 FROM d WHERE n < ${days})
  SELECT 1 FROM d WHERE (SELECT COALESCE(SUM(t.share), 0) FROM (${TAKEN}) t WHERE d.day BETWEEN t.date AND date(t.date, '+' || (t.days - 1) || ' days')) + ${share} > ${places})`;

/* Settings in the panel */
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
export async function calendarRoute(path, method, env, body) {
  if (path === 'calendar' && method === 'GET') {
    const [blocked, extra] = (await env.DB.batch(['blocked_days', 'extra_days'].map(t => env.DB.prepare(`SELECT date FROM ${t} WHERE date >= ? ORDER BY date`).bind(berlinDate())))).map(r => r.results.map(d => d.date));
    const { services } = await availability(env), { connected, ok, days } = await googleDays(env);
    return json({ ...(await calendarSettings(env)), blocked, extra, next: Object.fromEntries(Object.entries(services).map(([k, s]) => [k, s.dates.slice(0, 3)])), google: { connected, ok, days: days.length, dates: days } });
  }
  if (path === 'calendar' && method === 'PUT') {
    const weekdays = Array.isArray(body.weekdays) ? [...new Set(body.weekdays)].filter(d => int(d, 0, 6)) : null, packages = {};
    for (const name of Object.keys(PACKAGES)) {
      const p = body.packages?.[name];
      if (!p || !int(p.days, 1, 14) || !int(p.perDay, 1, 4) || !int(p.notice, 0, 90)) throw new HttpError(400, 'invalid');
      packages[name] = { days: p.days, friday: p.friday === true, perDay: p.perDay, notice: p.notice, leave: p.leave === true, warm: p.warm === true };
    }
    if (!weekdays || !int(body.perDay, 1, 10) || !int(body.noticeDays, 0, 30) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.fridayFrom)) throw new HttpError(400, 'invalid');
    await putSetting(env, 'calendar', { weekdays, packages, perDay: body.perDay, noticeDays: body.noticeDays, fridayFrom: body.fridayFrom, holidays: body.holidays === true });
    return json({ ok: true });
  }
  if ((path === 'blocked' || path === 'extra') && (method === 'POST' || method === 'DELETE')) {
    const table = path + '_days', to = body.to || body.date;
    if (!isDate(body.date) || !isDate(to) || to < body.date || to > addDays(body.date, 60)) throw new HttpError(400, 'invalid');
    const list = [];
    for (let d = body.date; d <= to; d = addDays(d, 1)) list.push(d);
    await env.DB.batch(list.map(d => env.DB.prepare(method === 'POST' ? `INSERT OR IGNORE INTO ${table} (date) VALUES (?)` : `DELETE FROM ${table} WHERE date = ?`).bind(d)));
    return json({ ok: true });
  }
  if (path === 'google' && method === 'PUT') {
    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!ICAL_URL.test(url)) throw new HttpError(400, 'bad_ical');
    await env.DB.prepare("DELETE FROM settings WHERE key = 'busy'").run();
    await putSetting(env, 'ical', url);
    const g = await googleDays(env, true);
    if (!g.ok) {
      await env.DB.prepare("DELETE FROM settings WHERE key IN ('ical', 'busy')").run();
      throw new HttpError(409, 'ical_failed');
    }
    return json({ days: g.days.length });
  }
  if (path === 'google' && method === 'DELETE') {
    await env.DB.prepare("DELETE FROM settings WHERE key IN ('ical', 'busy')").run();
    return json({ ok: true });
  }
  throw new HttpError(404, 'not_found');
}
