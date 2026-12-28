'use strict';
/* Photos and files of all records, receipts and orders, register of tools. Uses the helpers of the other scripts. */

/* Files. The server keeps photos and PDF files, everything else is refused there. */
const MAX_PDF = 1400000, STORAGE = 500;
const files = {};
async function loadFiles(...owners) {
  await Promise.all(owners.map(async owner => { files[owner] = Map.groupBy((await api('admin/files/' + owner)).files, f => f.owner_id); }));
}
const filesOf = (owner, id) => files[owner]?.get(id) || [];
function photoButton(src, className = '') {
  return el('button', { type: 'button', className: 'photo ' + className, ariaLabel: 'Powiększ zdjęcie', onclick: () => { $('photo-large').src = src; $('photo-dialog').showModal(); } }, el('img', { src, alt: '', loading: 'lazy' }));
}
const fileView = f => (f.type === 'image/jpeg' ? photoButton('/api/admin/file/' + f.id) : el('a', { className: 'pdf', href: '/api/admin/file/' + f.id, target: '_blank', rel: 'noopener' }, icon('invoice'), el('span', { textContent: f.name || 'PDF' })));
const fileRow = (owner, id) => (filesOf(owner, id).length ? el('div', { className: 'photos' }, ...filesOf(owner, id).map(fileView)) : null);
// The first photo of a record, for the start of a list row
function rowPhoto(owner, id, sign) {
  const photo = filesOf(owner, id).find(f => f.type === 'image/jpeg');
  return photo ? el('img', { className: 'thumb', src: '/api/admin/file/' + photo.id, alt: '', loading: 'lazy' }) : icon(sign);
}
async function readFile(file) {
  if (file.type !== 'application/pdf') return { name: file.name, type: 'image/jpeg', data: await smallPhoto(file, 1800) };
  if (file.size > MAX_PDF) throw new ApiError('Ten plik PDF jest za duży. Limit to 1,4 MB. Dodaj zamiast niego zdjęcie lub zrzut ekranu.');
  const url = await new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = fail; r.readAsDataURL(file); });
  return { name: file.name, type: file.type, data: url.split(',')[1] };
}
const sendFile = (owner, id, { name, data }) => api('admin/files', 'POST', { owner, owner_id: id, name, data });
// Shows the files of a record with buttons to add and delete. In a dialog new files wait until the record is saved,
// because a new record has no id before. With "instant" they are sent at once.
function showFiles(box, owner, id, instant) {
  const dialog = box.closest('dialog'), msg = dialog?.querySelector('.msg'), submit = dialog?.querySelector('[type=submit]');
  box.waiting = [];
  const remove = action => el('button', { type: 'button', className: 'danger', textContent: 'Usuń', onclick: e => run(e.target, action, msg) });
  const add = list => run(null, async () => {
    if (submit) submit.disabled = true;
    try {
      for (const [i, file] of list.entries()) {
        say(`Przygotowuję plik ${i + 1} z ${list.length}...`, false, msg);
        const ready = await readFile(file);
        if (instant) await sendFile(owner, id, ready); else box.waiting.push(ready);
      }
    } finally {
      if (submit) submit.disabled = false;
      if (instant) await loadFiles(owner);
      draw();
    }
    say('', false, msg);
  }, msg);
  const picker = (label, props, camera) => {
    const input = el('input', { type: 'file', className: 'sr', ...props, onchange: () => { const list = [...input.files]; input.value = ''; add(list); } });
    if (camera) input.setAttribute('capture', 'environment'); // Only a phone browser knows it as a property
    return el('label', { className: 'secondary file' + (camera ? ' camera' : '') }, label, input);
  };
  function draw() {
    box.replaceChildren(
      el('div', { className: 'photos' },
        ...filesOf(owner, id).map(f => el('div', {}, fileView(f), remove(async () => {
          if (!confirm('Usunąć ten plik na stałe?')) return;
          await api('admin/file/' + f.id, 'DELETE');
          await loadFiles(owner);
          draw();
        }))),
        ...box.waiting.map(f => el('div', {}, f.type === 'image/jpeg' ? photoButton('data:image/jpeg;base64,' + f.data) : el('span', { className: 'pdf' }, icon('invoice'), el('span', { textContent: f.name })), remove(async () => {
          box.waiting.splice(box.waiting.indexOf(f), 1);
          draw();
        })))),
      el('div', { className: 'actions' }, picker('Zrób zdjęcie', { accept: 'image/*' }, true), picker('Wybierz plik', { accept: 'image/*,application/pdf', multiple: true })));
  }
  draw();
}
// Sends the waiting files. One that was sent is taken off the list, so a second try does not send it again.
async function saveFiles(box, owner, id) {
  while (box.waiting.length) {
    await sendFile(owner, id, box.waiting[0]);
    box.waiting.shift();
  }
}
async function loadStorage() {
  const used = (await api('admin/files/jobs')).size / 1e6;
  $('storage-text').textContent = `Zajęte ${used.toLocaleString('pl', { maximumFractionDigits: 1 })} MB z ${STORAGE} MB. Zdjęcia są zmniejszane, więc wystarczy na kilkaset sztuk.`;
}

