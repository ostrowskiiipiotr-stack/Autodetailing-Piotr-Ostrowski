// Automatic answers to customers: e-mails through Resend, and the same texts ready for WhatsApp.
// The key of the mail service is in the setting "mail_key" and never leaves the server.
import { packages } from '../site/packages.mjs';
import { HttpError, addDays, berlinDate, getSetting, json, putSetting } from './util.js';

const FROM = 'Piotr Ostrowski Autodetailing <termin@piotr-ostrowski-autodetailing.de>', OWNER = 'ostrowski.autodetailing@gmail.com';
const KINDS = ['received', 'confirmed', 'cancelled'], LANGS = ['de', 'pl', 'en'];
const MAX_TEXT = 1500, PER_DAY = 60; // Keeps a flood of false requests from using up the daily limit of the mail service
const SUBJECTS = {
  de: { received: 'Ihre Anfrage ist angekommen', confirmed: 'Ihr Termin ist bestätigt', cancelled: 'Ihr Termin findet nicht statt' },
  pl: { received: 'Twoje zapytanie dotarło', confirmed: 'Termin potwierdzony', cancelled: 'Termin odwołany' },
  en: { received: 'Your request has arrived', confirmed: 'Your appointment is confirmed', cancelled: 'Your appointment is cancelled' }
};
export const TEXTS = {
  de: {
    received: 'Hallo {name},\n\nvielen Dank für Ihre Anfrage: {service}, {date}. Sie ist bei mir angekommen.\n\nIch prüfe den Termin und melde mich persönlich bei Ihnen. Der Termin gilt erst, wenn ich ihn bestätige.\n\nFotos vom Auto können Sie mir gern per WhatsApp schicken.',
    confirmed: 'Hallo {name},\n\nIhr Termin ist bestätigt: {service}, {date}, {car}.\n\nDie genaue Adresse und die Uhrzeit bekommen Sie rechtzeitig vor dem Termin von mir. Falls etwas dazwischenkommt, sagen Sie mir bitte früh Bescheid.',
    cancelled: 'Hallo {name},\n\nder Termin für {service}, {date}, findet leider nicht statt.\n\nWenn Sie einen neuen Termin möchten, schreiben Sie mir einfach. Wir finden einen passenden Tag.'
  },
  pl: {
    received: 'Dzień dobry {name},\n\ndziękuję za zapytanie: {service}, {date}. Wiadomość do mnie dotarła.\n\nSprawdzę termin i odezwę się osobiście. Termin obowiązuje dopiero, gdy go potwierdzę.\n\nZdjęcia auta można wysłać mi na WhatsAppie.',
    confirmed: 'Dzień dobry {name},\n\ntermin jest potwierdzony: {service}, {date}, {car}.\n\nDokładny adres i godzinę wyślę odpowiednio wcześniej. Jeśli coś się zmieni, proszę o szybką wiadomość.',
    cancelled: 'Dzień dobry {name},\n\ntermin na {service}, {date}, niestety się nie odbędzie.\n\nJeśli chcesz umówić się na inny dzień, napisz do mnie. Znajdziemy pasujący termin.'
  },
  en: {
    received: 'Hello {name},\n\nthank you for your request: {service}, {date}. It has reached me.\n\nI will check the date and get back to you personally. The appointment is only valid once I confirm it.\n\nYou are welcome to send me photos of the car on WhatsApp.',
    confirmed: 'Hello {name},\n\nyour appointment is confirmed: {service}, {date}, {car}.\n\nYou will get the exact address and time from me in good time before the appointment. If something comes up, please let me know early.',
    cancelled: 'Hello {name},\n\nunfortunately the appointment for {service}, {date}, will not take place.\n\nIf you would like a new date, just write to me. We will find a day that suits you.'
  }
};
const SIGNATURE = {
  de: 'Viele Grüße\nPiotr Ostrowski', pl: 'Pozdrawiam\nPiotr Ostrowski', en: 'Best regards\nPiotr Ostrowski'
};
const FOOT = {
  de: 'Diese E-Mail wurde automatisch verschickt. Sie können einfach darauf antworten.', pl: 'Ten mail został wysłany automatycznie. Możesz na niego po prostu odpowiedzieć.', en: 'This email was sent automatically. You can simply reply to it.'
};
const CONTACT = 'Piotr Ostrowski Autodetailing\nTelefon, WhatsApp: +49 176 4152 8287\nhttps://piotr-ostrowski-autodetailing.de\nImpressum: https://piotr-ostrowski-autodetailing.de/impressum.html';

const settings = async env => {
  const { on, texts } = await getSetting(env, 'replies', {});
  return { on: { received: true, confirmed: true, cancelled: true, ...on }, texts: texts || {} };
};
const showDate = d => d.split('-').reverse().join('.');
const langOf = b => (LANGS.includes(b.lang) ? b.lang : 'de');
const stateKind = status => ({ new: 'received', confirmed: 'confirmed', cancelled: 'cancelled' })[status];
// Anyone can type into the form. Links and addresses must not end up in an e-mail that goes out under this name.
const safe = s => (/[/@:<>\n]|\.\p{L}/u.test(s) || s.length > 60 ? '' : s);

