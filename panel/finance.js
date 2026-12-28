'use strict';
/* Stock, costs and profit. Uses the helpers of panel.js and jobs.js. */
const CATEGORIES = { supplies: 'Środki i materiały', tools: 'Narzędzia i sprzęt', car: 'Auto i paliwo', rent: 'Wynajem i prąd', ads: 'Reklama', insurance: 'Ubezpieczenia i opłaty', other: 'Inne' };
const MONTHS = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
const amountOf = value => { const n = Number(value.replace(/\s/g, '').replace(',', '.')); if (!value.trim() || !Number.isFinite(n) || n < 0) throw new ApiError('Sprawdź ilość. Wpisz na przykład 2 albo 0,5.'); return n; };
const showAmount = n => n.toLocaleString('pl', { maximumFractionDigits: 3 });
const unitName = u => (u === 'Stk' ? 'szt.' : u);
const total = list => list.reduce((n, i) => n + (i.amount ?? i.total), 0);
let stock = [], money = null, year = new Date().getFullYear();

/* Money */
async function loadFinance() {
  [money, { purchases }] = await Promise.all([api('admin/finance/' + year), api('admin/purchases'), loadFiles('costs', 'purchases')]);
  const { income, costs, open, years } = money, isum = total(income), csum = total(costs);
  tax = money.tax;
  $('tax').value = tax;
  $('year').replaceChildren(...years.map(y => el('option', { value: y, textContent: y, selected: y === year })));
  $('year').parentElement.hidden = years.length < 2;
  $('money-sums').replaceChildren(...[['Zostaje po podatku', afterTax(isum - csum)], ['Przychody', isum], ['Koszty', csum], ['Zysk', isum - csum], [`Podatek (${tax}%)`, isum - csum - afterTax(isum - csum)]].map(([k, v], i) => el('div', { className: i ? '' : 'main' }, el('dt', { textContent: k }), el('dd', { textContent: euro(v) }))));
  $('money-open').textContent = open.n ? `Na zapłatę czeka jeszcze ${euro(open.total)} (rachunki: ${open.n}).` : '';
  const used = MONTHS.map((name, m) => {
    const inMonth = list => total(list.filter(i => Number(i.date.slice(5, 7)) === m + 1));
    return { name, income: inMonth(income), costs: inMonth(costs) };
  }).filter(m => m.income || m.costs).reverse();
  $('months-panel').hidden = !used.length;
  $('month-rows').replaceChildren(...used.map(m => el('tr', {}, el('th', { scope: 'row', textContent: m.name }), ...[m.income, m.costs, m.income - m.costs].map(v => el('td', { textContent: euro(v) })))));
  const cats = Object.entries(CATEGORIES).map(([k, name]) => [name, total(costs.filter(c => c.category === k))]).filter(c => c[1]).sort((a, b) => b[1] - a[1]);
  $('cats').replaceChildren(...cats.map(([name, sum]) => el('li', {}, el('span', { textContent: name }), el('span', { className: 'price', textContent: euro(sum) }), el('i', { style: `width:${sum / csum * 100}%` }))));
  $('cats-panel').hidden = !cats.length;
  $('cost-list').replaceChildren(...(costs.length ? costs.map(c => el('li', {}, el('button', { onclick: e => run(e.currentTarget, () => (c.purchase_id ? openPurchase(purchases.find(p => p.id === c.purchase_id)) : openCost(c))) },
    c.purchase_id ? rowPhoto('purchases', c.purchase_id, 'cart') : rowPhoto('costs', c.id, 'money'),
    el('span', {}, c.text, el('small', { textContent: day(c.date) + ' · ' + CATEGORIES[c.category] })), el('span', { className: 'price', textContent: euro(c.amount) })))) : [el('li', { className: 'empty', textContent: 'Nie ma jeszcze kosztów w tym roku.' })]));
  $('export').hidden = !income.length && !costs.length;
}
$('tax-form').onsubmit = e => { e.preventDefault(); run(e.submitter, async () => { await api('admin/tax', 'PUT', { percent: Number($('tax').value) }); await loadFinance(); say('Zapisane.'); }); };
$('year').onchange = () => { year = Number($('year').value); run(null, loadFinance); };
// A German spreadsheet file. A leading ' keeps typed text from running as a formula.
function saveCsv(name, titles, rows) {
  const cell = v => (typeof v === 'number' ? v.toFixed(2).replace('.', ',') : `"${v.replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`);
  const url = URL.createObjectURL(new Blob(['\ufeff' + [titles.join(';'), ...rows.map(r => r.map(cell).join(';'))].join('\r\n')], { type: 'text/csv' }));
  el('a', { href: url, download: name }).click();
  setTimeout(URL.revokeObjectURL, 60000, url);
}
$('export').onclick = () => {
  const names = { supplies: 'Material', tools: 'Werkzeug und Geräte', car: 'Fahrzeug', rent: 'Miete und Strom', ads: 'Werbung', insurance: 'Versicherungen und Gebühren', other: 'Sonstiges' };
  const rows = [...money.income.map(i => [i.date, 'Einnahme', i.number, i.client, i.paid_how === 'cash' ? 'bar' : 'Überweisung', i.total / 100]), ...money.costs.map(c => [c.date, 'Ausgabe', '', c.text, names[c.category], -c.amount / 100])]
    .sort((a, b) => a[0].localeCompare(b[0])).map(([d, ...r]) => [day(d), ...r]);
  saveCsv(`Einnahmen-Ausgaben-${year}.csv`, ['Datum', 'Art', 'Rechnung', 'Text', 'Kategorie / Zahlung', 'Betrag EUR'], rows);
};