/* Receipts and orders */
const KINDS = { receipt: 'Rachunek ze sklepu', order: 'Zamówienie', other: 'Inny dokument' };
const NO_PURCHASES = { receipt: 'Nie ma jeszcze rachunków. Kliknij „Dodaj” i zrób zdjęcie rachunku.', order: 'Nie ma jeszcze zamówień.', other: 'Tu możesz trzymać na przykład umowy, ubezpieczenie i karty gwarancyjne.' };
let orderMail = {};
const ORDER_STATES = { unpaid: ['Nieopłacone', 'off'], cancelled: ['Anulowane', 'off'] };
let purchases = [], purchaseKind = 'receipt', editedPurchase = null;
const typedMoney = id => ($(id).value.trim() ? cents($(id).value) : 0);
const moneyField = n => (n ? (n / 100).toFixed(2).replace('.', ',') : '');
function showPurchases() {
  const q = $('purchase-search').value.trim().toLowerCase(), all = purchases.filter(p => p.kind === purchaseKind), list = all.filter(p => [p.shop, p.text, p.number, p.note].join(' ').toLowerCase().includes(q));
  document.querySelectorAll('[data-kind]').forEach(b => b.setAttribute('aria-pressed', b.dataset.kind === purchaseKind));
  $('purchase-mail').hidden = purchaseKind !== 'order' || !orderMail.address || !!orderMail.last;
  $('purchase-search').hidden = all.length < 6 && !q;
  $('purchase-list').replaceChildren(...(list.length ? list.map(p => el('li', {}, el('button', { onclick: e => run(e.currentTarget, () => openPurchase(p)) },
    rowPhoto('purchases', p.id, 'invoice'),
    el('span', {}, p.shop, el('small', { textContent: [p.text, p.number].filter(Boolean).join(' · ') }), el('small', { textContent: day(p.date) })),
    el('span', { className: 'end' }, p.amount ? el('span', { className: 'price', textContent: euro(p.amount) }) : null,
      p.kind === 'order' ? badge(p.delivered ? ['Dostarczone', 'good'] : ORDER_STATES[p.status] || ['W drodze', 'wait']) : p.kind === 'receipt' && !filesOf('purchases', p.id).length ? badge(['Bez zdjęcia', 'off']) : null)))) :
    [el('li', { className: 'empty', textContent: q ? 'Niczego nie znaleziono.' : NO_PURCHASES[purchaseKind] })]));
}
async function loadPurchases() {
  [{ purchases }, orderMail] = await Promise.all([api('admin/purchases'), api('admin/order-mail'), loadFiles('purchases')]);
  showPurchases();
}
$('purchase-search').oninput = showPurchases;
document.querySelectorAll('[data-kind]').forEach(b => { b.onclick = () => { purchaseKind = b.dataset.kind; showPurchases(); }; });
function showPurchaseFields() {
  $('purchase-delivered').parentElement.hidden = $('purchase-kind').value !== 'order';
  $('purchase-category').parentElement.hidden = !$('purchase-cost').checked;
}
// Asks once where a product goes that the stock does not know. The next order remembers it.
function linkRow(item, products) {
  const pick = el('select', {}, el('option', { value: '', textContent: 'Nie dodawaj do magazynu' }), el('option', { value: 'new', textContent: 'Dodaj jako nowy produkt' }), ...products.map(s => el('option', { value: s.id, textContent: s.name })));
  pick.dataset.item = item.id;
  return el('label', {}, 'Magazyn: ' + item.name, pick);
}
async function openPurchase(p) {
  const open = (p?.items || []).filter(i => !i.stock_id), products = open.length ? (await api('admin/stock')).stock : [];
  editedPurchase = p || null;
  const v = p || { kind: purchaseKind, date: berlinToday(), shop: '', text: '', number: '', amount: 0, category: purchaseKind === 'receipt' ? 'supplies' : null, note: '' };
  $('purchase-title').textContent = p ? KINDS[p.kind] : 'Nowy dokument';
  say('', false, $('purchase-msg'));
  $('purchase-kind').replaceChildren(...Object.entries(KINDS).map(([value, textContent]) => el('option', { value, textContent, selected: value === v.kind })));
  ['shop', 'text', 'date', 'number', 'note'].forEach(k => { $('purchase-' + k).value = v[k]; });
  $('purchase-amount').value = moneyField(v.amount);
  $('purchase-cost').checked = !!v.category;
  $('purchase-category').replaceChildren(...Object.entries(CATEGORIES).map(([value, textContent]) => el('option', { value, textContent, selected: value === v.category })));
  $('purchase-delivered').checked = !!v.delivered;
  $('purchase-items').hidden = !p?.items?.length;
  $('purchase-items').replaceChildren(...(p?.items || []).map(i => el('div', {}, el('dt', { textContent: (i.packs > 1 ? i.packs + ' × ' : '') + i.name }), el('dd', { textContent: i.amount ? euro(i.amount) : i.unit ? amountUnit(i.qty, i.unit) : '' }))));
  $('purchase-links').hidden = !open.length;
  $('purchase-links').replaceChildren(...open.map(i => linkRow(i, products)));
  $('purchase-arrive').hidden = $('purchase-items').hidden;
  $('purchase-delete').hidden = !p;
  showFiles($('purchase-files'), 'purchases', p?.id);
  showPurchaseFields();
  $('purchase-dialog').showModal();
}
$('purchase-new').onclick = () => openPurchase();
$('purchase-cost').onchange = showPurchaseFields;
$('purchase-kind').onchange = () => {
  if (!editedPurchase) $('purchase-cost').checked = $('purchase-kind').value === 'receipt';
  showPurchaseFields();
};
$('purchase-dialog').firstElementChild.onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    const text = k => $('purchase-' + k).value, counts = $('purchase-cost').checked, amount = typedMoney('purchase-amount');
    if (counts && !amount) throw new ApiError('Wpisz kwotę albo odznacz „Policz jako koszt”.');
    const body = { kind: text('kind'), shop: text('shop'), text: text('text'), date: text('date'), number: text('number'), note: text('note'), amount, category: counts ? text('category') : null, delivered: $('purchase-delivered').checked,
      links: [...document.querySelectorAll('#purchase-links select')].filter(s => s.value).map(s => ({ item: s.dataset.item, stock_id: s.value })) };
    const { id } = await api('admin/purchases' + (editedPurchase ? '/' + editedPurchase.id : ''), editedPurchase ? 'PUT' : 'POST', body);
    editedPurchase = { ...editedPurchase, id };
    await saveFiles($('purchase-files'), 'purchases', id);
    $('purchase-dialog').close();
    purchaseKind = body.kind;
    await reloadView();
    say('Zapisane.');
  }, $('purchase-msg'));
};
$('purchase-delete').onclick = e => run(e.target, async () => {
  if (!confirm('Usunąć ten dokument na stałe? Znikną też jego zdjęcia i koszt, który z niego policzono.')) return;
  await api('admin/purchases/' + editedPurchase.id, 'DELETE');
  $('purchase-dialog').close();
  await reloadView();
}, $('purchase-msg'));

