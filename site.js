// Price, free days and booking. Texts, packages and prices come from the page (see site/build.mjs).
const { lang, t, services, extras } = JSON.parse(document.getElementById('data').textContent);
const $ = id => document.getElementById(id);
const state = { service: 'interior', size: 1, daytime: 0, date: '' };
let calendar = null, month = '';

const fill = (text, values) => text.replace(/{(\w+)}/g, (_, k) => values[k]);
const day = (iso, options) => new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang, { timeZone: 'UTC', ...options }).format(new Date(iso + 'T12:00:00Z'));
const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const freeDays = () => calendar?.services[state.service]?.dates || [];
const chosenExtras = () => extras.filter(e => $('c-extras').querySelector(`[value=${e.id}]`).checked && (!e.only || e.only.includes(state.service)));
const value = id => $(id).value.trim();

// Vans and trucks have no fixed price
function price() {
  if (state.size > 2) return null;
  const list = chosenExtras();
  return { sum: services[state.service].price[state.size] + list.reduce((n, e) => n + e.price, 0), from: list.some(e => e.from) };
}

function update() {
  const p = price(), text = p ? (p.from ? fill(t.from, { p: p.sum }) : p.sum + ' €') : t.ask, name = services[state.service].name;
  for (const e of extras) $('c-extras').querySelector(`[value=${e.id}]`).closest('label').hidden = !!e.only && !e.only.includes(state.service);
  $('s-service').textContent = `${name}, ${t.sizes[state.size]}`;
  $('c-price').textContent = text;
  $('s-date').textContent = `${t.date}: ${state.date ? day(state.date, { weekday: 'short', day: 'numeric', month: 'long' }) : t.noDate}`;
  const rows = [[t.service, name], [t.size, t.sizes[state.size]], [t.extras, chosenExtras().map(e => e.name).join('; ')], [t.car, value('c-car')], [t.date, state.date && day(state.date, { day: 'numeric', month: 'long', year: 'numeric' })], [t.note.replace(/ \(.*/, ''), value('c-note')], [t.price, text]];
  $('c-wa').href = 'https://wa.me/4917641528287?text=' + encodeURIComponent([t.hello, ...rows.filter(r => r[1]).map(r => r.join(': '))].join('\n'));
}

// Each package has its own free days, because some need several days in a row
function showCalendar(keepMonth) {
  if (!calendar) return;
  const free = freeDays();
  if (!free.includes(state.date)) state.date = '';
  if (!keepMonth) month = (state.date || free[0] || new Date().toISOString()).slice(0, 7);
  const first = month + '-01', lead = (new Date(first + 'T12:00:00Z').getUTCDay() + 6) % 7, days = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  $('cal-month').textContent = day(first, { month: 'long', year: 'numeric' });
  $('cal-week').innerHTML = Array.from({ length: 7 }, (_, i) => `<span>${day(addDays('2026-01-05', i), { weekday: 'short' })}</span>`).join('');
  $('cal-days').innerHTML = '<span></span>'.repeat(lead) + Array.from({ length: days }, (_, i) => {
    const iso = addDays(first, i);
    return `<button type="button" data-day="${iso}" aria-label="${day(iso, { weekday: 'long', day: 'numeric', month: 'long' })}"${free.includes(iso) ? '' : ' disabled'}>${i + 1}</button>`;
  }).join('');
  $('cal-prev').disabled = !free.length || month <= free[0].slice(0, 7);
  $('cal-next').disabled = !free.length || month >= free.at(-1).slice(0, 7);
  showDay();
}

function showDay() {
  const free = freeDays(), n = calendar.services[state.service]?.days || 1, last = state.date && addDays(state.date, n - 1), late = calendar.afternoon.includes(state.date), notes = [];
  if (services[state.service].note && !state.date) notes.push(services[state.service].note);
  const short = iso => day(iso, { weekday: 'short', day: 'numeric', month: 'numeric' });
  if (!free.length) notes.push(t.full);
  else if (n > 1) notes.push(state.date ? fill(t.stay, { n, a: short(state.date), b: short(last) }).replace(/\.*$/, '.') : fill(t.length, { n }));
  if (late) notes.push(fill(t.evening, { t: calendar.fridayFrom }));
  $('cal-note').textContent = notes.join(' ');
  $('f-daytime').hidden = late || !free.length;
  $('c-book').hidden = !free.length;
  for (const b of $('cal-days').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', b.dataset.day === state.date);
    b.classList.toggle('stay', !!state.date && b.dataset.day > state.date && b.dataset.day <= last);
  }
  update();
}

// Without the booking API the visitor still gets the price and WhatsApp
async function loadDays() {
  const data = await fetch('/api/availability').then(r => (r.ok ? r.json() : null)).catch(() => null);
  if (!data?.services) return;
  calendar = data;
  for (const id of ['booking', 'c-privacy', 's-date']) $(id).hidden = false;
  showCalendar();
}

async function sendBooking() {
  const fail = (code, field) => { $('c-msg').textContent = t.errors[code] || t.errors.other; field?.focus(); };
  $('c-msg').textContent = '';
  if (!value('c-car')) return fail('fields', $('c-car'));
  if (!state.date) return fail('date', $('cal-days').querySelector('button:not(:disabled)'));
  if (!value('c-name')) return fail('fields', $('c-name'));
  if (value('c-phone').replace(/\D/g, '').length < 6) return fail('fields', $('c-phone'));
  if (!$('c-email').checkValidity()) return fail('email', $('c-email'));
  const p = price(), list = chosenExtras();
  $('c-book').disabled = true;
  $('c-book').textContent = t.sending;
  const error = await fetch('/api/bookings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    date: state.date, daytime: $('f-daytime').hidden ? '' : ['', 'morning', 'afternoon'][state.daytime], lang, service: state.service, size: state.size, cond: 1,
    low: p && p.sum, high: p && p.sum, extras: list.map(e => e.id), car: value('c-car'), note: value('c-note'), name: value('c-name'), phone: value('c-phone'), email: value('c-email'), website: $('c-website').value
  }) }).then(async r => (r.ok ? null : (await r.json()).error)).catch(() => 'other');
  $('c-book').disabled = false;
  $('c-book').textContent = t.book;
  if (error) {
    if (error === 'day_taken') await loadDays();
    return fail(error);
  }
  $('booked-text').textContent = fill(t.done, { d: day(state.date, { day: 'numeric', month: 'long', year: 'numeric' }) });
  $('calc').hidden = true;
  $('booked').hidden = false;
  $('booked').focus();
}

