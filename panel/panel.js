'use strict';
const $ = id => document.getElementById(id);
const SERVICES = {
  interior: 'Czyszczenie wnętrza', exterior: 'Pielęgnacja zewnętrzna', full: 'Pełny detailing', ceramic: 'Powłoka ceramiczna', ceramicplus: 'Ceramika + One Step',
  onestep: 'Polerowanie One Step', twostage: 'Polerowanie 2 etapy', multistage: 'Polerowanie wieloetapowe', complete: 'Komplet: polerowanie, ceramika, wnętrze'
};
const SIZES = ['Małe auto', 'Sedan / kombi', 'SUV / van', 'Bus / ciężarówka'];
const CONDS = ['zadbane', 'normalne', 'mocno zużyte'];
const DAYTIMES = { morning: 'rano', afternoon: 'po południu' };
const LANGS = { de: 'niemiecki', pl: 'polski', en: 'angielski' };
const day = d => d.split('-').reverse().join('.');
const longDay = d => new Intl.DateTimeFormat('pl', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));

class ApiError extends Error {}
async function api(path, method = 'GET', body) {
  let res;
  try {
    res = await fetch('/api/' + path, method === 'GET' ? {} : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  } catch { throw new ApiError('Brak połączenia z internetem.'); }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (res.status === 401) { showLogin(); throw new ApiError('Zaloguj się ponownie.'); }
  throw new ApiError({
    bad_code: 'Ten link wygasł albo został już użyty. Poproś Claude o nowy.', unknown_passkey: 'Ten klucz nie jest dodany do panelu.',
    not_verified: 'Logowanie nie powiodło się. Spróbuj ponownie.', invalid: 'Sprawdź, czy wszystkie pola są dobrze wypełnione.',
    no_tax_number: 'Wpisz najpierw Steuernummer: Ustawienia, Dane do rachunku.', no_price: 'Wpisz najpierw cenę każdej usługi w zleceniu.',
    no_address: 'Powyżej 250 € rachunek musi mieć adres klienta. Uzupełnij go w zakładce Klienci.',
    bad_ical: 'To nie jest tajny adres iCal. Powinien zaczynać się od https://calendar.google.com/calendar/ical/ i kończyć na basic.ics.', ical_failed: 'Google nie odpowiedział pod tym adresem. Sprawdź, czy skopiowałeś go w całości.',
    bad_mail_key: 'To nie jest klucz Resend. Powinien zaczynać się od re_.', mail_failed: 'Próbny mail nie wyszedł. Sprawdź, czy skopiowałeś cały klucz i czy domena w Resend jest zatwierdzona.',
    bad_link: 'Link musi zaczynać się od https://.', signed: 'Ta część jest już podpisana i nie da się jej zmienić.', example: 'W przykładach to nie działa. Wypróbuj to na prawdziwym wpisie.', files_full: 'Nie można dodać pliku. Limit to 20 plików na jeden wpis.', too_large: 'Ten plik jest za duży.', photos_closed: 'Nie można dodać zdjęcia. Limit to 16 zdjęć, a po podpisaniu nie dodasz nowych.',
    has_jobs: 'Ten klient ma zlecenia, dlatego nie można go usunąć.', has_invoice: 'Do tego zlecenia jest rachunek, dlatego nie można go usunąć.', too_many: 'Za dużo prób. Odczekaj minutę.'
  }[data.error] || 'Coś poszło nie tak. Spróbuj ponownie.');
}
function say(text, error, box = $('msg')) { box.textContent = text; box.classList.toggle('error', !!error); }
// Runs an action from a button and shows what went wrong
async function run(button, action, box) {
  if (button) button.disabled = true;
  say('', false, box);
  try { await action(); } catch (e) {
    if (e.name === 'NotAllowedError' || e.name === 'AbortError') say('Anulowano.', true, box);
    else if (e.name === 'InvalidStateError') say('To urządzenie jest już dodane.', true, box);
    else say(e instanceof ApiError ? e.message : 'Coś poszło nie tak. Spróbuj ponownie.', true, box);
    if (!(e instanceof ApiError)) console.error(e);
  } finally { if (button) button.disabled = false; }
}

/* Login */
let setupCode = /^#start-([\w-]+)$/.exec(location.hash)?.[1];

function showLogin() {
  $('app').hidden = true;
  $('login').hidden = false;
  if (setupCode) {
    $('login-title').textContent = 'Włącz logowanie';
    $('login-text').textContent = 'Zapisz klucz na tym telefonie. Potem zalogujesz się odciskiem palca, twarzą albo blokadą ekranu.';
    $('login-btn').textContent = 'Utwórz klucz';
    $('login-hint').hidden = true;
  }
}
async function register(code) {
  const options = PublicKeyCredential.parseCreationOptionsFromJSON(await api('auth/register-options', 'POST', { code }));
  const credential = await navigator.credentials.create({ publicKey: options });
  await api('auth/register', 'POST', { code, response: credential.toJSON() });
}
$('login-btn').onclick = e => run(e.target, async () => {
  if (setupCode) {
    await register(setupCode);
    setupCode = undefined;
    history.replaceState(null, '', location.pathname);
    $('login-title').textContent = 'Zaloguj się';
    $('login-text').textContent = 'Użyj odcisku palca, twarzy albo blokady ekranu.';
    $('login-btn').textContent = 'Zaloguj';
    $('login-hint').hidden = false;
  } else {
    const options = PublicKeyCredential.parseRequestOptionsFromJSON(await api('auth/login-options', 'POST'));
    const credential = await navigator.credentials.get({ publicKey: options });
    await api('auth/login', 'POST', { response: credential.toJSON() });
  }
  await showApp();
}, $('login-msg'));
$('logout').onclick = e => run(e.target, async () => {
  await api('auth/logout', 'POST');
  history.replaceState(null, '', location.pathname);
  location.reload(); // Leaves no customer data on the screen
});
$('add-key').onclick = e => run(e.target, async () => { await register(); say('Klucz dodany.'); });

/* Bookings */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(c => c !== null));
  return node;
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), use = document.createElementNS(svg.namespaceURI, 'use');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}
// kind: wait (Piotr has to do something), plan, good, off
const badge = ([text, kind]) => el('span', { className: 'badge ' + kind, textContent: text });
const waLink = (phone, text) => el('a', { className: 'secondary', textContent: 'WhatsApp', target: '_blank', rel: 'noopener', href: 'https://wa.me/' + waNumber(phone) + (text ? '?text=' + encodeURIComponent(text) : '') });
const callLink = phone => el('a', { className: 'secondary', textContent: 'Zadzwoń', href: 'tel:' + phone.replace(/[^\d+]/g, '') });
const waNumber = phone => { const n = phone.replace(/[^\d+]/g, ''); return n.startsWith('+') ? n.slice(1) : n.startsWith('00') ? n.slice(2) : n.replace(/^0/, '49'); };

