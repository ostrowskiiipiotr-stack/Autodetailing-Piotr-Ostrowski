// Bottles on the scale. The app knows what a bottle weighed last time, so one weighing after a job gives the consumption.
// The weight is typed in the panel, or sent by the scale box (folder "waga"), which signs in with its own code.
import { addStock } from './finance.js';
import PROGRAM from './program.js';
import { readStock, runsOut } from './supplies.js';
import { HttpError, addDays, berlinDate, getSetting, json, putSetting, sha256 } from './util.js';

const NOISE = 0.3, TOLERANCE = 2; // Grams: what the scale may show for the same bottle, and what is still not a refill
const now = () => new Date().toISOString();
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const invalid = () => new HttpError(400, 'invalid');
const between = (v, min, max) => typeof v === 'number' && v >= min && v <= max;

// Concentrate in a number of grams of the mixture, in the unit of the stock. "water" are parts by volume.
export function concentrate(grams, { water, density, unit }) {
  const ml = grams / (density + water);
  return Math.round((unit === 'g' ? ml * density : ml) * 100) / 100;
}

const SELECT = 'SELECT c.*, s.name, s.unit, s.price, s.pack, s.qty AS stock_qty FROM containers c JOIN stock s ON s.id = c.stock_id';
async function readContainer(env, id) {
  const c = await env.DB.prepare(SELECT + ' WHERE c.id = ?').bind(id).first();
  if (!c) throw new HttpError(404, 'not_found');
  return c;
}
// A correction of the weight by hand ends the chain, so an older weighing cannot be undone after it
const readLast = (env, c) => env.DB.prepare('SELECT * FROM weighings WHERE container_id = ? ORDER BY created_at DESC LIMIT 1').bind(c.id).first().then(w => (w && w.after === c.weight ? w : null));

async function readContainers(env) {
  const [list, last] = await env.DB.batch([
    env.DB.prepare(SELECT + ' ORDER BY s.name COLLATE NOCASE, c.label'),
    env.DB.prepare('SELECT container_id, kind, after, qty, MAX(created_at) AS at FROM weighings GROUP BY container_id')
  ]);
  const latest = new Map(last.results.map(w => [w.container_id, w]));
  return list.results.map(c => { const w = latest.get(c.id); return { ...c, last: w ? { kind: w.kind, at: w.at, qty: w.qty, undo: w.after === c.weight } : null }; });
}

async function saveContainer(env, id, body) {
  const c = { stock_id: String(body.stock_id), kind: body.kind, label: text(body.label, 60), tag: text(body.tag, 60).toLowerCase() || null, tare: body.tare, water: body.kind === 'canister' ? 0 : body.water, density: body.density, weight: body.weight, volume: body.volume ?? 0, fine: body.fine === true ? 1 : 0 };
  if (!['bottle', 'canister'].includes(c.kind) || !between(c.tare, 0, 20000) || !between(c.volume, 0, 20000) || !between(c.water, 0, 1000) || !between(c.density, 0.5, 2) || !between(c.weight, 0.1, 20000) || (c.kind === 'canister' && !c.tare)) throw invalid();
  if (c.weight < c.tare - TOLERANCE) throw new HttpError(400, 'too_light');
  if (!(await env.DB.prepare("SELECT id FROM stock WHERE id = ? AND unit != 'Stk'").bind(c.stock_id).first())) throw invalid();
  if (c.tag && (await getSetting(env, 'scale_check', null))?.tag === c.tag) throw new HttpError(409, 'tag_used');
  if (c.tag && await env.DB.prepare('SELECT id FROM containers WHERE tag = ? AND id != ?').bind(c.tag, id || '').first()) throw new HttpError(409, 'tag_used');
  const keys = Object.keys(c);
  if (id) await env.DB.prepare(`UPDATE containers SET ${keys.map(k => k + ' = ?')}, updated_at = ? WHERE id = ?`).bind(...Object.values(c), now(), id).run();
  else await env.DB.prepare(`INSERT INTO containers (${keys}, updated_at, id, created_at) VALUES (${keys.map(() => '?')}, ?, ?, ?)`).bind(...Object.values(c), now(), id = crypto.randomUUID(), now()).run();
  return id;
}

