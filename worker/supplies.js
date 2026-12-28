// Usual consumption per job, what it means for the stock, and orders in the shop. Quantities are millilitres, grams or pieces.
import { HttpError, json, berlinDate } from './util.js';

// Which stages of work a service consists of. The texts are the ones on the invoice.
export const SERVICE_STAGES = {
  Innenreinigung: ['interior'], 'Außenpflege': ['wash', 'protect'], Komplettaufbereitung: ['wash', 'protect', 'interior'], Keramikversiegelung: ['wash', 'decon', 'coat'],
  'Keramikversiegelung mit One-Step-Politur': ['wash', 'decon', 'polish', 'coat'], 'One-Step-Politur': ['wash', 'decon', 'polish'], 'Zweistufige Politur': ['wash', 'decon', 'polish', 'finish'],
  'Mehrstufige Politur': ['wash', 'decon', 'polish', 'finish'], 'Politur, Keramikversiegelung und Innenreinigung': ['wash', 'decon', 'polish', 'coat', 'interior'], Motorraumreinigung: ['engine']
};
const STAGES = ['wash', 'protect', 'interior', 'decon', 'polish', 'finish', 'coat', 'engine'];
const SIZE_FACTOR = [0.85, 1, 1.25, 1.6];
export const SHOP = 'Detailing House';
const now = () => new Date().toISOString();
const invalid = () => new HttpError(400, 'invalid');

const LEARN_JOBS = 3; // Weighed jobs that it takes before the scale counts more than the typed quantity
const median = list => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// "typed" is what the owner wrote down, "qty" what counts. Once enough jobs were weighed, that is what the scale found out:
// the usual quantity times the middle one of (weighed / expected) in the last ten jobs, so one odd job changes little.
async function readRecipes(env) {
  const [recipes, weighed] = await env.DB.batch([
    env.DB.prepare('SELECT r.stage, r.stock_id, r.qty, s.name, s.unit FROM recipes r JOIN stock s ON s.id = r.stock_id ORDER BY s.name COLLATE NOCASE'),
    env.DB.prepare("SELECT u.stock_id, SUM(u.qty) AS qty, j.items, j.size FROM job_use u JOIN jobs j ON j.id = u.job_id WHERE u.source = 'weighed' AND u.stock_id IS NOT NULL AND j.date >= ? GROUP BY u.stock_id, u.job_id ORDER BY j.date DESC").bind(berlinDate(-365))
  ]);
  const ratios = new Map();
  for (const w of weighed.results) {
    const list = ratios.get(w.stock_id) || [], expected = usualUse({ size: w.size, items: JSON.parse(w.items) }, recipes.results).find(n => n.stock_id === w.stock_id)?.qty;
    if (expected && w.qty > 0 && list.length < 10) ratios.set(w.stock_id, [...list, w.qty / expected]);
  }
  return recipes.results.map(r => {
    const list = ratios.get(r.stock_id) || [], learned = list.length >= LEARN_JOBS;
    return { ...r, typed: r.qty, qty: learned ? Math.max(0.1, Math.round(r.qty * median(list) * 10) / 10) : r.qty, weighed: list.length, learned };
  });
}

// Products and quantities that a job usually needs. A stage counts once, even if two services contain it.
export function usualUse(job, recipes) {
  const stages = new Set(job.items.flatMap(i => SERVICE_STAGES[i.text] || [])), need = new Map();
  for (const r of recipes) {
    if (!stages.has(r.stage)) continue;
    const old = need.get(r.stock_id);
    need.set(r.stock_id, { stock_id: r.stock_id, name: r.name, unit: r.unit, qty: (old?.qty || 0) + r.qty });
  }
  return [...need.values()].map(n => ({ ...n, qty: n.unit === 'Stk' ? Math.ceil(n.qty) : Math.round(n.qty * SIZE_FACTOR[job.size]) || 1 }));
}
export const usualForJob = async (env, job) => usualUse(job, await readRecipes(env));

