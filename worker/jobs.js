// Clients, jobs and invoices for the owner's panel. Amounts are whole cents.
import { taxPercent } from './finance.js';
import { takeUsual } from './supplies.js';
import { HttpError, json, berlinDate, getSetting, isDate, putSetting } from './util.js';

// Item texts end up on the German invoice
const SERVICES = {
  interior: 'Innenreinigung', exterior: 'Außenpflege', full: 'Komplettaufbereitung', ceramic: 'Keramikversiegelung', ceramicplus: 'Keramikversiegelung mit One-Step-Politur',
  onestep: 'One-Step-Politur', twostage: 'Zweistufige Politur', multistage: 'Mehrstufige Politur', complete: 'Politur, Keramikversiegelung und Innenreinigung'
};
const SELLER = { name: 'Piotr Rafał Ostrowski', company: 'Piotr Ostrowski Auto Detailing', street: 'Am Hühnerbruch 33', city: '21354 Bleckede', phone: '+49 176 4152 8287', email: 'ostrowski.autodetailing@gmail.com' };
const CLIENT = { name: 80, company: 80, street: 80, city: 80, phone: 30, email: 120, note: 500 };
const INVOICE_SETTINGS = { taxNumber: '', bankName: '', iban: '', firstNumber: 1, firstYear: 0, payDays: 14 };

const now = () => new Date().toISOString();
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const invalid = () => new HttpError(400, 'invalid');
const digits = s => s.replace(/\D/g, '').replace(/^00/, '').replace(/^0/, '49');

function readClient(body) {
  const c = Object.fromEntries(Object.entries(CLIENT).map(([k, max]) => [k, text(body?.[k], max)]));
  if (!c.name && !c.company) throw invalid();
  return c;
}
function readItems(items) {
  if (!Array.isArray(items) || items.length > 30) throw invalid();
  return items.map(i => {
    const item = { text: text(i?.text, 200), qty: i?.qty, price: i?.price };
    if (!item.text || !Number.isInteger(item.qty) || item.qty < 1 || item.qty > 999 || !Number.isInteger(item.price) || Math.abs(item.price) > 10000000) throw invalid();
    return item;
  });
}
const sum = items => items.reduce((n, i) => n + i.qty * i.price, 0);

const insertClient = (env, id, c) => env.DB.prepare(`INSERT INTO clients (id, created_at, updated_at, ${Object.keys(CLIENT)}) VALUES (?, ?, ?, ${Object.keys(CLIENT).map(() => '?')})`)
  .bind(id, now(), now(), ...Object.keys(CLIENT).map(k => c[k]));

