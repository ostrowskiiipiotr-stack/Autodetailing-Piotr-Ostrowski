// Reads the e-mails of the shop "Detailing House" that the owner's mailbox forwards, and keeps the orders up to date.
// The secret address and the senders allowed to forward are in the setting "order_mail": { address, senders }.
import PostalMime from 'postal-mime';
import { HttpError, addDays, berlinDate, getSetting, isDate, json, putSetting } from './util.js';
import { saveCost } from './finance.js';
import { notifyOwner } from './push.js';
import { SHOP, insertItem, itemQty } from './supplies.js';

const SHOP_SENDERS = ['kontakt@detailing-house.pl', 'biuro@detailing-house.pl'];
const GMAIL = 'forwarding-noreply@google.com';
const MAX_MAIL = 5000000, MAX_PDF = 1900000; // Bytes of the e-mail, base64 characters of the PDF (a D1 row holds 2 MB)
const FALLBACK_RATE = 4.4; // zł for one euro, only if the central bank does not answer
const now = () => new Date().toISOString();

/* Reading the text */
const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", oacute: 'ó', Oacute: 'Ó' };
const plain = html => html.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ')
  .replace(/&(?:#(\d{1,6})|#x([\da-f]{1,5})|(\w+));/gi, (all, dec, hex, name) => (name ? ENTITIES[name] ?? all : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16))))
  .replace(/\s+/g, ' ').trim();
// "1 234,56 zł" as whole grosze
const zloty = s => { const m = /(\d[\d ]*),(\d\d) ?zł/.exec(s); return m ? Number(m[1].replace(/ /g, '') + m[2]) : 0; };

export function readOrder(html) {
  const text = plain(html), after = label => text.split(label)[1]?.slice(0, 60) || '';
  const items = html.split(/<tr\b/i).slice(1).map(row => row.split(/<\/tr/i)[0].split(/<td\b/i).slice(1).map(cell => plain('<td' + cell)))
    .filter(c => c.length === 4 && /^\d+$/.test(c[0]) && /^\d+ /.test(c[2]) && /zł$/.test(c[3]))
    .map(c => ({ full: c[1], name: c[1].split(' - ')[0].trim().slice(0, 120), packs: Math.min(999, parseInt(c[2], 10)) || 1, price: zloty(c[3]) }));
  const state = after('Aktualny status zamówienia:'), paid = zloty(after('Wpłacono kwotę w wysokości:'));
  return {
    number: /(?:Przyjęto zamówienie|Zmiany w zamówieniu|Numer zamówienia:?) (\d{3,10})/.exec(text)?.[1], date: /Data zamówienia: ?(\d{4}-\d\d-\d\d)/.exec(text)?.[1],
    items, total: zloty(after('Do zapłaty:')), paid,
    status: /anulowan/i.test(state) ? 'cancelled' : paid ? 'paid' : /oczekuje na wpłat/i.test(state) ? 'unpaid' : ''
  };
}

/* Money: the shop counts in zł, the panel in euro */
async function rateOn(date) {
  try {
    const res = await fetch(`https://api.nbp.pl/api/exchangerates/rates/a/eur/${addDays(date, -10)}/${date}/?format=json`, { signal: AbortSignal.timeout(5000) });
    const last = (await res.json()).rates.at(-1);
    if (last.mid > 1) return { rate: last.mid, official: true };
  } catch (e) { console.error('no exchange rate', e.message); }
  return { rate: FALLBACK_RATE, official: false };
}
const toEuro = (grosze, { rate }) => Math.round(grosze / rate);
const showZl = n => (n / 100).toFixed(2).replace('.', ',') + ' zł';

/* Orders */
// The same product with another size or description counts as the same. Similar names do not, the owner decides once.
const core = name => name.split(' - ')[0].toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/\p{M}/gu, '').replace(/new formula|\d+(?:[.,]\d+)?\s*(?:ml|l|kg|g)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

async function matchItems(env, items) {
  const [stock, before] = await env.DB.batch([
    env.DB.prepare('SELECT id, name, unit, pack FROM stock'),
    env.DB.prepare('SELECT i.name, i.stock_id FROM order_items i WHERE i.stock_id IS NOT NULL ORDER BY i.rowid')
  ]);
  const byId = new Map(stock.results.map(s => [s.id, s])), byName = new Map(stock.results.map(s => [core(s.name), s]));
  // What the owner chose for this product last time comes first
  const chosen = new Map(before.results.map(i => [i.name, byId.get(i.stock_id)]));
  return items.map(i => {
    const s = chosen.get(i.name) || byName.get(core(i.name));
    return { stock_id: s?.id || null, name: i.name, packs: i.packs, qty: s ? itemQty(i.name, i.packs, s) : i.packs, price: i.price };
  });
}

// The order with this number. The first e-mail about it takes over the entry that the owner made with "Zamówione, zapisz".
async function findOrder(env, number, date) {
  const known = () => env.DB.prepare("SELECT * FROM purchases WHERE kind = 'order' AND shop = ? AND number = ?").bind(SHOP, number).first();
  const old = await known();
  if (old) return old;
  const mine = await env.DB.prepare("SELECT id FROM purchases WHERE kind = 'order' AND shop = ? AND number = '' AND status = '' AND delivered = 0 AND date BETWEEN ? AND ? ORDER BY created_at DESC").bind(SHOP, addDays(date, -3), addDays(date, 3)).first();
  if (mine) await env.DB.prepare('UPDATE purchases SET number = ?, updated_at = ? WHERE id = ?').bind(number, now(), mine.id).run();
  // One statement, so that two e-mails at the same time do not make two orders
  else await env.DB.prepare("INSERT INTO purchases (id, created_at, updated_at, kind, date, shop, number) SELECT ?1, ?2, ?2, 'order', ?3, ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM purchases WHERE kind = 'order' AND shop = ?4 AND number = ?5)")
    .bind(crypto.randomUUID(), now(), date, SHOP, number).run();
  return known();
}

async function saveOrder(env, mail) {
  const day = mail.date && isDate(mail.date) ? mail.date : null, order = await findOrder(env, mail.number, day || berlinDate());
  const date = day || order.date, rate = await rateOn(date), steps = [], set = {};
  // Delivered products are in the stock already, so their list stays as it is
  if (mail.items.length && !order.delivered) {
    const items = await matchItems(env, mail.items);
    steps.push(env.DB.prepare('DELETE FROM order_items WHERE purchase_id = ?').bind(order.id), ...items.map(i => insertItem(env, order.id, { ...i, amount: toEuro(i.price, rate) })));
    set.text = items.map(i => (i.packs > 1 ? i.packs + ' × ' : '') + i.name).join(', ').slice(0, 200);
    set.date = date;
  }
  // The payment is known for good. A late or repeated first e-mail does not take it back.
  const status = order.status === 'paid' && mail.status !== 'cancelled' ? 'paid' : mail.status || order.status, zl = mail.paid || (order.status === 'paid' ? 0 : mail.total);
  set.status = status;
  if (zl && !order.cost_id) {
    set.amount = toEuro(zl, rate);
    const line = `W sklepie: ${showZl(zl)}, kurs ${rate.rate.toFixed(4).replace('.', ',')}${rate.official ? ' (NBP)' : ' (przybliżony, NBP nie odpowiedział)'}.`;
    set.note = [line, ...order.note.split('\n').filter(l => l && !l.startsWith('W sklepie: '))].join('\n').slice(0, 500);
  }
  const names = Object.keys(set);
  steps.push(env.DB.prepare(`UPDATE purchases SET ${names.map(n => n + ' = ?')}, updated_at = ? WHERE id = ?`).bind(...Object.values(set), now(), order.id));
  await env.DB.batch(steps);

  const fresh = await env.DB.prepare('SELECT p.*, (SELECT COUNT(*) FROM order_items WHERE purchase_id = p.id) AS n, (SELECT COUNT(*) FROM order_items WHERE purchase_id = p.id AND stock_id IS NULL) AS open FROM purchases p WHERE id = ?').bind(order.id).first();
  if (status === 'paid' && order.status !== 'paid') {
    // Only a paid order counts as a cost, and only once
    if (!fresh.cost_id && fresh.amount) {
      const cost = await saveCost(env, null, { date: fresh.date, category: 'supplies', text: [SHOP, fresh.text || 'zamówienie ' + fresh.number].join(': '), amount: fresh.amount });
      await env.DB.prepare('UPDATE purchases SET cost_id = ? WHERE id = ?').bind(cost, order.id).run();
    }
    await env.DB.prepare('UPDATE stock SET buy = NULL WHERE id IN (SELECT stock_id FROM order_items WHERE purchase_id = ?)').bind(order.id).run();
    const lines = [`Opłacone, ${(fresh.amount / 100).toFixed(2).replace('.', ',')} €. Produkty: ${fresh.n}.`, fresh.open && `Do przypisania w magazynie: ${fresh.open}.`];
    await notifyOwner(env, { title: `Zamówienie ${fresh.number} zapisane`, body: lines.filter(Boolean).join('\n'), url: '/panel/#purchases' });
  }
  if (status === 'cancelled' && order.status !== 'cancelled') {
    await notifyOwner(env, { title: `Zamówienie ${fresh.number} anulowane`, body: fresh.cost_id ? 'Jest policzone jako koszt. Gdy dostaniesz zwrot, odznacz to w Zakupach.' : 'Sklep anulował zamówienie.', url: '/panel/#purchases' });
  }
}

// The receipt comes a day later and does not name the order, so it goes to the newest order without one that is not known to be unpaid
async function saveReceipt(env, number, data) {
  if (data.length > MAX_PDF) { console.error('receipt too large', data.length); return; }
  const name = number.replace(/\//g, '-') + '.pdf';
  if (await env.DB.prepare("SELECT 1 FROM files WHERE owner = 'purchases' AND name = ?").bind(name).first()) return;
  let id = (await env.DB.prepare(`SELECT id FROM purchases p WHERE kind = 'order' AND shop = ? AND status IN ('', 'paid') AND date >= ?
    AND NOT EXISTS (SELECT 1 FROM files WHERE owner = 'purchases' AND owner_id = p.id AND type = 'application/pdf') ORDER BY date DESC, created_at DESC`).bind(SHOP, berlinDate(-30)).first())?.id;
  if (!id) {
    id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO purchases (id, created_at, updated_at, kind, date, shop, text, number) VALUES (?1, ?2, ?2, 'receipt', ?3, ?4, 'Rachunek z maila', ?5)").bind(id, now(), berlinDate(), SHOP, number).run();
  }
  await env.DB.prepare("INSERT INTO files (id, created_at, owner, owner_id, type, name, data) VALUES (?, ?, 'purchases', ?, 'application/pdf', ?, ?)").bind(crypto.randomUUID(), now(), id, name, data).run();
}

export async function receiveMail(message, env) {
  const setting = await getSetting(env, 'order_mail', null);
  if (!setting || message.to.toLowerCase() !== setting.address) return message.setReject('Unknown address');
  if (message.rawSize > MAX_MAIL) return message.setReject('Message too large');
  const mail = await PostalMime.parse(message.raw, { attachmentEncoding: 'base64' }), from = mail.from?.address?.toLowerCase() || '', subject = mail.subject || '';
  const remember = change => getSetting(env, 'order_mail_state', {}).then(old => putSetting(env, 'order_mail_state', { ...old, ...change }));

  // Gmail asks whether the address may receive forwarded e-mails
  if (from === GMAIL) {
    const text = (mail.text || '') + ' ' + plain(mail.html || ''), code = /\(#(\d{6,12})\)/.exec(subject)?.[1] || /\b\d{9}\b/.exec(text)?.[0];
    const link = /https:\/\/mail(?:-settings)?\.google\.com\/mail\/[^\s"<>\])]+/.exec(text)?.[0];
    if (!code && !link) { console.error('Gmail message without a code'); return; }
    await remember({ code: code || null, link: link || null });
    await notifyOwner(env, { title: 'Kod z Gmaila', body: code ? `Wpisz w Gmailu kod ${code}.` : 'Potwierdź adres w Ustawieniach aplikacji.', url: '/panel/#settings' });
    return;
  }
  if (![...SHOP_SENDERS, ...setting.senders].includes(from)) { console.log('mail ignored: sender'); return; }
  const html = mail.html || '', receipt = /\b((?:PA|FV|FS|FA) ?\d+\/[\w/]+)/.exec(subject)?.[1], pdf = mail.attachments.find(a => a.content.startsWith('JVBERi0'));
  if (receipt && pdf) await saveReceipt(env, receipt, pdf.content);
  else if (/Przyjęto zamówienie|Zmiana statusu zamówienia/.test(subject)) {
    const order = readOrder(html);
    if (!order.number) { console.error('order mail could not be read'); return; }
    await saveOrder(env, order);
  } else { console.log('mail ignored: subject'); return; }
  await remember({ last: now(), code: null, link: null });
}

export async function mailRoute(method, env) {
  if (method !== 'GET') throw new HttpError(404, 'not_found');
  const setting = await getSetting(env, 'order_mail', null), { code, link, last } = await getSetting(env, 'order_mail_state', {});
  return json({ address: setting?.address || null, code: code || null, link: link || null, last: last || null });
}