const bookingState = (b, today) => ({ new: ['Do potwierdzenia', 'wait'], confirmed: lastDay(b.date, b.days) < today ? ['Do zamknięcia', 'wait'] : ['Potwierdzone', 'plan'], done: ['Zrobione', 'good'], cancelled: ['Odwołane', 'off'] }[b.status]);
const mailResult = mail => (mail === 'sent' ? 'Klient dostał maila.' : (mail === 'failed' ? 'Mail do klienta nie wyszedł. ' : '') + 'Napisz do klienta przyciskiem WhatsApp, wiadomość jest gotowa.');
const MAILED = { received: 'zapytanie przyjęte', confirmed: 'termin potwierdzony', cancelled: 'termin odwołany' };
function card(b, today) {
  const change = (label, cls, status, after) => el('button', { className: cls, textContent: label, onclick: e => run(e.target, async () => {
    if (status === 'cancelled' && !confirm('Odwołać ten termin?' + (b.email ? ' Jeśli automatyczne maile są włączone, klient od razu dostanie wiadomość.' : ''))) return;
    const { mail } = await api('admin/bookings/' + b.id, 'PATCH', { status });
    await loadBookings();
    if (after) after(mail);
  }) });
  const actions = [];
  if (b.status === 'new') actions.push(change('Potwierdź', 'primary', 'confirmed', mail => say(`Termin ${day(b.date)} potwierdzony. ${mailResult(mail)}`)));
  if (b.status === 'confirmed') actions.push(el('button', { className: 'primary', textContent: b.job_id ? 'Otwórz zlecenie' : 'Utwórz zlecenie', onclick: e => run(e.target, async () => {
    const { id } = await api('admin/jobs', 'POST', { booking_id: b.id });
    await openTab('jobs');
    openJob(id);
  }) }));
  actions.push(waLink(b.phone, b.reply), callLink(b.phone));
  if (b.status === 'confirmed' && !b.job_id) actions.push(change('Zrobione', 'quiet', 'done'));
  if (b.status === 'new' || b.status === 'confirmed') actions.push(change('Odwołaj', 'quiet', 'cancelled', mail => say(`Termin ${day(b.date)} odwołany. ${mailResult(mail)}`)));
  if (b.status === 'cancelled') actions.push(change('Przywróć', 'secondary', 'new'));
  return el('article', {},
    el('header', {}, badge(bookingState(b, today)), el('span', { className: 'price', textContent: b.price_low ? (b.price_low === b.price_high ? `${b.price_low} €` : `${b.price_low}–${b.price_high} €`) : 'do wyceny' })),
    el('h3', { textContent: b.car }),
    el('p', { className: 'when', textContent: daySpan(b.date, b.days) + (DAYTIMES[b.daytime] ? ', ' + DAYTIMES[b.daytime] : '') }),
    el('p', { textContent: [SERVICES[b.service] || b.service, SIZES[b.size], CONDS[b.cond]].join(', ') }),
    el('p', { className: 'meta', textContent: [b.name, b.phone, b.email, 'język: ' + (LANGS[b.lang] || b.lang)].filter(Boolean).join(' · ') }),
    b.mailed ? el('p', { className: 'meta', textContent: 'Wysłane maile: ' + b.mailed.split(',').map(k => MAILED[k]).join(', ') }) : null,
    b.note ? el('p', { className: 'note', textContent: b.note }) : null,
    el('div', { className: 'actions' }, ...actions));
}
async function loadBookings() {
  const { bookings, today } = await api('admin/bookings');
  const pick = (...s) => bookings.filter(b => s.includes(b.status));
  const group = (title, list, empty) => list.length || empty ? [el('h2', { textContent: title + (list.length ? ` (${list.length})` : '') }), ...(list.length ? list.map(b => card(b, today)) : [el('p', { className: 'empty', textContent: empty })])] : [];
  const old = pick('done', 'cancelled').reverse();
  $('booking-list').replaceChildren(
    ...group('Do potwierdzenia', pick('new'), 'Nie ma nowych zapytań.'),
    ...group('Dzisiaj i później', pick('confirmed').filter(b => b.date >= today), 'Nie ma potwierdzonych terminów.'),
    ...group('Do zamknięcia', pick('confirmed').filter(b => b.date < today)),
    ...(old.length ? [el('details', {}, el('summary', { textContent: `Zakończone i odwołane (${old.length})` }), ...old.map(b => card(b, today)))] : []));
}

