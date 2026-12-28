'use strict';
/* Clients, jobs and invoices. Uses the helpers of panel.js. Amounts are whole cents. */
const euro = cents => (cents / 100).toLocaleString('pl', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
// "1.250,50", "1250.5" and "1250" all work
function cents(value) {
  const s = value.replace(/[\s€]/g, ''), n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  if (!s || !Number.isFinite(n)) throw new ApiError('Sprawdź cenę. Wpisz na przykład 250 albo 249,50.');
  return Math.round(n * 100);
}
const clientName = c => c.company || c.name;
const jobTotal = j => j.items.reduce((n, i) => n + i.qty * i.price, 0);
let jobs = [], clients = [], today = '', tax = 30;
// What is left of a profit after the estimated income tax
const afterTax = profit => (profit > 0 ? Math.round(profit * (1 - tax / 100)) : profit);

/* Jobs */
const jobState = (j, today) => (j.paid_at ? ['Zapłacone', 'good'] : j.invoice_id ? ['Czeka na zapłatę', 'wait'] : j.status === 'done' ? ['Do rachunku', 'wait'] : lastDay(j.date, j.days) < today ? ['Do zamknięcia', 'wait'] : ['Zaplanowane', 'plan']);
// The next step comes first. It is filled once it is due.
function jobSteps(j) {
  const steps = [];
  if (j.status === 'planned') steps.push(el('button', { className: j.date <= today ? 'primary' : 'secondary', textContent: 'Zrobione', onclick: e => run(e.target, async () => {
    await api('admin/jobs/' + j.id, 'PUT', { ...j, status: 'done' });
    await reloadView();
  }) }));
  if (j.invoice_id) steps.push(el('a', { className: 'secondary', textContent: 'Rachunek ' + j.invoice_number, href: '/panel/rechnung.html?id=' + j.invoice_id }));
  else steps.push(el('button', { className: j.status === 'done' ? 'primary' : 'secondary', textContent: 'Wystaw rachunek', onclick: e => run(e.target, async () => {
    if (!confirm(`Wystawić rachunek na ${euro(jobTotal(j))}? Potem nie da się go zmienić, tylko anulować.`)) return;
    const { id } = await api('admin/invoices', 'POST', { job_id: j.id });
    location.href = '/panel/rechnung.html?id=' + id;
  }) }));
  return steps;
}
function jobCard(j) {
  const profit = jobProfit(j, j.material);
  return el('article', {},
    el('header', {}, badge(jobState(j, today)), el('span', { className: 'price', textContent: jobTotal(j) ? euro(jobTotal(j)) : 'bez ceny' })),
    el('h3', { textContent: j.car }, j.plate ? el('span', { className: 'plate', textContent: j.plate }) : null),
    el('p', { className: 'when', textContent: daySpan(j.date, j.days) + (j.time ? ', ' + j.time : '') }),
    el('p', { textContent: j.items.map(i => (i.qty > 1 ? i.qty + ' × ' : '') + i.text).join(', ') }),
    el('p', { className: 'meta', textContent: [j.client_company, j.client_name, j.phone].filter(Boolean).join(' · ') }),
    j.hours && jobTotal(j) ? el('p', { className: 'meta', textContent: `Po podatku zostaje ${euro(afterTax(profit))}, ${hourly(afterTax(profit), j.hours)}` }) : null,
    j.note ? el('p', { className: 'note', textContent: j.note }) : null,
    el('div', { className: 'actions' }, jobSteps(j)[0], el('button', { className: 'secondary', textContent: 'Szczegóły', onclick: () => openDetail(j.id) }), el('button', { className: 'quiet', textContent: 'Edytuj', onclick: () => openJob(j.id) })));
}
async function loadJobs() {
  ({ jobs, today, tax } = await api('admin/jobs'));
  const planned = jobs.filter(j => j.status === 'planned').reverse(), done = jobs.filter(j => j.status === 'done');
  const open = done.filter(j => !j.paid_at), closed = done.filter(j => j.paid_at);
  const group = (title, list) => (list.length ? [el('h2', { textContent: `${title} (${list.length})` }), ...list.map(jobCard)] : []);
  $('job-list').replaceChildren(
    ...(jobs.length ? [] : [el('p', { className: 'empty', textContent: 'Nie ma jeszcze zleceń. Utwórz je z potwierdzonej rezerwacji albo przyciskiem „Nowe zlecenie”.' })]),
    ...group('Zrobione, czekają na rachunek lub zapłatę', open), ...group('Zaplanowane', planned),
    ...(closed.length ? [el('details', {}, el('summary', { textContent: `Zakończone (${closed.length})` }), ...closed.map(jobCard))] : []));
}

function itemRow(item = { text: '', qty: 1, price: 0 }) {
  const field = (label, props) => el('label', { className: props.className }, label, el('input', { ...props, className: '' }));
  const row = el('div', { className: 'item' },
    field('Usługa', { className: 'item-text', value: item.text, maxLength: 200, required: true }),
    field('Ilość', { className: 'item-qty', type: 'number', min: 1, max: 999, value: item.qty, required: true, inputMode: 'numeric' }),
    field('Cena €', { className: 'item-price', value: item.price ? (item.price / 100).toFixed(2).replace('.', ',').replace(',00', '') : '', inputMode: 'decimal', placeholder: '0' }),
    el('button', { type: 'button', className: 'quiet', textContent: 'Usuń', onclick: () => { row.remove(); showTotal(); showReward(); } }));
  row.querySelector('input').setAttribute('list', 'services');
  return row;
}
const readItems = () => [...$('job-items').children].map(row => {
  const [name, qty, price] = [...row.querySelectorAll('input')].map(i => i.value);
  return { text: name.trim(), qty: Number(qty), price: price.trim() ? cents(price) : 0 };
});
function showTotal() {
  try {
    updateReward();
    $('job-total').textContent = euro(jobTotal({ items: readItems() }));
  } catch { $('job-total').textContent = '?'; }
}
// A price for the usual services, taken from Piotr's price list. It can be changed for every job.
const PRICES = { Innenreinigung: 239, 'Außenpflege': 169, Komplettaufbereitung: 359, Keramikversiegelung: 699, 'Keramikversiegelung mit One-Step-Politur': 849, 'One-Step-Politur': 349, 'Zweistufige Politur': 529, 'Mehrstufige Politur': 799, 'Politur, Keramikversiegelung und Innenreinigung': 1199, Motorraumreinigung: 49, Tierhaarentfernung: 49 };
// Every fifth paid job earns 20 % off. The text is also how the server counts used discounts.
const REWARD = 'Stammkundenrabatt 20 %', STAMPS = 5;
const rewardsLeft = c => Math.floor(c.paid / STAMPS) - c.rewards;
const rowInputs = row => [...row.querySelectorAll('input')];
const rewardRow = () => [...$('job-items').children].find(r => rowInputs(r)[0].value === REWARD);
function updateReward() {
  const row = rewardRow();
  if (!row) return;
  const rest = [...$('job-items').children].filter(r => r !== row).reduce((n, r) => { const [, qty, price] = rowInputs(r); return n + Number(qty.value) * (price.value.trim() ? cents(price.value) : 0); }, 0);
  rowInputs(row)[2].value = (-Math.round(rest * 0.2) / 100).toFixed(2).replace('.', ',');
}
function showReward() {
  const c = clients.find(i => i.id === $('job-client').value), used = !!rewardRow(), left = c ? rewardsLeft(c) : 0;
  $('item-reward').hidden = used || left < 1;
  $('reward-text').hidden = $('item-reward').hidden;
  $('reward-text').textContent = 'Stały klient: ma prawo do 20% rabatu na to zlecenie.';
}
let editedJob = null;
async function openJob(id) {
  editedJob = jobs.find(j => j.id === id) || null;
  ({ clients } = await api('admin/clients'));
  if (!clients.length) {
    openClient(null, 'Zapisz najpierw klienta, potem dodasz zlecenie.');
    return;
  }
  const j = editedJob || { client_id: '', date: today, car: '', plate: '', items: [undefined], note: '' };
  $('job-title').textContent = editedJob ? 'Zlecenie' : 'Nowe zlecenie';
  say(j.invoice_id ? 'Rachunek jest już wystawiony. Zmiany tutaj go nie zmienią.' : '', false, $('job-msg'));
  $('job-client').replaceChildren(el('option', { value: '', textContent: 'Wybierz klienta' }), ...clients.map(c => el('option', { value: c.id, textContent: [c.company, c.name].filter(Boolean).join(', '), selected: c.id === j.client_id })));
  $('job-date').value = j.date;
  $('job-days').value = j.days || 1;
  $('job-half').checked = j.share < 1;
  $('job-size').replaceChildren(...SIZES.map((textContent, value) => el('option', { value, textContent, selected: value === (j.size ?? 1) })));
  $('job-time').value = j.time || '';
  $('job-car').value = j.car;
  $('job-plate').value = j.plate;
  $('job-note').value = j.note;
  $('job-items').replaceChildren(...j.items.map(i => itemRow(i)));
  $('job-delete').hidden = !editedJob || !!j.invoice_id;
  showTotal();
  showReward();
  $('job-dialog').showModal();
}
$('job-new').onclick = e => run(e.target, () => openJob());
$('item-add').onclick = () => { $('job-items').append(itemRow()); $('job-items').lastChild.querySelector('input').focus(); };
$('job-client').onchange = showReward;
$('item-reward').onclick = () => { $('job-items').append(itemRow({ text: REWARD, qty: 1, price: 0 })); showTotal(); showReward(); };
$('job-items').oninput = e => {
  const [name, , price] = rowInputs(e.target.closest('.item'));
  if (e.target === name && PRICES[name.value] && !price.value) price.value = PRICES[name.value];
  showTotal();
};
$('job-dialog').firstElementChild.onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    const body = { client_id: $('job-client').value, date: $('job-date').value, days: Number($('job-days').value), share: $('job-half').checked ? 0.5 : 1, size: Number($('job-size').value), time: $('job-time').value, car: $('job-car').value, plate: $('job-plate').value, note: $('job-note').value, items: readItems(), status: editedJob?.status || 'planned' };
    await api('admin/jobs' + (editedJob ? '/' + editedJob.id : ''), editedJob ? 'PUT' : 'POST', body);
    $('job-dialog').close();
    await reloadView();
    say('Zlecenie zapisane.');
  }, $('job-msg'));
};
$('job-delete').onclick = e => run(e.target, async () => {
  if (!confirm('Usunąć to zlecenie na stałe? Znikną też jego protokół, zdjęcia i karta gwarancyjna.')) return;
  await api('admin/jobs/' + editedJob.id, 'DELETE');
  $('job-dialog').close();
  await openTab('jobs');
}, $('job-msg'));