// Takes the usual quantities from the stock, once per job. A product that was already weighed or written down by hand is left alone,
// and never more is taken than there is.
export async function takeUsual(env, jobId) {
  const job = await env.DB.prepare('SELECT items, size, used FROM jobs WHERE id = ?').bind(jobId).first();
  if (!job || job.used) return;
  const need = await usualForJob(env, { ...job, items: JSON.parse(job.items) });
  await env.DB.batch([
    ...need.flatMap(n => {
      const id = crypto.randomUUID();
      return [
        env.DB.prepare(`INSERT INTO job_use (id, created_at, job_id, stock_id, name, unit, qty, cost, source)
          SELECT ?1, ?2, ?3, id, name, unit, MIN(?5, qty), CAST(ROUND(MIN(?5, qty) * price) AS INTEGER), 'usual' FROM stock
          WHERE id = ?4 AND qty > 0 AND (SELECT used FROM jobs WHERE id = ?3) = 0 AND NOT EXISTS (SELECT 1 FROM job_use WHERE job_id = ?3 AND stock_id = ?4)`).bind(id, now(), jobId, n.stock_id, n.qty),
        env.DB.prepare('UPDATE stock SET qty = MAX(0, ROUND(qty - (SELECT qty FROM job_use WHERE id = ?1), 3)), updated_at = ?2 WHERE id = (SELECT stock_id FROM job_use WHERE id = ?1)').bind(id, now())
      ];
    }),
    env.DB.prepare('UPDATE jobs SET used = 1 WHERE id = ?').bind(jobId)
  ]);
}

// Every product with what the planned jobs need and what is on its way
export async function readStock(env) {
  const [stock, jobs, coming, recent] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM stock ORDER BY name COLLATE NOCASE'),
    env.DB.prepare("SELECT items, size FROM jobs WHERE status = 'planned' AND used = 0"),
    env.DB.prepare("SELECT i.stock_id, SUM(i.qty) AS qty FROM order_items i JOIN purchases p ON p.id = i.purchase_id WHERE i.received = 0 AND p.delivered = 0 AND p.status NOT IN ('unpaid', 'cancelled') AND i.stock_id IS NOT NULL GROUP BY i.stock_id"),
    env.DB.prepare('SELECT items, size FROM jobs ORDER BY date DESC LIMIT 20')
  ]);
  const recipes = await readRecipes(env), planned = new Map(), onTheWay = new Map(coming.results.map(c => [c.stock_id, c.qty]));
  for (const j of jobs.results) for (const n of usualUse({ ...j, items: JSON.parse(j.items) }, recipes)) planned.set(n.stock_id, (planned.get(n.stock_id) || 0) + n.qty);
  const cars = perCar(recipes, recent.results);
  return stock.results.map(s => ({ ...s, planned: planned.get(s.id) || 0, coming: onTheWay.get(s.id) || 0, per_car: s.unit === 'Stk' ? 0 : cars.get(s.id) || 0, use_by: useBy(s) }));
}
// Average quantity for a car that needs the product at all, from the last jobs, or for all its stages together while there are none
function perCar(recipes, jobs) {
  const sums = new Map(), all = new Map();
  for (const r of recipes) all.set(r.stock_id, (all.get(r.stock_id) || 0) + r.qty);
  for (const j of jobs) for (const n of usualUse({ ...j, items: JSON.parse(j.items) }, recipes)) { const s = sums.get(n.stock_id) || [0, 0]; sums.set(n.stock_id, [s[0] + n.qty, s[1] + 1]); }
  return new Map([...all].map(([id, qty]) => { const s = sums.get(id); return [id, s ? s[0] / s[1] : qty]; }));
}
// Last day of an opened package, the same day some months later
export function useBy({ opened, keep_months }) {
  if (!opened || !keep_months) return null;
  const [y, m, d] = opened.split('-').map(Number), last = new Date(Date.UTC(y, m - 1 + keep_months + 1, 0, 12)); // Last day of that month
  if (d < last.getUTCDate()) last.setUTCDate(d);
  return last.toISOString().slice(0, 10);
}
// The same rule as in the panel: a wanted product runs low, or the planned jobs need more than there is
export const runsOut = s => { const left = s.qty + s.coming - s.planned; return !!s.remind && left <= s.min_qty || left < 0; };

async function saveRecipe(env, stage, items) {
  if (!STAGES.includes(stage) || !Array.isArray(items) || items.length > 30 || items.some(i => typeof i?.stock_id !== 'string' || typeof i.qty !== 'number' || !(i.qty > 0 && i.qty <= 100000))) throw invalid();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM recipes WHERE stage = ?').bind(stage),
    ...items.map(i => env.DB.prepare('INSERT OR REPLACE INTO recipes (stage, stock_id, qty) SELECT ?1, id, ?3 FROM stock WHERE id = ?2').bind(stage, i.stock_id, i.qty))
  ]);
}