/* Costs */
let editedCost = null;
async function openCost(cost, item) {
  ({ stock } = await api('admin/stock'));
  editedCost = cost || null;
  const c = cost || { date: berlinToday(), category: 'supplies', text: item ? item.name : '', amount: 0, stock_id: item?.id, stock_qty: item ? item.pack : null };
  $('cost-title').textContent = cost ? 'Koszt' : item ? 'Zakup do magazynu' : 'Nowy koszt';
  say('', false, $('cost-msg'));
  $('cost-date').value = c.date;
  $('cost-text').value = c.text;
  $('cost-amount').value = c.amount ? (c.amount / 100).toFixed(2).replace('.', ',') : '';
  $('cost-category').replaceChildren(...Object.entries(CATEGORIES).map(([value, textContent]) => el('option', { value, textContent, selected: value === c.category })));
  $('cost-stock').replaceChildren(el('option', { value: '', textContent: 'Nie dodawaj do magazynu' }), ...stock.map(s => el('option', { value: s.id, textContent: `${s.name} (${unitName(s.unit)})`, selected: s.id === c.stock_id })));
  $('cost-stock').parentElement.hidden = !stock.length;
  $('cost-qty').value = c.stock_qty ? showAmount(c.stock_qty) : '';
  $('cost-qty').parentElement.hidden = !$('cost-stock').value;
  $('cost-delete').hidden = !cost;
  showFiles($('cost-files'), 'costs', cost?.id);
  $('cost-dialog').showModal();
}
const berlinToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
$('cost-stock').onchange = () => {
  const s = stock.find(i => i.id === $('cost-stock').value);
  $('cost-qty').parentElement.hidden = !s;
  $('cost-qty').value = s ? showAmount(s.pack) : '';
};
$('cost-dialog').firstElementChild.onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    const body = { date: $('cost-date').value, category: $('cost-category').value, text: $('cost-text').value, amount: cents($('cost-amount').value), stock_id: $('cost-stock').value || null };
    if (body.stock_id) body.stock_qty = amountOf($('cost-qty').value);
    const { id } = await api('admin/costs' + (editedCost ? '/' + editedCost.id : ''), editedCost ? 'PUT' : 'POST', body);
    editedCost = { ...editedCost, id };
    await saveFiles($('cost-files'), 'costs', id);
    $('cost-dialog').close();
    await reloadView();
    say('Koszt zapisany.');
  }, $('cost-msg'));
};
$('cost-delete').onclick = e => run(e.target, async () => {
  if (!confirm('Usunąć ten koszt na stałe?')) return;
  await api('admin/costs/' + editedCost.id, 'DELETE');
  $('cost-dialog').close();
  await reloadView();
}, $('cost-msg'));
$('cost-new').onclick = e => run(e.target, () => openCost());

