// Everything that belongs to one job: material used, costs, handover protocol, photos and warranty card.
import { HttpError, json, addDays, berlinDate, isDate, unb64url } from './util.js';
import { addStock, taxPercent } from './finance.js';
import { checkDue } from './scales.js';
import { readStock, runsOut, usualForJob } from './supplies.js';

const PHOTOS_PER_JOB = 16;
const now = () => new Date().toISOString();
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const invalid = () => new HttpError(400, 'invalid');
const whole = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
const signature = v => { if (typeof v !== 'string' || v.length < 20 || v.length > 40000 || !/^[ML\d ]+$/.test(v)) throw invalid(); return v; };

async function readJob(env, id) {
  const [job, use, protocol, photos] = await env.DB.batch([
    env.DB.prepare('SELECT j.*, c.name, c.company, c.phone, c.email, c.street, c.city FROM jobs j JOIN clients c ON c.id = j.client_id WHERE j.id = ?').bind(id),
    env.DB.prepare('SELECT * FROM job_use WHERE job_id = ? ORDER BY created_at').bind(id),
    env.DB.prepare('SELECT * FROM protocols WHERE job_id = ?').bind(id),
    env.DB.prepare('SELECT id, part FROM photos WHERE job_id = ? ORDER BY created_at').bind(id)
  ]);
  const j = job.results[0], p = protocol.results[0];
  if (!j) throw new HttpError(404, 'not_found');
  const items = JSON.parse(j.items);
  return {
    tax: await taxPercent(env), usual: j.used ? [] : await usualForJob(env, { ...j, items }),
    job: { ...j, items, warranty: JSON.parse(j.warranty || 'null') }, use: use.results, photos: photos.results, today: berlinDate(),
    protocol: { arrival: JSON.parse(p?.arrival || '{}'), arrival_at: p?.arrival_at || null, handover: JSON.parse(p?.handover || '{}'), handover_at: p?.handover_at || null }
  };
}

async function saveProtocol(env, id, body) {
  const part = body.part, d = body.data || {};
  if (!['arrival', 'handover'].includes(part)) throw invalid();
  const data = part === 'arrival' ? { km: text(d.km, 12), damage: text(d.damage, 2000), none: d.none === true } : { checked: d.checked === true, happy: d.happy === true, note: text(d.note, 2000) };
  const signed = body.sign === true;
  const j = await env.DB.prepare("SELECT j.car, j.plate, j.date, j.items, c.name, c.company, c.phone FROM jobs j JOIN clients c ON c.id = j.client_id WHERE j.id = ?").bind(id).first();
  if (!j) throw new HttpError(404, 'not_found');
  // A copy of what both saw while signing. Later changes of the job do not change the signed protocol.
  if (signed) Object.assign(data, { about: { ...j, items: JSON.parse(j.items) }, customer: signature(d.customer), provider: signature(d.provider) });
  await env.DB.prepare('INSERT OR IGNORE INTO protocols (job_id) VALUES (?)').bind(id).run();
  // The condition makes sure that a signed part stays as it was signed
  const done = await env.DB.prepare(`UPDATE protocols SET ${part} = ?, ${part}_at = ? WHERE job_id = ? AND ${part}_at IS NULL${part === 'handover' ? ' AND arrival_at IS NOT NULL' : ''}`)
    .bind(JSON.stringify(data), signed ? now() : null, id).run();
  if (!done.meta.changes) throw new HttpError(409, 'signed');
}

const photoOpen = `NOT EXISTS (SELECT 1 FROM protocols WHERE job_id = ?1 AND ((?2 = 'arrival' AND arrival_at IS NOT NULL) OR (?2 = 'handover' AND handover_at IS NOT NULL)))`;