/* Orders from the e-mails of the shop */
async function loadOrderMail() {
  orderMail = await api('admin/order-mail');
  const { address, code, link, last } = orderMail;
  $('mail-panel').hidden = !address;
  if (!address) return;
  $('mail-text').textContent = last ? `Działa. Ostatni mail ze sklepu przyszedł ${new Date(last).toLocaleString('pl', { dateStyle: 'long', timeStyle: 'short' })}.` : 'Zamówienia z Detailing House zapiszą się same: produkty, ceny, wpłata i rachunek PDF.';
  $('mail-code').hidden = !code && !link;
  $('mail-number').textContent = code || 'brak, użyj przycisku';
  $('mail-link').hidden = !link;
  $('mail-link').href = link || '';
  $('mail-address').textContent = address;
  $('mail-steps').open = !last;
}
const copyText = text => e => run(e.target, async () => { await navigator.clipboard.writeText(text()); say('Skopiowane.'); });
$('mail-copy').onclick = copyText(() => orderMail.address);
$('mail-copy-from').onclick = copyText(() => 'kontakt@detailing-house.pl OR biuro@detailing-house.pl');
// The code arrives while the page is open
setInterval(() => { if (currentView === 'settings' && !document.hidden && !$('app').hidden && orderMail.address && !orderMail.last && !orderMail.code) loadOrderMail().catch(() => {}); }, 10000);