// Content of one package as the shop writes it in the name, in ml or g: "1L", "0,5L", "3x50g"
export function packSize(name) {
  const m = [...name.matchAll(/(?:(\d+) ?x ?)?(\d+(?:[.,]\d+)?) ?(ml|l|kg|g)\b/gi)].at(-1);
  if (!m) return null;
  const unit = m[3].toLowerCase(), large = unit === 'l' || unit === 'kg';
  return { unit: unit === 'ml' || unit === 'l' ? 'ml' : 'g', size: Number(m[1] || 1) * Number(m[2].replace(',', '.')) * (large ? 1000 : 1) };
}
// Quantity for the stock. The size in the name counts, because the shop may have sold another package than usual.
export const itemQty = (name, packs, s) => { const p = packSize(name); return packs * (p?.unit === s.unit && p.size ? p.size : s.pack); };

export const insertItem = (env, purchase, i) => env.DB.prepare('INSERT INTO order_items (id, purchase_id, stock_id, name, packs, qty, amount) VALUES (?, ?, ?, ?, ?, ?, ?)')
  .bind(crypto.randomUUID(), purchase, i.stock_id, i.name, i.packs, i.qty, i.amount || 0);

// Writes the ordered list down as an order that is on its way. The amount is an estimate until the owner corrects it.
async function createOrder(env, items) {
  if (!Array.isArray(items) || !items.length || items.length > 60 || items.some(i => !Number.isInteger(i?.packs) || i.packs < 1 || i.packs > 99)) throw invalid();
  const { results } = await env.DB.prepare('SELECT id, name, pack, price FROM stock').all(), known = new Map(results.map(s => [s.id, s]));
  if (items.some(i => !known.has(i.stock_id))) throw invalid();
  const id = crypto.randomUUID(), rows = items.map(i => { const s = known.get(i.stock_id); return { stock_id: s.id, name: s.name, packs: i.packs, qty: s.pack * i.packs, estimate: Math.round(s.price * s.pack * i.packs) }; });
  await env.DB.batch([
    env.DB.prepare("INSERT INTO purchases (id, created_at, updated_at, kind, date, shop, text, amount) VALUES (?, ?, ?, 'order', ?, ?, ?, ?)")
      .bind(id, now(), now(), berlinDate(), SHOP, rows.map(r => (r.packs > 1 ? r.packs + ' × ' : '') + r.name).join(', ').slice(0, 200), rows.reduce((n, r) => n + r.estimate, 0)),
    ...rows.map(r => insertItem(env, id, r)),
    ...rows.map(r => env.DB.prepare('UPDATE stock SET buy = NULL WHERE id = ?').bind(r.stock_id))
  ]);
  return id;
}

// Puts the products of an order into the stock, or takes them out again. "received" keeps it from happening twice.
export const receiveOrder = (env, purchase, arrived) => {
  const sum = '(SELECT SUM(qty) FROM order_items WHERE purchase_id = ?1 AND stock_id = stock.id AND received = ?2)';
  return [
    env.DB.prepare(`UPDATE stock SET qty = MAX(0, ROUND(qty ${arrived ? '+' : '-'} ${sum}, 3)), updated_at = ?3 WHERE id IN (SELECT stock_id FROM order_items WHERE purchase_id = ?1 AND received = ?2)`).bind(purchase, arrived ? 0 : 1, now()),
    ...(arrived ? [env.DB.prepare('UPDATE stock SET price = (SELECT SUM(amount) / SUM(qty) FROM order_items WHERE purchase_id = ?1 AND stock_id = stock.id) WHERE id IN (SELECT stock_id FROM order_items WHERE purchase_id = ?1 AND received = 0 AND amount > 0)').bind(purchase)] : []),
    env.DB.prepare('UPDATE order_items SET received = ? WHERE purchase_id = ?').bind(arrived ? 1 : 0, purchase)
  ];
};

export async function suppliesRoute(path, method, env, body) {
  const [area, id] = path.split('/');
  if (area === 'recipes' && !id && method === 'GET') {
    return json({ recipes: await readRecipes(env), stages: STAGES.map(key => ({ key, services: Object.keys(SERVICE_STAGES).filter(s => SERVICE_STAGES[s].includes(key)) })) });
  }
  if (area === 'recipes' && id && method === 'PUT') { await saveRecipe(env, id, body.items); return json({ ok: true }); }
  if (area === 'order' && !id && method === 'POST') return json({ id: await createOrder(env, body.items) }, 201);
  throw new HttpError(404, 'not_found');
}