/* Clients */
function showClients() {
  const q = $('client-search').value.trim().toLowerCase();
  const list = clients.filter(c => !q || [c.name, c.company, c.phone, c.email, c.city].join(' ').toLowerCase().includes(q));
  $('client-search').hidden = clients.length < 2;
  $('client-list').replaceChildren(...(list.length ? list.map(c => el('article', {},
    el('header', {}, el('h3', { textContent: clientName(c) }), el('span', { className: 'meta', textContent: c.jobs ? `Zlecenia: ${c.jobs}` : '' })),
    c.company && c.name ? el('p', { textContent: c.name }) : null,
    el('p', { textContent: [c.street, c.city].filter(Boolean).join(', ') || 'Brak adresu' }),
    el('p', { className: 'meta', textContent: [c.phone, c.email, c.last_date ? 'ostatnio ' + day(c.last_date) : ''].filter(Boolean).join(' · ') }),
    rewardsLeft(c) > 0 ? el('p', {}, badge(['Ma prawo do 20% rabatu', 'good'])) : c.paid ? el('p', { className: 'meta', textContent: `Karta stałego klienta: ${c.paid % STAMPS} z ${STAMPS}` }) : null,
    c.note ? el('p', { className: 'note', textContent: c.note }) : null,
    el('div', { className: 'actions' },
      c.phone ? waLink(c.phone) : null, c.phone ? callLink(c.phone) : null,
      el('button', { className: 'quiet', textContent: 'Edytuj', onclick: () => openClient(c) }))))
    : [el('p', { className: 'empty', textContent: q ? 'Nikogo nie znaleziono.' : 'Nie ma jeszcze klientów. Klient z rezerwacji zapisze się sam, gdy utworzysz z niej zlecenie.' })]));
}
async function loadClients() {
  ({ clients } = await api('admin/clients'));
  showClients();
}
$('client-search').oninput = showClients;
let editedClient = null;
const clientForm = $('client-dialog').firstElementChild;
function openClient(c, hint = '') {
  editedClient = c;
  $('client-title').textContent = c ? 'Klient' : 'Nowy klient';
  say(hint, false, $('client-msg'));
  clientForm.querySelectorAll('[name]').forEach(i => { i.value = c ? c[i.name] : ''; });
  $('client-delete').hidden = !c || c.jobs > 0;
  $('client-dialog').showModal();
}
$('client-new').onclick = () => openClient(null);
clientForm.onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    const body = Object.fromEntries(new FormData(clientForm));
    if (!body.name.trim() && !body.company.trim()) throw new ApiError('Wpisz nazwisko albo firmę.');
    await api('admin/clients' + (editedClient ? '/' + editedClient.id : ''), editedClient ? 'PUT' : 'POST', body);
    $('client-dialog').close();
    await loadClients();
    say('Klient zapisany.');
  }, $('client-msg'));
};
$('client-delete').onclick = e => run(e.target, async () => {
  if (!confirm('Usunąć tego klienta na stałe?')) return;
  await api('admin/clients/' + editedClient.id, 'DELETE');
  $('client-dialog').close();
  await loadClients();
}, $('client-msg'));
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });

/* Invoices */
async function loadInvoices() {
  const { invoices } = await api('admin/invoices');
  const due = invoices.filter(i => i.kind === 'invoice' && !i.cancelled_by && !i.paid_at);
  $('invoice-sum').textContent = !invoices.length ? 'Nie ma jeszcze rachunków. Wystawisz je w zakładce Zlecenia.' :
    due.length ? `Czeka na zapłatę: ${euro(due.reduce((n, i) => n + i.total, 0))} (${due.length})` : 'Wszystkie rachunki są zapłacone.';
  $('invoice-list').replaceChildren(...invoices.map(i => el('li', {}, el('a', { href: '/panel/rechnung.html?id=' + i.id },
    el('span', {}, i.client, el('small', { textContent: i.number + ' · ' + day(i.date) })),
    el('span', { className: 'end' }, el('span', { className: 'price', textContent: euro(i.total) }), badge(i.kind === 'storno' ? ['Storno', 'off'] : i.cancelled_by ? ['Anulowany', 'off'] : i.paid_at ? ['Zapłacony', 'good'] : ['Czeka na zapłatę', 'wait']))))));
}
async function loadInvoiceSettings() {
  const s = await api('admin/invoice-settings');
  $('inv-tax').value = s.taxNumber;
  $('inv-iban').value = s.iban;
  $('inv-bank').value = s.bankName;
  $('inv-days').value = s.payDays;
  $('inv-first').value = s.firstNumber;
}
$('invoice-form').onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    await api('admin/invoice-settings', 'PUT', { taxNumber: $('inv-tax').value, iban: $('inv-iban').value, bankName: $('inv-bank').value, payDays: Number($('inv-days').value), firstNumber: Number($('inv-first').value) });
    say('Zapisane.');
  });
};

Object.assign(loaders, { jobs: loadJobs, clients: loadClients, invoices: loadInvoices, more: async () => {} });