/* Automatic answers */
let replies = null;
const replyParts = () => [$('reply-lang').value, $('reply-kind').value];
function showReplyText() {
  const [lang, kind] = replyParts();
  $('reply-text').value = replies.texts[lang]?.[kind] || replies.standard[lang][kind];
}
async function loadReplies() {
  replies = await api('admin/replies');
  $('reply-state').textContent = replies.ready ? 'Włączone. Klient, który podał e-mail, dostaje odpowiedź sam.' : 'Maile jeszcze nie są włączone. Te same teksty czekają już gotowe pod przyciskiem WhatsApp w Rezerwacjach.';
  $('reply-on').hidden = $('reply-test').hidden = $('reply-off').hidden = !replies.ready;
  $('reply-key').hidden = replies.ready;
  $('reply-on').querySelectorAll('input').forEach(i => { i.checked = replies.on[i.name]; });
  showReplyText();
}
$('reply-lang').onchange = $('reply-kind').onchange = showReplyText;
$('reply-on').onchange = e => run(null, async () => { await api('admin/replies', 'PUT', { on: { [e.target.name]: e.target.checked } }); say('Zapisane.'); });
const saveReply = text => async () => {
  const [lang, kind] = replyParts();
  await api('admin/replies', 'PUT', { lang, kind, text });
  await loadReplies();
  say('Tekst zapisany.');
};
$('reply-form').onsubmit = e => { e.preventDefault(); run(e.submitter, saveReply($('reply-text').value)); };
$('reply-reset').onclick = e => { if (confirm('Przywrócić pierwotny tekst?')) run(e.target, saveReply('')); };
$('reply-key').onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    await api('admin/replies/key', 'PUT', { key: $('reply-secret').value });
    e.target.reset();
    await loadReplies();
    say('Włączone. Próbny mail jest w Twojej skrzynce.');
  });
};
$('reply-test').onclick = e => run(e.target, async () => { await api('admin/replies/test', 'POST'); say('Próbny mail wysłany na Twój adres.'); });
$('reply-off').onclick = e => run(e.target, async () => {
  if (!confirm('Wyłączyć automatyczne maile do klientów?')) return;
  await api('admin/replies/key', 'DELETE');
  await loadReplies();
});