function render(b, kind, texts) {
  const lang = langOf(b), name = packages.find(p => p.id === b.service)?.[lang]?.name || { de: 'Fahrzeugaufbereitung', pl: 'Detailing', en: 'Car detailing' }[lang];
  const date = showDate(b.date) + (b.days > 1 ? ` ${{ de: 'bis', pl: 'do', en: 'to' }[lang]} ${showDate(addDays(b.date, b.days - 1))}` : '');
  const values = { name: safe(b.name), car: safe(b.car), service: name, date };
  // A value that is left out takes the space or comma before it along
  return (texts[lang]?.[kind] || TEXTS[lang][kind]).replace(/(,? ?)\{(name|car|service|date)\}/g, (all, before, key) => (values[key] ? before + values[key] : ''));
}
export async function addReplies(env, bookings) {
  const { texts } = await settings(env);
  return bookings.map(b => ({ ...b, reply: stateKind(b.status) ? `${render(b, stateKind(b.status), texts)}\n\n${SIGNATURE[langOf(b)]}` : '' }));
}

// MAIL_API is only set for local tests
async function send(env, key, { to, subject, text, id }) {
  try {
    const res = await fetch((env.MAIL_API || 'https://api.resend.com') + '/emails', {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', 'idempotency-key': id },
      body: JSON.stringify({ from: FROM, to: [to], reply_to: OWNER, subject, text })
    });
    if (!res.ok) console.error('mail failed', res.status, (await res.json().catch(() => ({}))).name);
    return res.ok;
  } catch (e) { console.error('mail failed', e.message); return false; }
}

// Sends the e-mail that fits the new state of a request. Returns "sent", "failed" or null when there is nothing to send.
export async function replyTo(env, bookingId, kind) {
  const [b, { on, texts }, key] = await Promise.all([env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(bookingId).first(), settings(env), getSetting(env, 'mail_key', null)]);
  if (!b?.email || !key || !on[kind] || b.mailed.split(',').at(-1) === kind) return null;
  if (kind === 'received') {
    // One automatic answer a day for an address, so that the form cannot be used to pester someone
    const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM bookings WHERE lower(email) = lower(?) AND mailed != '' AND created_at > ?").bind(b.email, new Date(Date.now() - 864e5).toISOString()).first();
    if (n) return null;
  }
  const today = berlinDate(), count = await getSetting(env, 'mail_count', {}), n = count.date === today ? count.n : 0;
  if (n >= PER_DAY) { console.error('mail limit of the day reached'); return 'failed'; }
  await putSetting(env, 'mail_count', { date: today, n: n + 1 });
  const lang = langOf(b), round = b.mailed ? b.mailed.split(',').length : 0;
  const done = await send(env, key, { to: b.email, subject: `${SUBJECTS[lang][kind]} (${showDate(b.date)})`, text: `${render(b, kind, texts)}\n\n${SIGNATURE[lang]}\n\n${CONTACT}\n\n${FOOT[lang]}`, id: `${b.id}-${round}-${kind}` });
  if (!done) return 'failed';
  await env.DB.prepare("UPDATE bookings SET mailed = mailed || CASE mailed WHEN '' THEN '' ELSE ',' END || ? WHERE id = ?").bind(kind, b.id).run();
  return 'sent';
}

const testMail = (env, key) => send(env, key, { to: OWNER, subject: 'Próbny mail z aplikacji', text: `Wysyłanie działa. Tak będą przychodzić maile do Twoich klientów.\n\n${CONTACT}`, id: crypto.randomUUID() });

export async function repliesRoute(path, method, env, body) {
  const part = path.split('/')[1];
  if (!part && method === 'GET') {
    const { on, texts } = await settings(env);
    return json({ ready: !!(await getSetting(env, 'mail_key', null)), on, texts, standard: TEXTS });
  }
  if (!part && method === 'PUT') {
    const { on, texts } = await settings(env);
    if (body.on) for (const k of KINDS) if (typeof body.on[k] === 'boolean') on[k] = body.on[k];
    if (body.lang) {
      if (!LANGS.includes(body.lang) || !KINDS.includes(body.kind) || typeof body.text !== 'string' || body.text.length > MAX_TEXT) throw new HttpError(400, 'invalid');
      const text = body.text.replace(/\r/g, '').trim();
      // An empty text brings back the standard one
      texts[body.lang] = { ...texts[body.lang], [body.kind]: text && text !== TEXTS[body.lang][body.kind] ? text : undefined };
    }
    await putSetting(env, 'replies', { on, texts });
    return json({ ok: true });
  }
  if (part === 'key' && method === 'PUT') {
    const key = typeof body.key === 'string' ? body.key.trim() : '';
    if (!/^re_[\w-]{10,100}$/.test(key)) throw new HttpError(400, 'bad_mail_key');
    if (!(await testMail(env, key))) throw new HttpError(409, 'mail_failed');
    await putSetting(env, 'mail_key', key);
    return json({ ok: true });
  }
  if (part === 'key' && method === 'DELETE') {
    await env.DB.prepare("DELETE FROM settings WHERE key = 'mail_key'").run();
    return json({ ok: true });
  }
  if (part === 'test' && method === 'POST') {
    const key = await getSetting(env, 'mail_key', null);
    if (!key || !(await testMail(env, key))) throw new HttpError(409, 'mail_failed');
    return json({ ok: true });
  }
  throw new HttpError(404, 'not_found');
}