export async function documentsRoute(path, method, env, body) {
  const [area, id] = path.split('/');
  if (area === 'job' && id && method === 'GET') return json(await readJob(env, id));
  if (area === 'job-costs' && id && method === 'PUT') {
    if (typeof body.hours !== 'number' || !(body.hours >= 0 && body.hours <= 500) || !whole(body.hall, 1000000) || !whole(body.other, 10000000)) throw invalid();
    await env.DB.prepare('UPDATE jobs SET hours = ?, hall = ?, other = ?, updated_at = ? WHERE id = ?').bind(body.hours, body.hall, body.other, now(), id).run();
    return json({ ok: true });
  }
  if (area === 'use' && !id && method === 'POST') {
    const s = await env.DB.prepare('SELECT * FROM stock WHERE id = ?').bind(String(body.stock_id)).first();
    if (!s || typeof body.qty !== 'number' || !(body.qty > 0 && body.qty <= 1000000)) throw invalid();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO job_use (id, created_at, job_id, stock_id, name, unit, qty, cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), now(), String(body.job_id), s.id, s.name, s.unit, body.qty, Math.round(body.qty * s.price)),
      addStock(env, s.id, -body.qty)
    ]);
    return json({ ok: true }, 201);
  }
  if (area === 'use' && id && method === 'PUT') {
    const u = await env.DB.prepare('SELECT u.*, s.price FROM job_use u LEFT JOIN stock s ON s.id = u.stock_id WHERE u.id = ?').bind(id).first();
    if (!u) throw new HttpError(404, 'not_found');
    if (typeof body.qty !== 'number' || !(body.qty > 0 && body.qty <= 1000000)) throw invalid();
    // The price of that day stays, unless the row had none
    await env.DB.batch([...(u.stock_id ? [addStock(env, u.stock_id, u.qty - body.qty)] : []),
      env.DB.prepare("UPDATE job_use SET qty = ?, cost = ?, source = '' WHERE id = ?").bind(body.qty, Math.round(body.qty * (u.cost ? u.cost / u.qty : u.price || 0)), id)]);
    return json({ ok: true });
  }
  if (area === 'use' && id && method === 'DELETE') {
    const u = await env.DB.prepare('SELECT stock_id, qty FROM job_use WHERE id = ?').bind(id).first();
    if (!u) throw new HttpError(404, 'not_found');
    await env.DB.batch([...(u.stock_id ? [addStock(env, u.stock_id, u.qty)] : []), env.DB.prepare('DELETE FROM job_use WHERE id = ?').bind(id)]);
    return json({ ok: true });
  }
  if (area === 'protocol' && id && method === 'PUT') {
    await saveProtocol(env, id, body);
    return json({ ok: true });
  }
  if (area === 'photos' && !id && method === 'POST') {
    const job = String(body.job_id), part = body.part;
    if (!['arrival', 'handover'].includes(part) || typeof body.data !== 'string' || !/^\/9j\/[\w+/]+=*$/.test(body.data)) throw invalid();
    const key = crypto.randomUUID();
    const done = await env.DB.prepare(`INSERT INTO photos (job_id, part, id, created_at, data) SELECT ?1, ?2, ?3, ?4, ?5 WHERE ${photoOpen} AND (SELECT COUNT(*) FROM photos WHERE job_id = ?1) < ${PHOTOS_PER_JOB}`).bind(job, part, key, now(), body.data).run();
    if (!done.meta.changes) throw new HttpError(409, 'photos_closed');
    return json({ id: key }, 201);
  }
  if (area === 'photos' && id && method === 'GET') {
    const p = await env.DB.prepare('SELECT data FROM photos WHERE id = ?').bind(id).first();
    if (!p) throw new HttpError(404, 'not_found');
    return new Response(unb64url(p.data), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });
  }
  if (area === 'photos' && id && method === 'DELETE') {
    const p = await env.DB.prepare('SELECT job_id, part FROM photos WHERE id = ?').bind(id).first();
    if (!p) throw new HttpError(404, 'not_found');
    const done = await env.DB.prepare(`DELETE FROM photos WHERE id = ?3 AND ${photoOpen}`).bind(p.job_id, p.part, id).run();
    if (!done.meta.changes) throw new HttpError(409, 'signed');
    return json({ ok: true });
  }
  if (area === 'warranty' && id && method === 'PUT') {
    const w = { product: text(body.product, 120), layers: text(body.layers, 20), date: body.date, months: body.months, km: text(body.km, 12), care: body.care || '' };
    if (!w.product || !isDate(w.date) || !whole(w.months, 120) || !w.months || (w.care && !isDate(w.care))) throw invalid();
    await env.DB.prepare('UPDATE jobs SET warranty = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(w), now(), id).run();
    return json({ ok: true });
  }
  throw new HttpError(404, 'not_found');
}