/* Calendar */
const lastDay = (date, days) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days - 1); return d.toISOString().slice(0, 10); };
const daySpan = (date, days) => longDay(date) + (days > 1 ? ` do ${day(lastDay(date, days)).slice(0, 5)} (${days} dni)` : '');
function dayList(id, path, dates) {
  $(id).replaceChildren(...dates.map(d => el('li', {}, longDay(d), el('button', { textContent: 'Usuń', ariaLabel: 'Usuń ' + longDay(d), onclick: e => run(e.target, async () => {
    await api('admin/' + path, 'DELETE', { date: d });
    await loadCalendar();
  }) }))));
}
async function loadCalendar() {
  const [c, { bookings }, list] = await Promise.all([api('admin/calendar'), api('admin/bookings'), api('admin/jobs')]);
  showMonth(c, appointments(list.jobs, bookings, list.today), list.today);
  $('weekdays').replaceChildren(...[[1, 'Pn'], [2, 'Wt'], [3, 'Śr'], [4, 'Cz'], [5, 'Pt'], [6, 'So'], [0, 'Nd']].map(([n, name]) =>
    el('label', {}, el('input', { type: 'checkbox', value: n, checked: c.weekdays.includes(n) }), el('span', { textContent: name }))));
  ['perDay', 'noticeDays', 'fridayFrom'].forEach(k => { $(k).value = c[k]; });
  $('holidays').checked = c.holidays;
  $('packages').replaceChildren(...Object.entries(SERVICES).map(([key, name]) => el('details', { className: 'package' }, el('summary', {}, name, el('span', { className: 'meta', textContent: ` ${c.packages[key].days} ${c.packages[key].days === 1 ? 'dzień' : 'dni'}` })),
    ...[['days', 'Ile dni', 1, 14], ['perDay', 'Ile takich aut w jeden dzień', 1, 4], ['notice', 'Najwcześniej za ile dni', 0, 90]].map(([k, label, min, max]) => el('label', {}, label, el('input', { type: 'number', name: k, min, max, value: c.packages[key][k], required: true, inputMode: 'numeric' }))),
    ...[['friday', 'Może zacząć się w piątek po pracy'], ['leave', 'Biorę na to wolne w pracy'], ['warm', 'Tylko od maja do września']].map(([k, label]) => el('label', {}, label, el('input', { type: 'checkbox', name: k, checked: c.packages[key][k] }))),
    el('p', { className: 'meta', textContent: c.next[key].length ? 'Najbliższe terminy: ' + c.next[key].map(d => day(d).slice(0, 6)).join(', ') : 'Brak wolnych terminów przez pół roku' }))));
  const g = c.google;
  $('google-text').textContent = !g.connected ? 'Niepołączony. Po połączeniu każdy wpis w Kalendarzu Google zajmie ten dzień na stronie.' :
    `Połączony. Zajęte dni z kalendarza: ${g.days}. Ostatni odczyt: ${new Date(g.ok).toLocaleString('pl', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Berlin' })}.`;
  $('google-form').hidden = g.connected;
  $('google-off').hidden = !g.connected;
  dayList('extra', 'extra', c.extra);
  dayList('blocked', 'blocked', c.blocked);
}
$('cal-form').onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    const packages = Object.fromEntries(Object.keys(SERVICES).map((key, i) => [key, Object.fromEntries([...$('packages').children[i].querySelectorAll('input')].map(f => [f.name, f.type === 'checkbox' ? f.checked : Number(f.value)]))]));
    await api('admin/calendar', 'PUT', { weekdays: [...$('weekdays').querySelectorAll('input:checked')].map(i => Number(i.value)), perDay: Number($('perDay').value), noticeDays: Number($('noticeDays').value),
      fridayFrom: $('fridayFrom').value, holidays: $('holidays').checked, packages });
    await loadCalendar();
    say('Zapisane.');
  });
};
[['block-form', 'blocked'], ['extra-form', 'extra']].forEach(([form, path]) => {
  $(form).onsubmit = e => {
    e.preventDefault();
    run(e.submitter, async () => {
      const { date, to } = Object.fromEntries(new FormData(e.target));
      if (to && to < date) throw new ApiError('Data „Do” jest wcześniejsza niż „Od”.');
      await api('admin/' + path, 'POST', { date, to });
      e.target.reset();
      await loadCalendar();
    });
  };
});
// A wrong value in a closed package would stop saving without a word
$('cal-form').addEventListener('invalid', e => { const box = e.target.closest('details'); if (box) box.open = true; }, true);
$('google-form').onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    await api('admin/google', 'PUT', { url: $('google-url').value });
    e.target.reset();
    await loadCalendar();
    say('Kalendarz Google połączony.');
  });
};
$('google-off').onclick = e => run(e.target, async () => {
  if (!confirm('Odłączyć Kalendarz Google? Wpisy z niego przestaną zajmować terminy na stronie.')) return;
  await api('admin/google', 'DELETE');
  await loadCalendar();
});

