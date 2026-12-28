// Register of tools, receipts and orders, and the photos and PDF files of every record. Amounts are whole cents.
import { HttpError, json, isDate, unb64url } from './util.js';
import { saveCost } from './finance.js';
import { itemQty, packSize, receiveOrder } from './supplies.js';

// Tables whose records can have files
const OWNERS = ['tools', 'purchases', 'stock', 'costs', 'jobs'];
const FILES_PER_RECORD = 20;
// The start of the base64 text shows what the file really is
const TYPES = [['image/jpeg', '/9j/'], ['application/pdf', 'JVBERi0']];
const now = () => new Date().toISOString();
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const cents = v => Number.isInteger(v) && v >= 0 && v <= 100000000;
const invalid = () => new HttpError(400, 'invalid');
const dateOrNull = v => { if (!v) return null; if (!isDate(v)) throw invalid(); return v; };

async function save(env, table, id, record) {
  const names = Object.keys(record), values = Object.values(record);
  if (id) {
    const done = await env.DB.prepare(`UPDATE ${table} SET ${names.map(n => n + ' = ?')}, updated_at = ? WHERE id = ?`).bind(...values, now(), id).run();
    if (!done.meta.changes) throw new HttpError(404, 'not_found');
    return json({ id });
  }
  const fresh = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO ${table} (id, created_at, updated_at, ${names}) VALUES (?, ?, ?, ${names.map(() => '?')})`).bind(fresh, now(), now(), ...values).run();
  return json({ id: fresh }, 201);
}

async function saveTool(env, id, body) {
  const t = {
    name: text(body.name, 80), brand: text(body.brand, 80), serial: text(body.serial, 80), date: dateOrNull(body.date), price: body.price, shop: text(body.shop, 80),
    warranty: dateOrNull(body.warranty), status: body.status, note: text(body.note, 500), purchase_id: body.purchase_id || null
  };
  if (!t.name || !cents(t.price) || !['used', 'repair', 'gone'].includes(t.status)) throw invalid();
  if (t.purchase_id && !(await env.DB.prepare('SELECT id FROM purchases WHERE id = ?').bind(String(t.purchase_id)).first())) throw invalid();
  return save(env, 'tools', id, t);
}

// Products of an order that the stock does not know yet: the owner picks one or adds it as new
async function linkItems(env, purchase, links) {
  for (const link of links.slice(0, 60)) {
    const item = await env.DB.prepare('SELECT * FROM order_items WHERE id = ? AND purchase_id = ? AND stock_id IS NULL').bind(String(link?.item), purchase).first();
    if (!item) continue;
    const size = packSize(item.name), fresh = { id: crypto.randomUUID(), unit: size?.unit || 'Stk', pack: size?.size || 1 };
    const s = link.stock_id === 'new' ? fresh : await env.DB.prepare('SELECT id, unit, pack FROM stock WHERE id = ?').bind(String(link.stock_id)).first();
    if (!s) throw invalid();
    await env.DB.batch([
      ...(s === fresh ? [env.DB.prepare('INSERT INTO stock (id, created_at, updated_at, name, unit, qty, min_qty, note, price, pack, remind) VALUES (?1, ?2, ?2, ?3, ?4, 0, 0, \'\', 0, ?5, 0)').bind(s.id, now(), item.name.slice(0, 80), s.unit, s.pack)] : []),
      // "received" starts again, so a delivered order still puts this product into the stock
      env.DB.prepare('UPDATE order_items SET stock_id = ?, qty = ?, received = 0 WHERE id = ?').bind(s.id, itemQty(item.name, item.packs, s), item.id)
    ]);
  }
}

async function savePurchase(env, id, body) {
  const p = { kind: body.kind, date: body.date, shop: text(body.shop, 80), text: text(body.text, 200), number: text(body.number, 60), amount: body.amount, delivered: body.delivered === true ? 1 : 0, note: text(body.note, 500) };
  if (!['receipt', 'order', 'other'].includes(p.kind) || !isDate(p.date) || !p.shop || !cents(p.amount)) throw invalid();
  const old = id ? await env.DB.prepare('SELECT cost_id, status FROM purchases WHERE id = ?').bind(id).first() : { cost_id: null };
  if (!old) throw new HttpError(404, 'not_found');
  // An order that the owner counts as a cost is paid, whatever the shop wrote last
  if (body.category && old.status === 'unpaid') p.status = 'paid';
  // The category says that the amount counts as a cost
  p.cost_id = body.category ? await saveCost(env, old.cost_id, { date: p.date, category: body.category, text: [p.shop, p.text].filter(Boolean).join(': '), amount: p.amount }) : null;
  const saved = await save(env, 'purchases', id, p);
  if (id && Array.isArray(body.links)) await linkItems(env, id, body.links);
  if (id) await env.DB.batch(receiveOrder(env, id, !!p.delivered));
  if (old.cost_id && !p.cost_id) await env.DB.prepare('DELETE FROM costs WHERE id = ?').bind(old.cost_id).run();
  return saved;
}

async function addFile(env, body) {
  const { owner, data } = body, type = TYPES.find(([, start]) => typeof data === 'string' && data.startsWith(start))?.[0];
  if (!OWNERS.includes(owner) || !type || !/^[\w+/]+=*$/.test(data)) throw invalid();
  const id = crypto.randomUUID();
  const done = await env.DB.prepare(`INSERT INTO files (id, created_at, owner, owner_id, type, name, data) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
    WHERE EXISTS (SELECT 1 FROM ${owner} WHERE id = ?4) AND (SELECT COUNT(*) FROM files WHERE owner = ?3 AND owner_id = ?4) < ${FILES_PER_RECORD}`)
    .bind(id, now(), owner, String(body.owner_id), type, text(body.name, 120), data).run();
  if (!done.meta.changes) throw new HttpError(409, 'files_full');
  return json({ id }, 201);
}

export async function purchasesRoute(path, method, env, body) {
  const [area, id] = path.split('/');
  if (area === 'files' && id && method === 'GET') {
    if (!OWNERS.includes(id)) throw new HttpError(404, 'not_found');
    const { results, meta } = await env.DB.prepare('SELECT id, owner_id, type, name FROM files WHERE owner = ? ORDER BY created_at').bind(id).all();
    return json({ files: results, size: meta.size_after });
  }
  if (area === 'files' && !id && method === 'POST') return addFile(env, body);
  if (area === 'file' && id && method === 'GET') {
    const f = await env.DB.prepare('SELECT type, name, data FROM files WHERE id = ?').bind(id).first();
    if (!f) throw new HttpError(404, 'not_found');
    return new Response(unb64url(f.data), { headers: { 'content-type': f.type, 'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.name || 'plik').replace(/['()*]/g, '')}`, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });
  }
  if (area === 'file' && id && method === 'DELETE') {
    await env.DB.prepare('DELETE FROM files WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }
  if (area === 'tools') {
    if (!id && method === 'GET') return json({ tools: (await env.DB.prepare("SELECT * FROM tools ORDER BY status = 'gone', name COLLATE NOCASE").all()).results });
    if ((!id && method === 'POST') || (id && method === 'PUT')) return saveTool(env, id, body);
    if (id && method === 'DELETE') {
      await env.DB.prepare('DELETE FROM tools WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }
  if (area === 'purchases') {
    if (!id && method === 'GET') {
      const [list, items] = await env.DB.batch([
        env.DB.prepare('SELECT p.*, c.category FROM purchases p LEFT JOIN costs c ON c.id = p.cost_id ORDER BY p.date DESC, p.created_at DESC'),
        env.DB.prepare('SELECT i.id, i.purchase_id, i.stock_id, i.name, i.packs, i.qty, i.amount, s.unit FROM order_items i LEFT JOIN stock s ON s.id = i.stock_id ORDER BY i.rowid')
      ]);
      const of = Map.groupBy(items.results, i => i.purchase_id);
      return json({ purchases: list.results.map(p => ({ ...p, items: of.get(p.id) || [] })) });
    }
    if ((!id && method === 'POST') || (id && method === 'PUT')) return savePurchase(env, id, body);
    if (id && method === 'DELETE') {
      await env.DB.batch([env.DB.prepare('DELETE FROM costs WHERE id = (SELECT cost_id FROM purchases WHERE id = ?)').bind(id), env.DB.prepare('DELETE FROM purchases WHERE id = ?').bind(id)]);
      return json({ ok: true });
    }
  }
  throw new HttpError(404, 'not_found');
}
