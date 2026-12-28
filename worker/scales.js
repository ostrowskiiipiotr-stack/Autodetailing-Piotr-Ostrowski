// Bottles on the scale. The app knows what a bottle weighed last time, so one weighing after a job gives the consumption.
import { addStock } from './finance.js';
import { HttpError, json } from './util.js';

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
  const c = { stock_id: String(body.stock_id), kind: body.kind, label: text(body.label, 60), tag: text(body.tag, 60).toLowerCase() || null, tare: body.tare, water: body.kind === 'canister' ? 0 : body.water, density: body.density, weight: body.weight };
  if (!['bottle', 'canister'].includes(c.kind) || !between(c.tare, 0, 20000) || !between(c.water, 0, 1000) || !between(c.density, 0.5, 2) || !between(c.weight, 0.1, 20000) || (c.kind === 'canister' && !c.tare)) throw invalid();
  if (c.weight < c.tare - TOLERANCE) throw new HttpError(400, 'too_light');
  if (!(await env.DB.prepare("SELECT id FROM stock WHERE id = ? AND unit != 'Stk'").bind(c.stock_id).first())) throw invalid();
  if (c.tag && await env.DB.prepare('SELECT id FROM containers WHERE tag = ? AND id != ?').bind(c.tag, id || '').first()) throw new HttpError(409, 'tag_used');
  const keys = Object.keys(c);
  if (id) await env.DB.prepare(`UPDATE containers SET ${keys.map(k => k + ' = ?')}, updated_at = ? WHERE id = ?`).bind(...Object.values(c), now(), id).run();
  else await env.DB.prepare(`INSERT INTO containers (${keys}, updated_at, id, created_at) VALUES (${keys.map(() => '?')}, ?, ?, ?)`).bind(...Object.values(c), now(), id = crypto.randomUUID(), now()).run();
  return id;
}

async function weigh(env, id, body) {
  const c = await readContainer(env, id), { kind, weight } = body, jobId = kind === 'use' && body.job_id ? String(body.job_id) : null;
  if (!['use', 'refill', 'control'].includes(kind) || !between(weight, 0.1, 20000)) throw invalid();
  if (c.tare && weight < c.tare - TOLERANCE) throw new HttpError(409, 'too_light');
  if (jobId && !(await env.DB.prepare('SELECT id FROM jobs WHERE id = ?').bind(jobId).first())) throw invalid();
  const steps = [];
  let qty = 0, useId = null;
  if (kind === 'use') {
    if (weight > c.weight + TOLERANCE) throw new HttpError(409, 'heavier');
    if (c.weight - weight > NOISE) qty = concentrate(c.weight - weight, c);
    if (qty && jobId) {
      useId = crypto.randomUUID();
      // The weighed quantity replaces the one that the app only estimated
      steps.push(
        env.DB.prepare("UPDATE stock SET qty = ROUND(qty + (SELECT COALESCE(SUM(qty), 0) FROM job_use WHERE job_id = ?1 AND stock_id = ?2 AND source = 'usual'), 3) WHERE id = ?2").bind(jobId, c.stock_id),
        env.DB.prepare("DELETE FROM job_use WHERE job_id = ? AND stock_id = ? AND source = 'usual'").bind(jobId, c.stock_id),
        env.DB.prepare("INSERT INTO job_use (id, created_at, job_id, stock_id, name, unit, qty, cost, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'weighed')").bind(useId, now(), jobId, c.stock_id, c.name, c.unit, qty, Math.round(qty * c.price)));
    }
    if (qty) steps.push(addStock(env, c.stock_id, -qty));
  } else if (kind === 'refill') {
    if (weight < c.weight - TOLERANCE) throw new HttpError(409, 'lighter');
  } else {
    // What is in this canister, in the bottles and in closed packages is all there is
    if (c.kind !== 'canister' || !Number.isInteger(body.closed) || !between(body.closed, 0, 99)) throw invalid();
    const { results } = await env.DB.prepare("SELECT * FROM containers WHERE stock_id = ? AND kind = 'bottle' AND tare > 0").bind(c.stock_id).all();
    const total = [...results.map(b => concentrate(Math.max(0, b.weight - b.tare), { ...b, unit: c.unit })), concentrate(Math.max(0, weight - c.tare), c), body.closed * c.pack].reduce((a, b) => a + b, 0);
    qty = Math.round((total - c.stock_qty) * 1000) / 1000;
    steps.push(addStock(env, c.stock_id, qty));
  }
  await env.DB.batch([...steps,
    env.DB.prepare('INSERT INTO weighings (id, created_at, container_id, kind, job_id, use_id, before, after, qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), now(), id, kind, jobId, useId, c.weight, weight, qty),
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

export async function scalesRoute(path, method, env, body) {
  const [, id, action] = path.split('/');
  if (!id && method === 'GET') return json({ containers: await readContainers(env) });
  if (!id && method === 'POST') return json({ id: await saveContainer(env, null, body) }, 201);
  if (id && !action && method === 'PUT') { await readContainer(env, id); return json({ id: await saveContainer(env, id, body) }); }
  if (id && !action && method === 'DELETE') { await env.DB.prepare('DELETE FROM containers WHERE id = ?').bind(id).run(); return json({ ok: true }); }
  if (id && action === 'weigh' && method === 'POST') return json(await weigh(env, id, body), 201);
  if (id && action === 'undo' && method === 'POST') { await undo(env, id); return json({ ok: true }); }
  throw new HttpError(404, 'not_found');
}