/* Notifications */
const pushReady = 'serviceWorker' in navigator && 'PushManager' in window;
// The scope has to be the address that the Android app opens. With "/" Chrome does not find the app
// and shows the notifications under its own name and icon.
const panelWorker = pushReady ? navigator.serviceWorker.register('/sw.js', { scope: '/panel/' }).then(async reg => {
  const next = reg.active ? null : reg.waiting || reg.installing;
  if (next) await new Promise(done => next.addEventListener('statechange', () => { if (next.state !== 'installed') done(); }));
  return reg;
}) : null;
const subscribe = async reg => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: (await api('admin/push')).key });
// Notifications switched on before this scope was used belong to the worker of the whole site
async function movePush() {
  const old = pushReady && (await navigator.serviceWorker.getRegistrations()).find(r => new URL(r.scope).pathname === '/');
  const sub = old ? await old.pushManager.getSubscription() : null;
  if (!sub || Notification.permission !== 'granted') return;
  const { endpoint } = await subscribe(await panelWorker);
  await api('admin/push', 'POST', { endpoint });
  await api('admin/push', 'DELETE', { endpoint: sub.endpoint });
  await sub.unsubscribe();
}
async function loadPush() {
  await movePush();
  const reg = pushReady ? await panelWorker : null;
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  $('push-text').textContent = !pushReady ? 'Ta przeglądarka nie obsługuje powiadomień. Otwórz panel w Chrome.' :
    Notification.permission === 'denied' ? 'Powiadomienia są zablokowane. Włącz je dla tej strony w ustawieniach przeglądarki.' :
    sub ? 'Włączone na tym urządzeniu. Dostaniesz je przy nowej rezerwacji i dzień przed zleceniem.' : 'Wyłączone na tym urządzeniu.';
  $('push-btn').hidden = !pushReady || Notification.permission === 'denied';
  $('push-btn').textContent = sub ? 'Wyłącz' : 'Włącz powiadomienia';
  $('push-btn').className = sub ? 'secondary' : 'primary';
  $('push-test').hidden = !sub;
  // Keeps the server's list right if the browser renewed the subscription
  if (sub) await api('admin/push', 'POST', { endpoint: sub.endpoint });
}
$('push-btn').onclick = e => run(e.target, async () => {
  const reg = await panelWorker;
  const sub = await reg.pushManager.getSubscription();
  if (sub) {
    await api('admin/push', 'DELETE', { endpoint: sub.endpoint });
    await sub.unsubscribe();
  } else if (await Notification.requestPermission() === 'granted') {
    await subscribe(reg);
  }
  await loadPush();
});
$('push-test').onclick = e => run(e.target, async () => {
  const { sent } = await api('admin/push-test', 'POST');
  say(sent ? 'Wysłane. Powiadomienie pojawi się za chwilę.' : 'Nie udało się wysłać. Wyłącz i włącz powiadomienia.', !sent);
});

