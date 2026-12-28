'use strict';
/* Order list for the shop and the usual consumption per job. Uses the helpers of finance.js and purchases.js. */
const amountUnit = (n, unit) => `${showAmount(n)} ${unitName(unit)}`;
// What is left after the planned jobs, together with what is on its way
const stockLeft = s => s.qty + s.coming - s.planned;
// The same rule as on the server: a wanted product runs low, or the planned jobs need more than there is
const toBuy = s => (!!s.remind && stockLeft(s) <= s.min_qty) || stockLeft(s) < 0;
const packsToOrder = s => s.buy ?? (toBuy(s) ? Math.min(99, Math.max(1, Math.ceil((s.min_qty - stockLeft(s)) / s.pack))) : 0);
const shopLink = s => s.link || 'https://www.detailing-house.pl/szukaj?szukaj=tak&fraza=' + encodeURIComponent(s.name).replace(/%20/g, '+');

/* Order list */
let orderWritten = false; // The order went out by e-mail, so the shop's website will not report it
function showOrder() {
  const list = stock.filter(s => s.buy !== null || toBuy(s)), chosen = list.filter(packsToOrder), sum = chosen.reduce((n, s) => n + s.price * s.pack * packsToOrder(s), 0);
  // A product that nobody needs leaves the list with its last package
  const set = (s, packs) => run(null, async () => { await api(`admin/stock/${s.id}/buy`, 'POST', { packs: packs || toBuy(s) ? packs : null }); await loadStock(); });
  $('order-count').textContent = chosen.length ? ` (${chosen.length})` : '';
  $('order-list').replaceChildren(...(list.length ? list.map(s => {
    const packs = packsToOrder(s), facts = [`Masz ${amountUnit(s.qty, s.unit)}`, s.planned && `zlecenia wezmą ${amountUnit(s.planned, s.unit)}`, s.coming && `w drodze ${amountUnit(s.coming, s.unit)}`].filter(Boolean);
    const step = (n, sign, label) => el('button', { type: 'button', textContent: sign, ariaLabel: `${s.name}: ${label}`, disabled: packs + n < 0 || packs + n > 99, onclick: () => set(s, packs + n) });
    return el('li', { className: packs ? '' : 'none' }, el('div', { className: 'name' }, s.name, el('small', { textContent: facts.join(', ') }), el('a', { href: shopLink(s), target: '_blank', rel: 'noopener', textContent: 'Otwórz w sklepie' })),
      el('div', { className: 'stepper' }, step(-1, '−', 'mniej'), el('output', { textContent: packs }), step(1, '+', 'więcej')));
  }) : [el('li', { className: 'empty', textContent: 'Nic nie trzeba zamawiać. Produkt trafi tu sam, gdy się kończy albo gdy nie wystarczy go na zaplanowane zlecenia.' })]));
  $('order-sum').textContent = chosen.length ? `Razem około ${euro(Math.round(sum))}${chosen.some(s => !s.price) ? ', bez produktów, które nie mają ceny' : ''}.` : '';
  $('order-actions').hidden = !chosen.length;
  // With the shop's e-mails the order saves itself, and a second entry would count it twice
  $('order-done').hidden = !!orderMail.last && !orderWritten;
  $('order-how').textContent = orderMail.last ? 'Zakup na stronie sklepu zapisze się sam. Po wysłaniu maila kliknij „Zamówione, zapisz”.' : 'Po zamówieniu kliknij „Zamówione, zapisz”.';
}
// The mail app opens with the finished text. The owner reads it and sends it himself.
const orderText = () => ['Dzień dobry,', 'chciałbym złożyć kolejne zamówienie. Bardzo proszę o przygotowanie następujących produktów:', stock.filter(packsToOrder).map((s, i) => `${i + 1}. ${s.name}${s.code ? `, nr ${s.code}` : ''}: ${packsToOrder(s)} szt.`).join('\n'),
  'Będę wdzięczny za informację o łącznej kwocie z wysyłką do Niemiec oraz za link do płatności. Jeśli czegoś akurat nie ma albo polecają Państwo coś lepszego, chętnie skorzystam z podpowiedzi.', 'Bardzo dziękuję za Państwa pomoc, zawsze miłą i profesjonalną obsługę.', 'Pozdrawiam serdecznie\nPiotr Ostrowski\ntel. +49 176 4152 8287'].join('\n\n');