async function weigh(env, id, body, { key = crypto.randomUUID(), at = now(), noise = NOISE, countClosed = false } = {}) {
  const c = await readContainer(env, id), { kind, weight } = body, jobId = kind === 'use' && body.job_id ? String(body.job_id) : null;
  if (!['use', 'refill', 'control'].includes(kind) || !between(weight, 0.1, 20000)) throw invalid();
  if (c.tare && weight < c.tare - TOLERANCE) throw new HttpError(409, 'too_light');
  if (jobId && !(await env.DB.prepare('SELECT id FROM jobs WHERE id = ?').bind(jobId).first())) throw invalid();
  const steps = [];
  let qty = 0, useId = null;
  if (kind === 'use') {
    if (weight > c.weight + TOLERANCE) throw new HttpError(409, 'heavier');
    if (c.weight - weight > noise) qty = concentrate(c.weight - weight, c);
    if (qty && jobId) {
      useId = crypto.randomUUID();
      // The weighed quantity replaces the one that the app only estimated
      steps.push(
        env.DB.prepare("UPDATE stock SET qty = ROUND(qty + (SELECT COALESCE(SUM(qty), 0) FROM job_use WHERE job_id = ?1 AND stock_id = ?2 AND source = 'usual'), 3) WHERE id = ?2").bind(jobId, c.stock_id),
        env.DB.prepare("DELETE FROM job_use WHERE job_id = ? AND stock_id = ? AND source = 'usual'").bind(jobId, c.stock_id),
        env.DB.prepare("INSERT INTO job_use (id, created_at, job_id, stock_id, name, unit, qty, cost, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'weighed')").bind(useId, at, jobId, c.stock_id, c.name, c.unit, qty, Math.round(qty * c.price)));
    }
    if (qty) steps.push(addStock(env, c.stock_id, -qty));
  } else if (kind === 'refill') {
    if (weight < c.weight - TOLERANCE) throw new HttpError(409, 'lighter');
  } else {
    // What is in this canister, in the bottles and in closed packages is all there is
    if (c.kind !== 'canister' || (!countClosed && (!Number.isInteger(body.closed) || !between(body.closed, 0, 99)))) throw invalid();
    const { results } = await env.DB.prepare("SELECT * FROM containers WHERE stock_id = ? AND kind = 'bottle' AND tare > 0").bind(c.stock_id).all();
    const open = [...results.map(b => concentrate(Math.max(0, b.weight - b.tare), { ...b, unit: c.unit })), concentrate(Math.max(0, weight - c.tare), c)].reduce((a, b) => a + b, 0);
    // The scale box can't ask for the closed packages, so it takes the number that comes closest to the stock
    const closed = !countClosed ? body.closed : c.pack > 0 ? Math.max(0, Math.round((c.stock_qty - open) / c.pack)) : 0;
    const total = open + closed * c.pack;
    qty = Math.round((total - c.stock_qty) * 1000) / 1000;
    steps.push(addStock(env, c.stock_id, qty));
  }
  await env.DB.batch([...steps,
    env.DB.prepare('INSERT INTO weighings (id, created_at, container_id, kind, job_id, use_id, before, after, qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(key, at, id, kind, jobId, useId, c.weight, weight, qty),
    env.DB.prepare('UPDATE containers SET weight = ?, updated_at = ? WHERE id = ?').bind(weight, now(), id)]);
  return { qty, unit: c.unit, cost: kind === 'use' ? Math.round(qty * c.price) : 0 };
}

async function undo(env, id) {
  const c = await readContainer(env, id), w = await readLast(env, c);
  if (!w) throw new HttpError(409, 'no_undo');
  const steps = [];
  if (w.kind === 'control' || (w.kind === 'use' && !w.job_id)) steps.push(addStock(env, c.stock_id, w.kind === 'control' ? -w.qty : w.qty));
  // The owner may have changed or deleted the row in the job since then
  const use = w.use_id && await env.DB.prepare('SELECT stock_id, qty FROM job_use WHERE id = ?').bind(w.use_id).first();
  if (use) {
    if (use.stock_id) steps.push(addStock(env, use.stock_id, use.qty));
    steps.push(env.DB.prepare('DELETE FROM job_use WHERE id = ?').bind(w.use_id));
  }
  await env.DB.batch([...steps, env.DB.prepare('UPDATE containers SET weight = ?, updated_at = ? WHERE id = ?').bind(w.before, now(), id), env.DB.prepare('DELETE FROM weighings WHERE id = ?').bind(w.id)]);
}

/* The job of a day: the one chosen by hand in the panel, otherwise by its date, otherwise one that ended the day before */
async function jobOf(env, date) {
  const chosen = await getSetting(env, 'weigh_job', null);
  if (chosen?.date === date && (!chosen.job_id || await env.DB.prepare('SELECT id FROM jobs WHERE id = ?').bind(chosen.job_id).first())) return chosen.job_id || null;
  const { results } = await env.DB.prepare('SELECT id, date, days, status FROM jobs WHERE date <= ? ORDER BY date DESC, created_at DESC LIMIT 30').bind(date).all();
  const on = d => results.filter(j => j.date <= d && addDays(j.date, j.days - 1) >= d), now = on(date), list = now.length ? now : on(addDays(date, -1));
  return (list.find(j => j.status === 'planned') || list[0])?.id || null;
}

/* The scale box */
// What each plate may show for the same bottle, what counts as filled up, and how far off the check weight may be, in grams
const PLATES = { big: { noise: 2, refill: 6, accurate: 4 }, small: { noise: 0.3, refill: 1, accurate: 0.6 } };
const readBox = env => getSetting(env, 'scale_box', null);
const short = (n, unit) => (n >= 1000 ? [n / 1000, unit === 'g' ? 'kg' : 'l', 1] : [n, unit, n < 10 ? 1 : 0]);
const spoken = (n, unit) => { const [v, u, digits] = short(n, unit); return `${String(Number(v.toFixed(digits))).replace('.', ',')} ${u}`; };

/* Mixing: the panel says how much, and the scale leads through it when the bottle is put on it the next time */
const MIX_MINUTES = 30;
// Grams of water and of concentrate for a volume of the mixture
export function mixture(ml, { water, density }) {
  const part = ml / (1 + water);
  return { water: Math.round(part * water * 10) / 10, concentrate: Math.round(part * density * 10) / 10 };
}
async function orderMix(env, body) {
  const c = await readContainer(env, text(body.container_id, 36));
  if (c.kind !== 'bottle' || !c.water || !c.tag || !between(body.ml, 20, 5000)) throw invalid();
  await putSetting(env, 'scale_mix', { container_id: c.id, tag: c.tag, ...mixture(body.ml, c), at: Date.now(), given: null });
}
// Handed out once. The same weight sent again, because the answer got lost, gets it again.
async function takeMix(env, { id, tag, age = 0 }) {
  const mix = await getSetting(env, 'scale_mix', null);
  if (!mix || age > 60 || mix.tag !== text(tag, 60).toLowerCase() || Date.now() - mix.at > MIX_MINUTES * 60000 || (mix.given && mix.given !== id)) return null;
  await putSetting(env, 'scale_mix', { ...mix, given: id });
  return { water: mix.water, concentrate: mix.concentrate };
}

async function measure(env, body) {
  const { id, scale } = body, tag = text(body.tag, 60).toLowerCase(), grams = Math.round(body.grams * 10) / 10, plate = PLATES[scale];
  if (!/^[\da-f-]{36}$/.test(id) || !/^([\da-f]{2}:){3,9}[\da-f]{2}$/.test(tag) || !plate || !between(grams, 0.1, 20000) || !between(body.age ?? 0, 0, 7 * 86400)) throw invalid();
  // Sent again because the answer got lost
  if (await env.DB.prepare('SELECT id FROM weighings WHERE id = ?').bind(id).first()) return { shown: { status: 'done' } };
  const check = await getSetting(env, 'scale_check', null);
  if (check?.tag === tag) {
    const off = Math.round((grams - check.grams) * 10) / 10, ok = Math.abs(off) <= plate.accurate;
    await putSetting(env, 'scale_check', { ...check, results: { ...check.results, [scale]: { at: now(), off, ok } } });
    return { shown: { status: 'check', change: off, ok }, last: { tag, grams, scale, status: 'check', at: now() } };
  }
  const at = new Date(Date.now() - (body.age || 0) * 1000), c = await env.DB.prepare(SELECT + ' WHERE c.tag = ?').bind(tag).first();
  const change = c ? Math.round((grams - c.weight) * 10) / 10 : 0;
  // The display of the scale has room for about 18 letters, so the brand and the size are left out
  const shown = c && { name: c.name.replace(/^ADBL /i, '').replace(/\s*\d+([.,]\d+)?\s*m?l\b/i, '').replace(/["\\]/g, ''), change };
  const finish = status => ({ shown: { status, ...shown }, last: { tag, grams, scale, status, at: at.toISOString() } });
  if (!c) return finish('unknown');
  if (c.fine && scale === 'big') return finish('small');
  if (c.tare && grams < c.tare - TOLERANCE) return finish('light');
  // What is left of the product altogether, after this weighing
  const finishStock = async status => {
    const s = (await readStock(env)).find(i => i.id === c.stock_id), done = finish(status);
    return { ...done, shown: { ...done.shown, left: spoken(s.qty, s.unit), ...(s.place && { place: s.place.replace(/["\\]/g, '') }), ...(runsOut(s) && { buy: true }) } };
  };
  // Small differences are left to add up, so that no consumption gets lost between two weighings
  if (change >= -plate.noise && change <= plate.refill) return finishStock('same');
  if (c.kind === 'canister') {
    await weigh(env, c.id, { kind: 'control', weight: grams }, { key: id, at: at.toISOString(), countClosed: true });
    return finishStock('control');
  }
  const kind = change > 0 ? 'refill' : 'use', date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(at);
  await weigh(env, c.id, { kind, weight: grams, job_id: kind === 'use' ? await jobOf(env, date) : null }, { key: id, at: at.toISOString(), noise: plate.noise });
  return finishStock(kind);
}
export async function scaleBox(request, env, body) {
  const box = await readBox(env), code = /^Bearer ([A-Z2-9]{16})$/.exec(request.headers.get('authorization') || '')?.[1];
  if (!box?.hash || !code || await sha256(code) !== box.hash) {
    const { success } = await env.LOGIN_LIMIT.limit({ key: 'scale ' + (request.headers.get('cf-connecting-ip') || 'local') });
    throw new HttpError(success ? 401 : 429, success ? 'signed_out' : 'too_many');
  }
  const { shown, last } = body.hello ? { shown: { status: 'hello' } } : await measure(env, body), next = { ...box, seen: now(), last: last || box.last };
  if (Number.isInteger(body.version)) next.version = body.version;
  const mix = ['use', 'refill', 'same', 'done'].includes(shown.status) ? await takeMix(env, body) : null;
  if (mix) Object.assign(shown, mix);
  else if (box.update && next.version < PROGRAM.version) {
    // Asked for once in the panel, handed out once. If it fails, the panel offers it again.
    Object.assign(shown, { update: PROGRAM.version, size: PROGRAM.size, md5: PROGRAM.md5 });
    next.update = false;
  }
  await putSetting(env, 'scale_box', next);
  return json(shown);
}
async function newCode(env) {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', code = [...crypto.getRandomValues(new Uint8Array(16))].map(n => letters[n % 32]).join('');
  await putSetting(env, 'scale_box', { hash: await sha256(code), seen: null, last: null });
  return code;
}
// The check weight: a thing of known weight with its own tag. The panel reminds of it once a month.
async function saveCheck(env, body) {
  const tag = text(body.tag, 60).toLowerCase();
  if (!/^([\da-f]{2}:){3,9}[\da-f]{2}$/.test(tag) || !between(body.grams, 50, 6000)) throw invalid();
  if (await env.DB.prepare('SELECT id FROM containers WHERE tag = ?').bind(tag).first()) throw new HttpError(409, 'tag_used');
  await putSetting(env, 'scale_check', { tag, grams: body.grams, since: now(), results: {} });
}
const readCheck = async env => { const c = await getSetting(env, 'scale_check', null); return c && { grams: c.grams, results: c.results, due: isDue(c) }; };
const isDue = c => Date.now() - Math.max(Date.parse(c.since), ...Object.values(c.results).map(r => Date.parse(r.at))) > 30 * 86400000;
export const checkDue = async env => !!(await readCheck(env))?.due;
const readRecent = async env => (await env.DB.prepare(`SELECT w.kind, w.created_at AS at, w.qty, s.name, s.unit, c.label, j.car FROM weighings w JOIN containers c ON c.id = w.container_id JOIN stock s ON s.id = c.stock_id
  LEFT JOIN jobs j ON j.id = w.job_id ORDER BY w.created_at DESC LIMIT 8`).all()).results;

export async function scalesRoute(path, method, env, body) {
  const [area, id, action] = path.split('/');
  if (area === 'scale' && !id && method === 'POST') return json({ code: await newCode(env) }, 201);
  if (area === 'scale' && !id && method === 'DELETE') { await env.DB.prepare("DELETE FROM settings WHERE key = 'scale_box'").run(); return json({ ok: true }); }
  if (area === 'scale' && id === 'job' && method === 'PUT') { await putSetting(env, 'weigh_job', { date: berlinDate(), job_id: text(body.job_id, 36) }); return json({ ok: true }); }
  if (area === 'scale' && id === 'mix' && method === 'PUT') { await orderMix(env, body); return json({ ok: true }); }
  if (area === 'scale' && id === 'check' && method === 'PUT') { await saveCheck(env, body); return json({ ok: true }); }
  if (area === 'scale' && id === 'check' && method === 'DELETE') { await env.DB.prepare("DELETE FROM settings WHERE key = 'scale_check'").run(); return json({ ok: true }); }
  if (area === 'scale' && id === 'update' && method === 'PUT') {
    const box = await readBox(env);
    if (!box || !(box.version < PROGRAM.version)) throw invalid();
    await putSetting(env, 'scale_box', { ...box, update: true });
    return json({ ok: true });
  }
  if (area !== 'containers') throw new HttpError(404, 'not_found');
  if (!id && method === 'GET') {
    const [check, containers, recent, box, chosen] = await Promise.all([readCheck(env), readContainers(env), readRecent(env), readBox(env), getSetting(env, 'weigh_job', null)]);
    return json({ check, containers, recent, box: box && { seen: box.seen, last: box.last, version: box.version || null, latest: PROGRAM.version, update: !!box.update }, chosen: chosen?.date === berlinDate() ? chosen.job_id : null });
  }
  if (!id && method === 'POST') return json({ id: await saveContainer(env, null, body) }, 201);
  if (id && !action && method === 'PUT') { await readContainer(env, id); return json({ id: await saveContainer(env, id, body) }); }
  if (id && !action && method === 'DELETE') { await env.DB.prepare('DELETE FROM containers WHERE id = ?').bind(id).run(); return json({ ok: true }); }
  if (id && action === 'weigh' && method === 'POST') return json(await weigh(env, id, body), 201);
  if (id && action === 'undo' && method === 'POST') { await undo(env, id); return json({ ok: true }); }
  throw new HttpError(404, 'not_found');
}
