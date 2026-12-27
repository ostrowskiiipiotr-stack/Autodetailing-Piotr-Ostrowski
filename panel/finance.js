'use strict';
/* Stock, costs and profit. Uses the helpers of panel.js and jobs.js. */
const CATEGORIES = { supplies: 'Środki i materiały', tools: 'Narzędzia i sprzęt', car: 'Auto i paliwo', rent: 'Wynajem i prąd', ads: 'Reklama', insurance: 'Ubezpieczenia i opłaty', other: 'Inne' };
const MONTHS = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
const amountOf = value => { const n = Number(value.trim().replace(',', '.')); if (!value.trim() || !Number.isFinite(n) || n < 0) throw new ApiError('Sprawdź ilość. Wpisz na przykład 2 albo 0,5.'); return n; };
const showAmount = n => n.toLocaleString('pl', { maximumFractionDigits: 3 });
const unitName = u => (u === 'Stk' ? 'szt.' : u);
const total = list => list.reduce((n, i) => n + (i.amount ?? i.total), 0);
let stock = [], money = null, year = new Date().getFullYear();

/* Money */
async function loadFinance() {
  money = await api('admin/finance/' + year);
  const { income, costs, open, years } = money, isum = total(income), csum = total(costs);
  tax = money.tax;
  $('tax').value = tax;
  $('year').replaceChildren(...years.map(y => el('option', { value: y, textContent: y, selected: y === year })));
  $('year').parentElement.hidden = years.length < 2;
  $('money-sums').replaceChildren(...[['Przychody', isum], ['Koszty', csum], ['Zysk', isum - csum], [`Podatek (${tax}%)`, isum - csum - afterTax(isum - csum)], ['Zostaje', afterTax(isum - csum)]].map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: euro(v) }))));
  $('money-open').textContent = open.n ? `Na zapłatę czeka jeszcze ${euro(open.total)} (rachunki: ${open.n}).` : '';
  const used = MONTHS.map((name, m) => {
    const inMonth = list => total(list.filter(i => Number(i.date.slice(5, 7)) === m + 1));
    return { name, income: inMonth(income), costs: inMonth(costs) };
  }).filter(m => m.income || m.costs).reverse();
  $('months').hidden = !used.length;
  $('month-rows').replaceChildren(...used.map(m => el('tr', {}, el('th', { scope: 'row', textContent: m.name }), ...[m.income, m.costs, m.income - m.costs].map(v => el('td', { textContent: euro(v) })))));
  const cats = Object.entries(CATEGORIES).map(([k, name]) => [name, total(costs.filter(c => c.category === k))]).filter(c => c[1]).sort((a, b) => b[1] - a[1]);
  $('cats').replaceChildren(...cats.map(([name, sum]) => el('li', {}, el('span', { textContent: name }), el('span', { className: 'price', textContent: euro(sum) }), el('i', { style: `width:${sum / csum * 100}%` }))));
  $('cats-title').hidden = !cats.length;
  $('cost-list').replaceChildren(...(costs.length ? costs.map(c => el('li', {}, el('button', { onclick: e => run(e.target, () => openCost(c)) },
    el('span', {}, c.text, el('br'), el('span', { className: 'meta', textContent: day(c.date) + ' · ' + CATEGORIES[c.category] })), el('span', { className: 'price', textContent: euro(c.amount) })))) : [el('li', { className: 'empty', textContent: 'Nie ma jeszcze kosztów w tym roku.' })]));
  $('export').hidden = !income.length && !costs.length;
}
$('tax-form').onsubmit = e => { e.preventDefault(); run(e.submitter, async () => { await api('admin/tax', 'PUT', { percent: Number($('tax').value) }); await loadFinance(); say('Zapisane.'); }); };
$('year').onchange = () => { year = Number($('year').value); run(null, loadFinance); };
// A German spreadsheet file for the tax adviser. A leading ' keeps typed text from running as a formula.
$('export').onclick = () => {
  const cell = v => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`, num = c => (c / 100).toFixed(2).replace('.', ',');
  const names = { supplies: 'Material', tools: 'Werkzeug und Geräte', car: 'Fahrzeug', rent: 'Miete und Strom', ads: 'Werbung', insurance: 'Versicherungen und Gebühren', other: 'Sonstiges' };
  const rows = [...money.income.map(i => [i.date, 'Einnahme', i.number, i.client, i.paid_how === 'cash' ? 'bar' : 'Überweisung', num(i.total)]), ...money.costs.map(c => [c.date, 'Ausgabe', '', c.text, names[c.category], num(-c.amount)])]
    .sort((a, b) => a[0].localeCompare(b[0])).map(([d, ...r]) => [cell(day(d)), ...r.slice(0, 4).map(cell), r[4]].join(';'));
  const url = URL.createObjectURL(new Blob(['\ufeffDatum;Art;Rechnung;Text;Kategorie / Zahlung;Betrag EUR\r\n' + rows.join('\r\n')], { type: 'text/csv' }));
  el('a', { href: url, download: `Einnahmen-Ausgaben-${year}.csv` }).click();
  setTimeout(URL.revokeObjectURL, 60000, url);
};

/* Costs */
let editedCost = null;
async function openCost(cost, item) {
  ({ stock } = await api('admin/stock'));
  editedCost = cost || null;
  const c = cost || { date: berlinToday(), category: 'supplies', text: item ? item.name : '', amount: 0, stock_id: item?.id, stock_qty: item ? 1 : null };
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
  $('cost-dialog').showModal();
}
const berlinToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
$('cost-stock').onchange = () => { $('cost-qty').parentElement.hidden = !$('cost-stock').value; };
const reload = () => run(null, $('stock').hidden ? loadFinance : loadStock);
$('cost-dialog').firstElementChild.onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    const body = { date: $('cost-date').value, category: $('cost-category').value, text: $('cost-text').value, amount: cents($('cost-amount').value), stock_id: $('cost-stock').value || null };
    if (body.stock_id) body.stock_qty = amountOf($('cost-qty').value);
    await api('admin/costs' + (editedCost ? '/' + editedCost.id : ''), editedCost ? 'PUT' : 'POST', body);
    $('cost-dialog').close();
    await reload();
    say('Koszt zapisany.');
  }, $('cost-msg'));
};
$('cost-delete').onclick = e => run(e.target, async () => {
  if (!confirm('Usunąć ten koszt na stałe?')) return;
  await api('admin/costs/' + editedCost.id, 'DELETE');
  $('cost-dialog').close();
  await reload();
}, $('cost-msg'));
$('cost-new').onclick = e => run(e.target, () => openCost());

/* Stock */
const toBuy = s => s.remind && s.qty <= s.min_qty;
function stockCard(s) {
  const step = s.unit === 'ml' ? 10 : s.unit === 'Stk' ? 1 : 0.5;
  const change = (n, label) => el('button', { className: 'secondary', textContent: label, ariaLabel: `${s.name}: ${label}`, disabled: n < 0 && !s.qty, onclick: e => run(e.target, async () => { await api(`admin/stock/${s.id}/use`, 'POST', { change: n }); await loadStock(); }) });
  return el('article', {},
    el('header', {}, el('h3', { textContent: s.name }), el('span', { className: 'price', textContent: `${showAmount(s.qty)} ${unitName(s.unit)}` })),
    toBuy(s) ? el('p', { className: 'state due', textContent: s.qty ? 'Kończy się, dokup' : 'Brak, dokup' }) : null,
    s.note ? el('p', { className: 'meta', textContent: s.note }) : null,
    el('div', { className: 'actions' }, change(-step, '−' + showAmount(step)), change(step, '+' + showAmount(step)),
      el('button', { className: 'secondary', textContent: 'Zakup', onclick: e => run(e.target, () => openCost(null, s)) }), el('button', { className: 'secondary', textContent: 'Edytuj', onclick: () => openStock(s) })));
}
function showStock() {
  const q = $('stock-search').value.trim().toLowerCase(), list = stock.filter(s => s.name.toLowerCase().includes(q));
  const group = (title, items) => (items.length ? [el('h2', { textContent: `${title} (${items.length})` }), ...items.map(stockCard)] : []);
  $('stock-search').hidden = stock.length < 8;
  $('stock-list').replaceChildren(...(list.length ? [...group('Do kupienia', list.filter(toBuy)), ...group('W magazynie', list.filter(s => !toBuy(s) && s.qty)), ...group('Brak, bez przypominania', list.filter(s => !toBuy(s) && !s.qty))] :
    [el('p', { className: 'empty', textContent: stock.length ? 'Nie ma takiego produktu.' : 'Magazyn jest pusty. Dodaj środki, których używasz, a aplikacja pokaże, co się kończy.' })]));
}
async function loadStock() {
  ({ stock } = await api('admin/stock'));
  showStock();
}
$('stock-search').oninput = showStock;
let editedStock = null;
// Keeps the exact price of a purchase, which the field shows rounded
function readUnitPrice() {
  const typed = $('stock-price').value.trim() ? cents($('stock-price').value) : 0;
  return editedStock && editedStock.unit === $('stock-unit').value && Math.round(editedStock.price) === typed ? editedStock.price : typed;
}
function openStock(s) {
  editedStock = s || null;
  $('stock-title').textContent = s ? 'Produkt' : 'Nowy produkt';
  say('', false, $('stock-msg'));
  $('stock-name').value = s ? s.name : '';
  $('stock-unit').value = s ? s.unit : 'Stk';
  $('stock-qty').value = s ? showAmount(s.qty).replace(/\s/g, '') : '';
  $('stock-min').value = s ? showAmount(s.min_qty).replace(/\s/g, '') : '1';
  $('stock-price').value = s?.price ? (s.price / 100).toFixed(2).replace('.', ',') : '';
  showPriceUnit();
  $('stock-remind').checked = !s || !!s.remind;
  $('stock-note').value = s ? s.note : '';
  $('stock-delete').hidden = !s;
  $('stock-dialog').showModal();
}
const showPriceUnit = () => { $('stock-price-label').textContent = 'Cena € za 1 ' + unitName($('stock-unit').value); };
$('stock-unit').onchange = showPriceUnit;
$('stock-new').onclick = () => openStock();
$('stock-dialog').firstElementChild.onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    await api('admin/stock' + (editedStock ? '/' + editedStock.id : ''), editedStock ? 'PUT' : 'POST', { name: $('stock-name').value, unit: $('stock-unit').value, qty: amountOf($('stock-qty').value), min_qty: amountOf($('stock-min').value), remind: $('stock-remind').checked, price: readUnitPrice(), note: $('stock-note').value });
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
