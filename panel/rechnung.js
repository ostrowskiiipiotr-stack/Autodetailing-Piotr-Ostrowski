'use strict';
const $ = id => document.getElementById(id);
const id = new URLSearchParams(location.search).get('id');
const day = d => d.split('-').reverse().join('.');
const euro = cents => (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const lines = (node, ...list) => node.replaceChildren(...list.filter(Boolean).flatMap((t, i) => (i ? [document.createElement('br'), t] : [t])));
const ERRORS = { signed_out: 'Zaloguj się w panelu i otwórz rachunek ponownie.', not_found: 'Nie ma takiego rachunku.' };

async function api(path, method = 'GET', body = {}) {
  let res;
  try { res = await fetch('/api/admin/' + path, method === 'GET' ? {} : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('Brak połączenia z internetem.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(ERRORS[data.error] || 'Coś poszło nie tak. Spróbuj ponownie.');
  return data;
}
const run = async action => { $('msg').textContent = ''; try { await action(); } catch (e) { $('msg').textContent = e.message; $('msg').classList.add('error'); } };

function show(inv) {
  const { seller: s, client: c, items, car, plate, serviceDate, payDays, cancels } = inv.data, storno = inv.kind === 'storno';
  document.title = `${storno ? 'Stornorechnung' : 'Rechnung'} ${inv.number}`;
  $('s-company').textContent = s.company;
  lines($('s-address'), s.name, s.street, s.city, s.phone, s.email);
  $('sender').textContent = [s.name, s.street, s.city].join(' · ');
  lines($('recipient'), c.company, c.name, c.street, c.city);
  $('facts').replaceChildren(...[['Rechnungsnummer', inv.number], ['Rechnungsdatum', day(inv.date)], ['Leistungsdatum', day(serviceDate)], ['Fahrzeug', car], ['Kennzeichen', plate]]
    .filter(f => f[1]).flatMap(([k, v]) => [Object.assign(document.createElement('dt'), { textContent: k }), Object.assign(document.createElement('dd'), { textContent: v })]));
  $('title').textContent = document.title;
  $('intro').textContent = storno ? `Hiermit storniere ich die Rechnung ${cancels.number} vom ${day(cancels.date)}.` : 'Für die folgenden Leistungen berechne ich Ihnen:';
  $('rows').replaceChildren(...items.map(i => {
    const tr = document.createElement('tr');
    tr.append(...[i.text, i.qty, euro(i.price), euro(i.qty * i.price)].map(t => Object.assign(document.createElement('td'), { textContent: t })));
    return tr;
  }));
  $('total').textContent = euro(inv.total);
  const bank = s.iban ? ` auf folgendes Konto: ${s.name}, IBAN ${s.iban}${s.bankName ? ', ' + s.bankName : ''}. Verwendungszweck: ${inv.number}` : '';
  $('payment').textContent = storno ? '' : inv.paid_at ? `Betrag am ${day(inv.paid_at)} ${inv.paid_how === 'cash' ? 'bar' : 'per Überweisung'} erhalten. Vielen Dank!` :
    `Bitte zahlen Sie den Gesamtbetrag ${payDays ? `innerhalb von ${payDays} Tagen` : 'sofort nach Erhalt der Rechnung'}${bank}.`;
  $('foot').textContent = `${s.company} · Inhaber: ${s.name} · Steuernummer: ${s.taxNumber}`;
  $('sheet').hidden = $('print').hidden = false;

  const button = (label, cls, action) => Object.assign(document.createElement('button'), { className: cls, textContent: label, onclick: () => run(action) });
  const paid = how => async () => { await api('invoices/' + id, 'PATCH', { paid_how: how }); await load(); };
  $('extra').replaceChildren(...(storno ? [] : inv.cancelled_by ? [Object.assign(document.createElement('a'), { className: 'secondary', textContent: 'Otwórz storno', href: '?id=' + inv.cancelled_by })] : [
    ...(inv.paid_at ? [button('Cofnij zapłatę', 'secondary', paid(null))] : [button('Zapłacone gotówką', 'secondary', paid('cash')), button('Zapłacone przelewem', 'secondary', paid('transfer'))]),
    button('Anuluj rachunek', 'danger', async () => {
      if (!confirm('Anulować ten rachunek? Powstanie Stornorechnung, a do zlecenia wystawisz nowy rachunek.')) return;
      location.href = '?id=' + (await api(`invoices/${id}/cancel`, 'POST')).id;
    })]));
  if (inv.cancelled_by) $('msg').textContent = 'Ten rachunek jest anulowany.';
}
const load = async () => show(await api('invoices/' + encodeURIComponent(id)));
$('print').onclick = () => print();
run(load);