/* Installing as an app */
let installPrompt = null;
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function showInstall() {
  $('install-btn').hidden = !installPrompt || installed();
  $('install-text').textContent = installed() ? 'Panel jest zainstalowany i działa jako aplikacja.' :
    installPrompt ? 'Zainstaluj panel, żeby otwierać go ikoną jak zwykłą aplikację.' :
    'Otwórz menu przeglądarki i wybierz „Zainstaluj” albo „Dodaj do ekranu głównego”. Na laptopie użyj Chrome lub Edge.';
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; showInstall(); });
window.addEventListener('appinstalled', () => { installPrompt = null; showInstall(); say('Aplikacja zainstalowana. Otworzysz ją ikoną Panel.'); });
$('install-btn').onclick = async () => {
  const prompt = installPrompt;
  installPrompt = null; // The browser allows each prompt only once
  await prompt.prompt();
  showInstall();
};
showInstall();

/* Views */
const loaders = { bookings: loadBookings, calendar: loadCalendar, settings: () => Promise.all([loadPush(), loadInvoiceSettings(), loadStorage(), loadOrderMail(), loadReplies()]) };
let currentView = '';
const reloadView = () => loaders[currentView]();
// On a phone the views without a button of their own belong to "Więcej"
function markTab(name) {
  const tab = document.querySelector(`[data-tab="${name === 'job' ? 'jobs' : name}"]`);
  document.querySelectorAll('.tabs button').forEach(b => {
    b.classList.toggle('within', b.dataset.tab === 'more' && tab.classList.contains('wide'));
    if (b === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}
// Every view has its own address, so the back button of the phone goes one view back instead of closing the app
function openTab(name, address = '#' + name) {
  if (location.hash !== address) history.pushState(null, '', address);
  if (currentView !== name) { say(''); scrollTo(0, 0); }
  currentView = name;
  markTab(name);
  Object.keys(loaders).forEach(k => { $(k).hidden = k !== name; });
  return run(null, loaders[name]);
}
function openAddress() {
  const view = location.hash.slice(1);
  return view.startsWith('job-') ? openDetail(view.slice(4)) : openTab(loaders[view] ? view : 'home', loaders[view] ? undefined : location.hash);
}
document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => openTab(b.dataset.tab); });
document.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openTab(b.dataset.open); });
window.addEventListener('popstate', () => {
  if ($('app').hidden) return;
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  openAddress();
});
// Parts of a long view, of which one is shown
function showPart(id) {
  const chosen = document.querySelector(`[data-show="${id}"]`);
  for (const b of chosen.parentElement.children) {
    b.setAttribute('aria-pressed', b === chosen);
    $(b.dataset.show).hidden = b !== chosen;
  }
}
document.querySelectorAll('[data-show]').forEach(b => { b.onclick = () => showPart(b.dataset.show); });
$('demo-on').onclick = $('demo-side').onclick = () => setDemo(true);
async function showApp() {
  $('login').hidden = true;
  $('app').hidden = false;
  movePush().catch(e => console.error('push', e));
  await openAddress();
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !$('app').hidden && ['home', 'bookings'].includes(currentView)) run(null, reloadView);
});

if (pushReady) {
  navigator.serviceWorker.addEventListener('message', e => { 
    if (e.data === 'is-app') e.ports[0].postMessage(installed());
    // A tapped notification, while the app is already open. Something half written stays on the screen.
    else if (e.data.open && inDemo) setDemo(false);
    else if (e.data.open && !$('app').hidden && !document.querySelector('dialog[open]')) { history.pushState(null, '', e.data.open); openAddress(); }
  });
  navigator.serviceWorker.startMessages();
}
// The other scripts of the page add their views first
document.addEventListener('DOMContentLoaded', () => {
  run(null, async () => { (await api('auth/session')).signedIn ? await showApp() : showLogin(); }, $('login-msg')).then(() => { if ($('app').hidden) $('login').hidden = false; });
});