// Counts visits and clicks as daily totals, without cookies. Skipped when the browser asks not to be tracked.
const sent = {}, noCount = navigator.globalPrivacyControl || navigator.doNotTrack === '1';
function countEvent(event, val) {
  if (noCount || sent[event + val]) return;
  sent[event + val] = true;
  fetch('/api/visit', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event, value: val, referrer: event === 'view' ? document.referrer : undefined }) }).catch(() => {});
}

function choose(service) {
  state.service = $('c-service').value = service;
  countEvent('calc');
  countEvent('service', service);
  showCalendar();
  update();
}

document.addEventListener('click', e => {
  const link = e.target.closest('a[href]');
  if (!link) return;
  if (link.dataset.choose) choose(link.dataset.choose);
  const kind = [['whatsapp', 'https://wa.me'], ['call', 'tel:'], ['mail', 'mailto:'], ['instagram', 'https://www.instagram.com']].find(k => link.href.startsWith(k[1]));
  if (kind) countEvent(kind[0]);
});
$('calc').addEventListener('input', e => {
  $('c-msg').textContent = '';
  if (e.target.id === 'c-service') choose(e.target.value);
  if (e.target.type === 'radio') state[e.target.name] = Number(e.target.value);
  if (e.target.name === 'size') countEvent('calc');
  update();
});
$('calc').addEventListener('submit', e => { e.preventDefault(); if (calendar) sendBooking(); });
$('cal-days').addEventListener('click', e => {
  if (!e.target.dataset.day) return;
  state.date = e.target.dataset.day;
  $('c-msg').textContent = '';
  showDay();
});
const move = n => { month = addDays(month + '-15', n * 30).slice(0, 7); showCalendar(true); };
$('cal-prev').addEventListener('click', () => move(-1));
$('cal-next').addEventListener('click', () => move(1));
$('compare').addEventListener('input', e => $('compare').style.setProperty('--x', e.target.value + '%'));

// The bar at the bottom of the phone is there when no other button for the booking is in view
const inView = new Set();
const watcher = new IntersectionObserver(list => {
  for (const e of list) inView[e.isIntersecting ? 'add' : 'delete'](e.target);
  $('bar').classList.toggle('on', !inView.size);
}, { rootMargin: '-100px 0px 0px' });
for (const el of [document.querySelector('.hero-text'), $('termin'), $('kontakt')]) watcher.observe(el);

state.service = $('c-service').value;
state.size = Number(document.querySelector('[name=size]:checked').value);
state.daytime = Number(document.querySelector('[name=daytime]:checked').value);
update();
countEvent('view');
loadDays();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js');