// What the owner should know this evening. One notification, because its text is stored only once.
export async function eveningNotice(env, googleBroken) {
  const tomorrow = berlinDate(1);
  const [jobs, care] = await env.DB.batch([
    env.DB.prepare(`SELECT COALESCE(NULLIF(c.company, ''), c.name) AS name, j.car, j.time FROM jobs j JOIN clients c ON c.id = j.client_id WHERE j.date = ?1 AND j.status = 'planned'
      UNION ALL SELECT name, car, '' FROM bookings WHERE date = ?1 AND status = 'confirmed' AND id NOT IN (SELECT booking_id FROM jobs WHERE booking_id IS NOT NULL) ORDER BY 3`).bind(tomorrow),
    env.DB.prepare("SELECT COALESCE(NULLIF(c.company, ''), c.name) AS name, j.car FROM jobs j JOIN clients c ON c.id = j.client_id WHERE json_extract(j.warranty, '$.care') = ?").bind(addDays(tomorrow, 6))
  ]);
  const lines = [...jobs.results.map(j => [j.time, `${j.name}, ${j.car}`].filter(Boolean).join(' ')), ...care.results.map(j => `Za tydzień przegląd powłoki: ${j.name}, ${j.car}`)];
  if (googleBroken) lines.push('Nie mogę odczytać Kalendarza Google. Połącz go ponownie w zakładce Kalendarz, inaczej klienci zobaczą zajęte dni jako wolne.');
  if (!lines.length) return null;
  return { title: jobs.results.length ? 'Jutro masz zlecenie' : !care.results.length ? 'Kalendarz Google nie działa' : 'Przypomnij klientowi o przeglądzie', body: lines.join('\n'), url: '/panel/' };
}
// Monday morning: the jobs of this week and what to buy. Always sent, so silence means that something is broken.
export async function weekNotice(env) {
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status = 'planned' AND date BETWEEN ? AND ?").bind(berlinDate(), berlinDate(6)).first();
  const stock = await readStock(env), names = stock.filter(runsOut).map(s => s.name), more = names.length - 6;
  const old = stock.filter(s => s.qty > 0 && s.use_by && s.use_by <= berlinDate(14)).map(s => s.name), check = await checkDue(env);
  return { title: 'Przegląd tygodnia', url: '/panel/#stock', body: `Zlecenia w tym tygodniu: ${n}.\n${names.length ? `Do kupienia (${names.length}): ${names.slice(0, 6).join(', ')}${more > 0 ? ` i jeszcze ${more}` : ''}` : 'Nic nie trzeba dokupić.'}${old.length ? `\nZużyj wkrótce: ${old.slice(0, 4).join(', ')}${old.length > 4 ? ` i jeszcze ${old.length - 4}` : ''}.` : ''}${check ? '\nPostaw na wadze ciężar kontrolny.' : ''}` };
}
// Photos show the car and its number plate, so they are not kept longer than two years
export const deleteOldPhotos = env => env.DB.batch(['DELETE FROM photos WHERE job_id IN', "DELETE FROM files WHERE owner = 'jobs' AND owner_id IN"].map(sql => env.DB.prepare(sql + ' (SELECT id FROM jobs WHERE date < ?)').bind(berlinDate(-730))));