/* Tools */
const TOOL_STATES = { used: 'W użyciu', repair: 'W naprawie', gone: 'Sprzedane lub wyrzucone' };
let tools = [], editedTool = null;
function showTools() {
  const q = $('tool-search').value.trim().toLowerCase(), list = tools.filter(t => [t.name, t.brand, t.serial, t.shop].join(' ').toLowerCase().includes(q)), mine = tools.filter(t => t.status !== 'gone');
  $('tool-search').hidden = tools.length < 8;
  $('tool-export').hidden = !tools.length;
  $('tool-sum').textContent = mine.length ? `Liczba narzędzi: ${mine.length}. Wartość przy zakupie: ${euro(mine.reduce((n, t) => n + t.price, 0))}.` : '';
  const row = t => el('li', {}, el('button', { onclick: e => run(e.currentTarget, () => openTool(t)) }, rowPhoto('tools', t.id, 'tool'),
    el('span', {}, [t.name, t.brand].filter(Boolean).join(', '), el('small', { textContent: t.serial ? 'Nr seryjny: ' + t.serial : 'Brak numeru seryjnego' }),
      t.warranty && t.status !== 'gone' ? el('small', { textContent: (t.warranty < berlinToday() ? 'Gwarancja skończyła się ' : 'Gwarancja do ') + day(t.warranty) }) : null),
    t.price ? el('span', { className: 'price', textContent: euro(t.price) }) : null, icon('next')));
  const groups = Object.entries(TOOL_STATES).map(([state, title]) => [title, list.filter(t => t.status === state)]).filter(([, items]) => items.length);
  $('tool-list').replaceChildren(...(groups.length ? groups.flatMap(([title, items]) => [el('h2', { textContent: `${title} (${items.length})` }), el('ul', { className: 'menu' }, ...items.map(row))]) :
    [el('p', { className: 'empty', textContent: tools.length ? 'Nie ma takiego narzędzia.' : 'Nie ma jeszcze narzędzi. Dodaj na przykład polerki, odkurzacz i myjkę, razem ze zdjęciem tabliczki z numerem.' })]));
}
async function loadTools() {
  [{ tools }] = await Promise.all([api('admin/tools'), loadFiles('tools')]);
  showTools();
}
$('tool-search').oninput = showTools;
async function openTool(t) {
  ({ purchases } = await api('admin/purchases'));
  editedTool = t || null;
  $('tool-title').textContent = t ? 'Narzędzie' : 'Nowe narzędzie';
  say('', false, $('tool-msg'));
  ['name', 'brand', 'serial', 'date', 'shop', 'warranty', 'note'].forEach(k => { $('tool-' + k).value = t?.[k] || ''; });
  $('tool-price').value = moneyField(t?.price);
  $('tool-status').replaceChildren(...Object.entries(TOOL_STATES).map(([value, textContent]) => el('option', { value, textContent, selected: value === t?.status })));
  $('tool-purchase').replaceChildren(el('option', { value: '', textContent: 'Nie wybrano' }), ...purchases.map(p => el('option', { value: p.id, textContent: [day(p.date), p.shop, p.text].filter(Boolean).join(', '), selected: p.id === t?.purchase_id })));
  $('tool-purchase').parentElement.hidden = !purchases.length;
  $('tool-delete').hidden = !t;
  showFiles($('tool-files'), 'tools', t?.id);
  $('tool-dialog').showModal();
}
$('tool-new').onclick = e => run(e.currentTarget, () => openTool());
// The chosen receipt fills in what is still empty
$('tool-purchase').onchange = () => {
  const p = purchases.find(i => i.id === $('tool-purchase').value);
  if (!p) return;
  for (const [field, value] of [['date', p.date], ['shop', p.shop], ['price', moneyField(p.amount)]]) $('tool-' + field).value ||= value;
};
$('tool-dialog').firstElementChild.onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    const body = { ...Object.fromEntries(['name', 'brand', 'serial', 'date', 'shop', 'warranty', 'status', 'note'].map(k => [k, $('tool-' + k).value])), price: typedMoney('tool-price'), purchase_id: $('tool-purchase').value || null };
    const { id } = await api('admin/tools' + (editedTool ? '/' + editedTool.id : ''), editedTool ? 'PUT' : 'POST', body);
    editedTool = { ...editedTool, id };
    await saveFiles($('tool-files'), 'tools', id);
    $('tool-dialog').close();
    await reloadView();
    say('Narzędzie zapisane.');
  }, $('tool-msg'));
};
$('tool-delete').onclick = e => run(e.target, async () => {
  if (!confirm('Usunąć to narzędzie i jego zdjęcia na stałe? Jeśli je sprzedałeś, lepiej zmień stan, wtedy zostanie w ewidencji.')) return;
  await api('admin/tools/' + editedTool.id, 'DELETE');
  $('tool-dialog').close();
  await reloadView();
}, $('tool-msg'));
$('tool-export').onclick = () => saveCsv('Werkzeugliste.csv', ['Bezeichnung', 'Marke und Modell', 'Seriennummer', 'Kaufdatum', 'Preis EUR', 'Händler', 'Garantie bis', 'Status', 'Notiz'],
  tools.map(t => [t.name, t.brand, t.serial, t.date ? day(t.date) : '', t.price / 100, t.shop, t.warranty ? day(t.warranty) : '', { used: 'in Gebrauch', repair: 'in Reparatur', gone: 'ausgeschieden' }[t.status], t.note]));

Object.assign(loaders, { purchases: loadPurchases, tools: loadTools });
