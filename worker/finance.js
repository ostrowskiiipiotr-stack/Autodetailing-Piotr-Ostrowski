// Stock, costs and profit for the owner's panel. Amounts are whole cents.
import { readStock } from './supplies.js';
import { HttpError, json, getSetting, putSetting, berlinDate, isDate } from './util.js';

const CATEGORIES = ['supplies', 'tools', 'car', 'rent', 'ads', 'insurance', 'other'];
const UNITS = ['Stk', 'ml', 'g'];
const now = () => new Date().toISOString();
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const amount = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1000000;
const invalid = () => new HttpError(400, 'invalid');
// Avoids 0.30000000000000004 after adding decimals
export const addStock = (env, id, n) => env.DB.prepare('UPDATE stock SET qty = MAX(0, ROUND(qty + ?, 3)), updated_at = ? WHERE id = ?').bind(n, now(), id);

// Share of the profit to put aside for income tax. An estimate: the real tax also depends on the salary.
export const taxPercent = env => getSetting(env, 'tax', 30);

export async function saveCost(env, id, body) {
  const c = { date: body.date, category: body.category, text: text(body.text, 200), amount: body.amount, stock: body.stock_id || null, qty: body.stock_id ? body.stock_qty : null };
  if (!isDate(c.date) || !CATEGORIES.includes(c.category) || !c.text || !Number.isInteger(c.amount) || c.amount < 1 || c.amount > 100000000 || (c.stock && (!amount(c.qty) || !c.qty))) throw invalid();
  if (c.stock && !(await env.DB.prepare('SELECT id FROM stock WHERE id = ?').bind(String(c.stock)).first())) throw invalid();
  const values = [c.date, c.category, c.text, c.amount, c.stock, c.qty, now()], steps = [];
  if (id) {
    const old = await env.DB.prepare('SELECT stock_id, stock_qty FROM costs WHERE id = ?').bind(id).first();
    if (!old) throw new HttpError(404, 'not_found');
    // An edited purchase first takes its old quantity back
    if (old.stock_id === c.stock) { if (c.stock) steps.push(addStock(env, c.stock, c.qty - old.stock_qty)); } else {
      if (old.stock_id) steps.push(addStock(env, old.stock_id, -old.stock_qty));
      if (c.stock) steps.push(addStock(env, c.stock, c.qty));
    }
    steps.push(env.DB.prepare('UPDATE costs SET date = ?, category = ?, text = ?, amount = ?, stock_id = ?, stock_qty = ?, updated_at = ? WHERE id = ?').bind(...values, id));
  } else {
    id = crypto.randomUUID();
    if (c.stock) steps.push(addStock(env, c.stock, c.qty));
    steps.push(env.DB.prepare('INSERT INTO costs (date, category, text, amount, stock_id, stock_qty, updated_at, id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(...values, id, now()));
  }
  // The last purchase sets the price of one unit, which prices the material of a job
  if (c.stock) steps.push(env.DB.prepare('UPDATE stock SET price = ? WHERE id = ?').bind(c.amount / c.qty, c.stock));
  await env.DB.batch(steps);
  return id;
}

// Income counts on the day it was paid, costs on their date (cash basis, as in a German EÜR)
async function finance(env, year) {
  const from = year + '-01-01', to = year + '-12-31';
  const [income, costs, open, first] = await env.DB.batch([
    env.DB.prepare("SELECT id, number, paid_at AS date, paid_how, total, data FROM invoices WHERE kind = 'invoice' AND cancelled_by IS NULL AND paid_at BETWEEN ? AND ? ORDER BY paid_at, seq").bind(from, to),
    env.DB.prepare('SELECT c.*, p.id AS purchase_id FROM costs c LEFT JOIN purchases p ON p.cost_id = c.id WHERE c.date BETWEEN ? AND ? ORDER BY c.date DESC, c.created_at DESC').bind(from, to),
    env.DB.prepare("SELECT COALESCE(SUM(total), 0) AS total, COUNT(*) AS n FROM invoices WHERE kind = 'invoice' AND cancelled_by IS NULL AND paid_at IS NULL"),
    env.DB.prepare("SELECT MIN(d) AS d FROM (SELECT MIN(date) AS d FROM costs UNION ALL SELECT MIN(paid_at) FROM invoices)")
  ]);
  const thisYear = Number(berlinDate().slice(0, 4));
  return {
    tax: await taxPercent(env),
    income: income.results.map(({ data, ...i }) => { const { client } = JSON.parse(data); return { ...i, client: client.company || client.name }; }),
    costs: costs.results, open: open.results[0], today: berlinDate(),
    years: Array.from({ length: thisYear - Math.min(thisYear, Number((first.results[0].d || String(thisYear)).slice(0, 4))) + 1 }, (_, i) => thisYear - i)
  };
}

export async function financeRoute(path, method, env, body) {
  const [area, id, action] = path.split('/');
  if (area === 'finance' && method === 'GET' && /^20\d\d$/.test(id)) return json(await finance(env, id));
  if (area === 'tax' && method === 'PUT') {
    if (!Number.isInteger(body.percent) || body.percent < 0 || body.percent > 60) throw invalid();
    await putSetting(env, 'tax', body.percent);
    return json({ ok: true });
  }
  if (area === 'costs') {
    if (!id && method === 'POST') return json({ id: await saveCost(env, null, body) }, 201);
    if (id && method === 'PUT') return json({ id: await saveCost(env, id, body) });
    if (id && method === 'DELETE') {
      const old = await env.DB.prepare('SELECT stock_id, stock_qty FROM costs WHERE id = ?').bind(id).first();
      if (!old) throw new HttpError(404, 'not_found');
      await env.DB.batch([...(old.stock_id ? [addStock(env, old.stock_id, -old.stock_qty)] : []), env.DB.prepare('DELETE FROM costs WHERE id = ?').bind(id)]);
      return json({ ok: true });
    }
  }
  if (area === 'stock') {
    if (!id && method === 'GET') return json({ stock: await readStock(env) });
    if (id && action === 'use' && method === 'POST') {
      if (!amount(Math.abs(body.change))) throw invalid();
      await addStock(env, id, body.change).run();
      return json({ ok: true });
    }
    // A new package was opened today
    if (id && action === 'open' && method === 'POST') {
      await env.DB.prepare('UPDATE stock SET opened = ?, updated_at = ? WHERE id = ?').bind(berlinDate(), now(), id).run();
      return json({ ok: true });
    }
    // Packages for the next order. null leaves it to the app.
    if (id && action === 'buy' && method === 'POST') {
      if (body.packs !== null && !(Number.isInteger(body.packs) && body.packs >= 0 && body.packs <= 99)) throw invalid();
      await env.DB.prepare('UPDATE stock SET buy = ? WHERE id = ?').bind(body.packs, id).run();
      return json({ ok: true });
    }
    if ((!id && method === 'POST') || (id && !action && method === 'PUT')) {
      const link = text(body.link, 300);
      if (link && !/^https:\/\/\S+$/.test(link)) throw new HttpError(400, 'bad_link');
      const s = [text(body.name, 80), body.unit, body.qty, body.min_qty, text(body.note, 300), body.price ?? 0, body.remind === false ? 0 : 1, body.pack, link, text(body.code, 40), text(body.place, 40), body.opened || null, body.keep_months ?? 0, now()];
      if (!s[0] || !UNITS.includes(s[1]) || !amount(s[2]) || !amount(s[3]) || typeof s[5] !== 'number' || !(s[5] >= 0 && s[5] <= 10000000) || !amount(s[7]) || !s[7] || (s[11] && !isDate(s[11])) || !Number.isInteger(s[12]) || s[12] < 0 || s[12] > 120) throw invalid();
      const key = id || crypto.randomUUID();
      if (id) await env.DB.prepare('UPDATE stock SET name = ?, unit = ?, qty = ?, min_qty = ?, note = ?, price = ?, remind = ?, pack = ?, link = ?, code = ?, place = ?, opened = ?, keep_months = ?, updated_at = ? WHERE id = ?').bind(...s, key).run();
      else await env.DB.prepare('INSERT INTO stock (name, unit, qty, min_qty, note, price, remind, pack, link, code, place, opened, keep_months, updated_at, id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(...s, key, now()).run();
      return json({ id: key }, id ? 200 : 201);
    }
    if (id && method === 'DELETE') {
      await env.DB.batch([env.DB.prepare('UPDATE costs SET stock_id = NULL, stock_qty = NULL WHERE stock_id = ?').bind(id), env.DB.prepare('DELETE FROM stock WHERE id = ?').bind(id)]);
      return json({ ok: true });
    }
  }
  throw new HttpError(404, 'not_found');
}