$('order-write').onclick = () => {
  location.href = 'mailto:biuro@detailing-house.pl?subject=' + encodeURIComponent('Zamówienie, Piotr Ostrowski') + '&body=' + encodeURIComponent(orderText().replace(/\n/g, '\r\n'));
  orderWritten = true;
  showOrder();
  say('Gdy wyślesz maila, wróć tutaj i kliknij „Zamówione, zapisz”.');
};
$('order-copy').onclick = e => run(e.target, async () => {
  await navigator.clipboard.writeText(stock.filter(packsToOrder).map(s => `${packsToOrder(s)} × ${s.name}${s.code ? ` (nr ${s.code})` : ''}`).join('\n'));
  say('Lista skopiowana.');
});
$('order-done').onclick = e => run(e.target, async () => {
  const items = stock.filter(packsToOrder).map(s => ({ stock_id: s.id, packs: packsToOrder(s) }));
  if (!confirm(`Czy zamówienie w sklepie jest już złożone? Zapiszę je w Zakupach (produkty: ${items.length}).`)) return;
  const { id } = await api('admin/order', 'POST', { items });
  orderWritten = false;
  purchaseKind = 'order';
  await openTab('purchases');
  await openPurchase(purchases.find(p => p.id === id));
  say('Zamówienie zapisane. Jeśli chcesz, wpisz teraz numer i dokładną kwotę.', false, $('purchase-msg'));
});

/* Usual consumption */
const STAGE_NAMES = { wash: 'Mycie z zewnątrz', protect: 'Zabezpieczenie lakieru', interior: 'Wnętrze', decon: 'Oczyszczenie przed polerowaniem i ceramiką', polish: 'Polerowanie, pierwszy etap', finish: 'Polerowanie, wykończenie', coat: 'Powłoka ceramiczna', engine: 'Komora silnika' };
// The services as Piotr calls them. Their real names are German, because they end up on the invoice.
const SERVICE_SHORT = { Innenreinigung: 'wnętrze', 'Außenpflege': 'zewnątrz', Komplettaufbereitung: 'pełny detailing', Keramikversiegelung: 'ceramika', 'Keramikversiegelung mit One-Step-Politur': 'ceramika z One Step', 'One-Step-Politur': 'One Step', 'Zweistufige Politur': '2 etapy', 'Mehrstufige Politur': 'wieloetapowe', 'Politur, Keramikversiegelung und Innenreinigung': 'komplet z ceramiką', Motorraumreinigung: 'mycie silnika' };
function stageForm({ key, services }, recipes) {
  const rows = el('div', {}), pick = el('select', { ariaLabel: 'Dodaj produkt: ' + STAGE_NAMES[key] });
  const used = () => [...rows.children].map(r => r.dataset.id);
  const drawPick = () => pick.replaceChildren(el('option', { value: '', textContent: 'Dodaj produkt' }), ...stock.filter(s => !used().includes(s.id)).map(s => el('option', { value: s.id, textContent: s.name })));
  const add = (s, qty, r) => {
    const row = el('div', { className: 'dose' }, el('label', {}, el('span', { className: 'name' }, s.name, r?.weighed ? el('small', { textContent: r.learned ? `Z wagi: ${amountUnit(r.qty, s.unit)}, to się liczy` : `Zważone zlecenia: ${r.weighed} z 3` }) : null), el('span', {}, el('input', { inputMode: 'decimal', required: true, value: qty ? showAmount(qty).replace(/\s/g, '') : '' }), unitName(s.unit))),
      el('button', { type: 'button', className: 'danger', textContent: 'Usuń', ariaLabel: 'Usuń ' + s.name, onclick: () => { row.remove(); drawPick(); } }));
    row.dataset.id = s.id;
    rows.append(row);
  };
  recipes.filter(r => r.stage === key).forEach(r => add(stock.find(s => s.id === r.stock_id), r.typed ?? r.qty, r));
  drawPick();
  pick.onchange = () => { add(stock.find(s => s.id === pick.value)); drawPick(); rows.lastChild.querySelector('input').focus(); };
  return el('details', { className: 'product' }, el('summary', {}, el('span', { className: 'name' }, STAGE_NAMES[key], el('small', { textContent: 'Pakiety: ' + services.map(n => SERVICE_SHORT[n]).join(', ') })), el('span', { className: 'meta', textContent: rows.children.length || 'pusto' }), icon('next')),
    el('form', { className: 'doses', onsubmit: e => { e.preventDefault(); run(e.submitter, async () => {
      await api('admin/recipes/' + key, 'PUT', { items: [...rows.children].map(r => ({ stock_id: r.dataset.id, qty: amountOf(r.querySelector('input').value) })) });
      await loadStock();
      say('Zapisane.');
    }); } }, rows, pick, el('button', { className: 'primary', textContent: 'Zapisz' })));
}
function showRecipes({ stages, recipes }) {
  $('recipe-list').replaceChildren(...stages.map(s => stageForm(s, recipes)));
}