async function jobFromBooking(env, bookingId) {
  const known = await env.DB.prepare('SELECT id FROM jobs WHERE booking_id = ?').bind(bookingId).first();
  if (known) return known.id;
  const b = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(bookingId).first();
  if (!b) throw new HttpError(404, 'not_found');
  const { results } = await env.DB.prepare("SELECT id, phone FROM clients WHERE phone != ''").all();
  let client = results.find(c => digits(c.phone) === digits(b.phone))?.id;
  const id = crypto.randomUUID(), steps = [];
  if (!client) {
    client = crypto.randomUUID();
    steps.push(insertClient(env, client, { ...Object.fromEntries(Object.keys(CLIENT).map(k => [k, ''])), name: b.name, phone: b.phone, email: b.email }));
  }
  steps.push(env.DB.prepare('INSERT INTO jobs (id, created_at, updated_at, client_id, booking_id, date, days, share, size, car, items, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, now(), now(), client, b.id, b.date, b.days, b.share, b.size, b.car, JSON.stringify([{ text: SERVICES[b.service], qty: 1, price: 0 }]), b.note));
  await env.DB.batch(steps);
  return id;
}

async function saveJob(env, id, body) {
  const j = { client: text(body.client_id, 36), date: body.date, car: text(body.car, 80), plate: text(body.plate, 20), items: readItems(body.items), note: text(body.note, 1000), days: Number.isInteger(body.days) && body.days >= 1 && body.days <= 31 ? body.days : 1, share: body.share > 0 && body.share < 1 ? body.share : 1, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(body.time) ? body.time : '', status: body.status ?? 'planned', size: [0, 1, 2, 3].includes(body.size) ? body.size : 1 };
  if (!isDate(j.date) || !j.car || !['planned', 'done'].includes(j.status)) throw invalid();
  if (!(await env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(j.client).first())) throw invalid();
  const values = [j.client, j.date, j.car, j.plate, JSON.stringify(j.items), j.note, j.time, j.days, j.days > 1 ? 1 : j.share, j.size, j.status, now()];
  if (!id) {
    id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO jobs (client_id, date, car, plate, items, note, time, days, share, size, status, updated_at, id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(...values, id, now()).run();
    if (j.status === 'done') await takeUsual(env, id);
    return id;
  }
  const old = await env.DB.prepare('SELECT booking_id FROM jobs WHERE id = ?').bind(id).first();
  if (!old) throw new HttpError(404, 'not_found');
  await env.DB.batch([
    env.DB.prepare('UPDATE jobs SET client_id = ?, date = ?, car = ?, plate = ?, items = ?, note = ?, time = ?, days = ?, share = ?, size = ?, status = ?, updated_at = ? WHERE id = ?').bind(...values, id),
    env.DB.prepare("UPDATE bookings SET status = ?, updated_at = ? WHERE id = ? AND status IN ('confirmed', 'done')").bind(j.status === 'done' ? 'done' : 'confirmed', now(), old.booking_id)
  ]);
  if (j.status === 'done') await takeUsual(env, id);
  return id;
}

// The owner can continue the numbers of older paper invoices, only in the year in which that was set
const firstOf = settings => (settings.firstYear === Number(berlinDate().slice(0, 4)) ? settings.firstNumber : 1);

// Takes the next number of the year inside the insert, so numbers have no gaps and no doubles
const insertInvoice = (env, inv, first) => env.DB.prepare(`INSERT INTO invoices (id, created_at, year, seq, number, kind, job_id, date, total, data)
  SELECT ?1, ?2, ?3, n, printf('%d-%03d', ?3, n), ?4, ?5, ?6, ?7, ?8 FROM (SELECT COALESCE(MAX(seq) + 1, ?9) AS n FROM invoices WHERE year = ?3)`)
  .bind(inv.id, now(), Number(inv.date.slice(0, 4)), inv.kind, inv.job, inv.date, inv.total, JSON.stringify(inv.data), first);

async function createInvoice(env, jobId) {
  const settings = { ...INVOICE_SETTINGS, ...(await getSetting(env, 'invoice', {})) };
  if (!settings.taxNumber) throw new HttpError(409, 'no_tax_number');
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(String(jobId)).first();
  if (!job) throw new HttpError(404, 'not_found');
  const open = await env.DB.prepare("SELECT id FROM invoices WHERE job_id = ? AND kind = 'invoice' AND cancelled_by IS NULL").bind(job.id).first();
  if (open) return open.id;
  const c = await env.DB.prepare('SELECT name, company, street, city FROM clients WHERE id = ?').bind(job.client_id).first();
  const items = JSON.parse(job.items), total = sum(items);
  if (!items.length || total <= 0 || items.some(i => i.price === 0)) throw new HttpError(409, 'no_price');
  // Up to 250 € an invoice is valid without the customer's address (§ 33 UStDV)
  if (total > 25000 && (!c.street || !c.city)) throw new HttpError(409, 'no_address');
  const { taxNumber, bankName, iban, payDays } = settings;
  const id = crypto.randomUUID();
  await insertInvoice(env, { id, kind: 'invoice', job: job.id, date: berlinDate(), total, data: { seller: { ...SELLER, taxNumber, bankName, iban }, payDays, client: c, items, car: job.car, plate: job.plate, serviceDate: job.date } }, firstOf(settings)).run();
  return id;
}

async function cancelInvoice(env, id) {
  const old = await env.DB.prepare("SELECT * FROM invoices WHERE id = ? AND kind = 'invoice'").bind(id).first();
  if (!old) throw new HttpError(404, 'not_found');
  if (old.cancelled_by) return old.cancelled_by;
  const data = JSON.parse(old.data), storno = crypto.randomUUID();
  data.cancels = { number: old.number, date: old.date };
  data.items = data.items.map(i => ({ ...i, price: -i.price }));
  await env.DB.batch([
    insertInvoice(env, { id: storno, kind: 'storno', job: old.job_id, date: berlinDate(), total: -old.total, data }, firstOf({ ...INVOICE_SETTINGS, ...(await getSetting(env, 'invoice', {})) })),
    env.DB.prepare('UPDATE invoices SET cancelled_by = ? WHERE id = ?').bind(storno, id)
  ]);
  return storno;
}

export async function jobsRoute(path, method, env, body) {
  const [area, id, action] = path.split('/');
  if (area === 'clients') {
    if (!id && method === 'GET') {
      const { results } = await env.DB.prepare(`SELECT c.*, COUNT(j.id) AS jobs, MAX(j.date) AS last_date, COUNT(i.id) AS paid,
        COALESCE(SUM(j.items LIKE '%"Stammkundenrabatt 20 \\%"%' ESCAPE '\\'), 0) AS rewards
        FROM clients c LEFT JOIN jobs j ON j.client_id = c.id LEFT JOIN invoices i ON i.job_id = j.id AND i.kind = 'invoice' AND i.cancelled_by IS NULL AND i.paid_at IS NOT NULL
        GROUP BY c.id ORDER BY c.name COLLATE NOCASE`).all();
      return json({ clients: results });
    }
    if (!id && method === 'POST') {
      const fresh = crypto.randomUUID();
      await insertClient(env, fresh, readClient(body)).run();
      return json({ id: fresh }, 201);
    }
    if (id && method === 'PUT') {
      const c = readClient(body);
      const done = await env.DB.prepare(`UPDATE clients SET ${Object.keys(CLIENT).map(k => k + ' = ?')}, updated_at = ? WHERE id = ?`).bind(...Object.keys(CLIENT).map(k => c[k]), now(), id).run();
      if (!done.meta.changes) throw new HttpError(404, 'not_found');
      return json({ id });
    }
    if (id && method === 'DELETE') {
      const done = await env.DB.prepare('DELETE FROM clients WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM jobs WHERE client_id = ?1)').bind(id).run();
      if (!done.meta.changes) throw new HttpError(409, 'has_jobs');
      return json({ ok: true });
    }
  }
  if (area === 'jobs') {
    if (!id && method === 'GET') {
      const { results } = await env.DB.prepare(`SELECT j.*, c.name AS client_name, c.company AS client_company, c.phone, i.id AS invoice_id, i.number AS invoice_number, i.total AS invoice_total, i.paid_at,
        (SELECT COALESCE(SUM(cost), 0) FROM job_use WHERE job_id = j.id) AS material
        FROM jobs j JOIN clients c ON c.id = j.client_id LEFT JOIN invoices i ON i.job_id = j.id AND i.kind = 'invoice' AND i.cancelled_by IS NULL ORDER BY j.date DESC, j.created_at DESC LIMIT 500`).all();
      return json({ jobs: results.map(j => ({ ...j, items: JSON.parse(j.items), warranty: !!j.warranty })), tax: await taxPercent(env), today: berlinDate() });
    }
    if (!id && method === 'POST') return json({ id: body.booking_id ? await jobFromBooking(env, String(body.booking_id)) : await saveJob(env, null, body) }, 201);
    if (id && method === 'PUT') return json({ id: await saveJob(env, id, body) });
    if (id && method === 'DELETE') {
      const done = await env.DB.prepare('DELETE FROM jobs WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM invoices WHERE job_id = ?1)').bind(id).run();
      if (!done.meta.changes) throw new HttpError(409, 'has_invoice');
      return json({ ok: true });
    }
  }
  if (area === 'invoices') {
    if (!id && method === 'GET') {
      const { results } = await env.DB.prepare('SELECT id, number, kind, date, total, cancelled_by, paid_at, data FROM invoices ORDER BY year DESC, seq DESC LIMIT 500').all();
      return json({ invoices: results.map(({ data, ...i }) => { const { client } = JSON.parse(data); return { ...i, client: client.company || client.name }; }) });
    }
    if (!id && method === 'POST') return json({ id: await createInvoice(env, body.job_id) }, 201);
    if (id && action === 'cancel' && method === 'POST') return json({ id: await cancelInvoice(env, id) }, 201);
    if (id && !action && method === 'GET') {
      const i = await env.DB.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first();
      if (!i) throw new HttpError(404, 'not_found');
      return json({ ...i, data: JSON.parse(i.data) });
    }
    if (id && !action && method === 'PATCH') {
      const how = body.paid_how ?? null;
      if (![null, 'cash', 'transfer'].includes(how)) throw invalid();
      await env.DB.prepare("UPDATE invoices SET paid_at = ?, paid_how = ? WHERE id = ? AND kind = 'invoice'").bind(how ? berlinDate() : null, how, id).run();
      return json({ ok: true });
    }
  }
  if (area === 'invoice-settings') {
    if (method === 'GET') return json({ ...INVOICE_SETTINGS, ...(await getSetting(env, 'invoice', {})) });
    if (method === 'PUT') {
      const s = { taxNumber: text(body.taxNumber, 30), bankName: text(body.bankName, 60), iban: text(body.iban, 42).toUpperCase(), firstNumber: body.firstNumber, payDays: body.payDays, firstYear: Number(berlinDate().slice(0, 4)) };
      if (!Number.isInteger(s.firstNumber) || s.firstNumber < 1 || s.firstNumber > 9999 || !Number.isInteger(s.payDays) || s.payDays < 0 || s.payDays > 90) throw invalid();
      await putSetting(env, 'invoice', s);
      return json({ ok: true });
    }
  }
  throw new HttpError(404, 'not_found');
}