/* Stock */
// "Starczy na około 6 aut", without a number that would only pretend to be exact
const carsLeft = s => { if (!s.per_car || !s.qty) return ''; const n = Math.floor(s.qty / s.per_car); return n < 1 ? 'Nie starczy na jedno auto' : `Starczy na około ${n > 50 ? 'ponad 50' : n} ${n === 1 ? 'auto' : 'aut'}`.replace('około ponad', 'ponad'); };
const usedUpSoon = s => s.use_by && s.qty && s.use_by <= lastDay(today || new Date().toISOString().slice(0, 10), 15);
let openStockId = null;
// A closed row shows what is there. A tap opens the buttons, so a long list stays short.
function stockCard(s) {
  const step = s.unit === 'Stk' ? 1 : 50;
  const change = (n, label) => el('button', { className: 'secondary', textContent: label, ariaLabel: `${s.name}: ${label}`, disabled: n < 0 && !s.qty, onclick: e => run(e.target, async () => { await api(`admin/stock/${s.id}/use`, 'POST', { change: n }); await loadStock(); }) });
  const row = el('details', { className: 'product', open: openStockId === s.id },
    el('summary', {}, filesOf('stock', s.id).length ? rowPhoto('stock', s.id, 'box') : null, el('span', { className: 'name' }, s.name, s.note ? el('small', { textContent: s.note }) : null, s.place ? el('small', { textContent: s.place }) : null, carsLeft(s) ? el('small', { textContent: carsLeft(s) }) : null, s.use_by && s.qty ? el('small', { textContent: `${s.use_by < today ? 'Po terminie od' : 'Zużyć do'} ${day(s.use_by)}` }) : null, s.planned ? el('small', { textContent: `Zlecenia wezmą ${amountUnit(s.planned, s.unit)}` }) : null, s.coming ? el('small', { textContent: `W drodze ${amountUnit(s.coming, s.unit)}` }) : null),
      el('span', { className: 'end' }, el('span', { className: 'price', textContent: `${showAmount(s.qty)} ${unitName(s.unit)}` }), toBuy(s) ? badge([!s.qty ? 'Brak' : stockLeft(s) < 0 ? 'Nie wystarczy' : 'Kończy się', 'wait']) : usedUpSoon(s) ? badge([s.use_by < today ? 'Po terminie' : 'Zużyj', 'wait']) : null), icon('next')),
    fileRow('stock', s.id),
    el('div', { className: 'actions' }, change(-step, '−' + showAmount(step)), change(step, '+' + showAmount(step)),
      packsToOrder(s) ? null : el('button', { className: 'secondary', textContent: 'Do zamówienia', onclick: e => run(e.target, async () => { await api(`admin/stock/${s.id}/buy`, 'POST', { packs: 1 }); await loadStock(); say(`${s.name} jest na liście „Do zamówienia”.`); }) }),
      s.keep_months ? el('button', { className: 'secondary', textContent: 'Otworzyłem nowe', onclick: e => run(e.target, async () => { await api(`admin/stock/${s.id}/open`, 'POST', {}); await loadStock(); say(`${s.name}: otwarte dzisiaj.`); }) }) : null,
      el('button', { className: 'secondary', textContent: 'Zakup', onclick: e => run(e.target, () => openCost(null, s)) }), el('button', { className: 'quiet', textContent: 'Edytuj', onclick: () => openStock(s) })));
  row.ontoggle = () => { if (row.open) openStockId = s.id; else if (openStockId === s.id) openStockId = null; };
  return row;
}
function showStock() {
  const q = $('stock-search').value.trim().toLowerCase(), list = stock.filter(s => `${s.name} ${s.place || ''}`.toLowerCase().includes(q));
  const group = (title, items) => (items.length ? [el('h2', { textContent: `${title} (${items.length})` }), el('div', { className: 'panel rows' }, ...items.map(stockCard))] : []);
  $('stock-search').hidden = stock.length < 8;
  $('stock-list').replaceChildren(...(list.length ? [...group('Do kupienia', list.filter(toBuy)), ...group('W magazynie', list.filter(s => !toBuy(s) && s.qty)), ...group('Brak, bez przypominania', list.filter(s => !toBuy(s) && !s.qty))] :
    [el('p', { className: 'empty', textContent: stock.length ? 'Nie ma takiego produktu.' : 'Magazyn jest pusty. Dodaj środki, których używasz, a aplikacja pokaże, co się kończy.' })]));
}
async function loadStock() {
  const [list, recipes, mail] = await Promise.all([api('admin/stock'), api('admin/recipes'), api('admin/order-mail'), loadFiles('stock')]);
  ({ stock } = list);
  orderMail = mail;
  showStock();
  showOrder();
  showRecipes(recipes);
}
$('stock-search').oninput = showStock;
let editedStock = null;
// Keeps the exact price of a purchase, which the field shows rounded
function readUnitPrice() {
  const typed = $('stock-price').value.trim() ? cents($('stock-price').value) : 0, pack = amountOf($('stock-pack').value), old = editedStock;
  return old?.id && old.unit === $('stock-unit').value && old.pack === pack && Math.round(old.price * pack) === typed ? old.price : typed / pack;
}
function openStock(s) {
  editedStock = s || null;
  $('stock-title').textContent = s ? 'Produkt' : 'Nowy produkt';
  say('', false, $('stock-msg'));
  $('stock-name').value = s ? s.name : '';
  $('stock-unit').value = s ? s.unit : 'ml';
  $('stock-pack').value = s ? showAmount(s.pack).replace(/\s/g, '') : '';
  $('stock-link').value = s ? s.link : '';
  $('stock-code').value = s ? s.code : '';
  $('stock-qty').value = s ? showAmount(s.qty).replace(/\s/g, '') : '';
  $('stock-min').value = s ? showAmount(s.min_qty).replace(/\s/g, '') : '';
  $('stock-price').value = s?.price ? (s.price * s.pack / 100).toFixed(2).replace('.', ',') : '';
  $('stock-remind').checked = !s || !!s.remind;
  $('stock-note').value = s ? s.note : '';
  $('stock-place').value = s?.place || '';
  $('stock-opened').value = s?.opened || '';
  $('stock-keep').value = s?.keep_months || '';
  $('stock-delete').hidden = !s;
  showFiles($('stock-files'), 'stock', s?.id);
  $('stock-dialog').showModal();
}
$('stock-new').onclick = () => openStock();
$('stock-dialog').firstElementChild.onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    if (!amountOf($('stock-pack').value)) throw new ApiError('Wpisz, ile mieści jedno opakowanie.');
    const { id } = await api('admin/stock' + (editedStock ? '/' + editedStock.id : ''), editedStock ? 'PUT' : 'POST', { name: $('stock-name').value, unit: $('stock-unit').value, qty: amountOf($('stock-qty').value), min_qty: amountOf($('stock-min').value), remind: $('stock-remind').checked, price: readUnitPrice(), pack: amountOf($('stock-pack').value), link: $('stock-link').value.trim(), code: $('stock-code').value, note: $('stock-note').value, place: $('stock-place').value, opened: $('stock-opened').value || null, keep_months: Number($('stock-keep').value) || 0 });
    editedStock = { ...editedStock, id };
    await saveFiles($('stock-files'), 'stock', id);
    $('stock-dialog').close();
    await loadStock();
  }, $('stock-msg'));
};
$('stock-delete').onclick = e => run(e.target, async () => {
  if (!confirm('Usunąć ten produkt z magazynu? Zapisane koszty zostaną.')) return;
  await api('admin/stock/' + editedStock.id, 'DELETE');
  $('stock-dialog').close();
  await loadStock();
}, $('stock-msg'));

Object.assign(loaders, { finance: loadFinance, stock: loadStock });
