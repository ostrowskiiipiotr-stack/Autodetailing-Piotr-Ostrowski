'use strict';
/* Visitor statistics. Uses the helpers of panel.js. */
const DEVICES = { phone: 'Telefon', computer: 'Komputer', tablet: 'Tablet' };
const plural = (n, one, few, many) => `${n.toLocaleString('pl')} ${n === 1 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? few : many}`;
const visitorsText = n => plural(n, 'osoba', 'osoby', 'osób');
let days = 30;

function barList(id, rows) {
  const top = Math.max(...rows.map(r => r[1]), 1);
  $(id).replaceChildren(...rows.map(([name, n]) => el('li', {}, el('span', { textContent: name }), el('span', { className: 'price', textContent: n.toLocaleString('pl') }), el('i', { style: `width:${n / top * 100}%` }))));
  $(id).previousElementSibling.hidden = !rows.length;
}
// One bar per day, or per week and month when days would be too thin to tap
function buckets(from, today, daily) {
  const n = new Map(daily.map(d => [d.date, d.n])), out = [];
  const short = d => day(d).slice(0, 5);
  for (let d = new Date(from + 'T12:00:00Z'), i = 0; d.toISOString().slice(0, 10) <= today; d.setUTCDate(d.getUTCDate() + 1), i++) {
    const iso = d.toISOString().slice(0, 10);
    const start = days <= 30 || (days === 90 ? i % 7 === 0 : i === 0 || iso.endsWith('-01'));
    if (start) out.push({ from: iso, n: 0 });
    const b = out.at(-1);
    b.to = iso;
    b.n += n.get(iso) || 0;
  }
  return out.map(b => ({ ...b, label: b.from === b.to ? longDay(b.from) : `${short(b.from)} – ${short(b.to)}` }));
}
function drawVisitors(data) {
  const list = buckets(data.from, data.today, data.daily), top = Math.max(...list.map(b => b.n), 1);
  const show = b => { $('visit-read').textContent = `${b.label}: ${visitorsText(b.n)}`; $('visit-bars').querySelectorAll('button').forEach((x, i) => x.classList.toggle('on', list[i] === b)); };
  $('visit-bars').replaceChildren(...list.map(b => el('button', { type: 'button', ariaLabel: `${b.label}: ${visitorsText(b.n)}`, onpointerenter: () => show(b), onfocus: () => show(b), onclick: () => show(b) }, el('i', { style: `height:${b.n / top * 100}%` }))));
  $('visit-top').textContent = top.toLocaleString('pl');
  $('visit-axis').replaceChildren(el('span', { textContent: day(list[0].from).slice(0, 5) }), el('span', { textContent: 'dzisiaj' }));
  $('visit-rows').replaceChildren(...[...list].reverse().map(b => el('tr', {}, el('th', { scope: 'row', textContent: b.label }), el('td', { textContent: b.n.toLocaleString('pl') }))));
  show(list.at(-1));
}
async function loadStats() {
  const data = await api('admin/stats/' + days);
  document.querySelectorAll('[data-days]').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.days) === days));
  const of = kind => data.totals.filter(t => t.kind === kind), sum = kind => of(kind).reduce((n, t) => n + t.n, 0), before = kind => data.old.find(o => o.kind === kind)?.n || 0;
  const contacts = ['booking', 'whatsapp', 'call', 'mail'], sums = [['Odwiedzający', sum('visitor'), before('visitor')], ['Wyświetlenia', sum('view'), before('view')], ['Kontakty', contacts.reduce((n, k) => n + sum(k), 0), contacts.reduce((n, k) => n + before(k), 0)]];
  // A comparison is only fair when the whole earlier period was counted
  const compare = data.first && data.first <= data.before;
  $('stat-sums').replaceChildren(...sums.map(([name, n, old], i) => el('div', { className: i ? '' : 'main' }, el('dt', { textContent: name }), el('dd', { textContent: n.toLocaleString('pl') }), compare ? el('dd', { className: 'was', textContent: `wcześniej ${old.toLocaleString('pl')}` }) : null)));
  const visitors = sum('visitor');
  $('stat-empty').hidden = !!visitors;
  $('stat-body').hidden = !visitors;
  if (!visitors) return;
  drawVisitors(data);
  const rate = n => ` (${Math.round(n / visitors * 100)} na 100 osób)`;
  barList('stat-steps', [['Odwiedzający', visitors], ['Użycia kalkulatora' + rate(sum('calc')), sum('calc')], ['Rezerwacje' + rate(sum('booking')), sum('booking')], ['Kliknięcia WhatsApp' + rate(sum('whatsapp')), sum('whatsapp')], ['Kliknięcia telefonu' + rate(sum('call')), sum('call')], ['Kliknięcia e-mail' + rate(sum('mail')), sum('mail')], ['Wejścia na Instagram' + rate(sum('instagram')), sum('instagram')]]);
  barList('stat-sources', of('source').slice(0, 8).map(t => [t.value === 'direct' ? 'Bezpośrednio lub nieznane' : t.value, t.n]));
  barList('stat-services', of('service').map(t => [SERVICES[t.value] || t.value, t.n]));
  barList('stat-devices', of('device').map(t => [DEVICES[t.value] || t.value, t.n]));
  const region = new Intl.DisplayNames('pl', { type: 'region' });
  barList('stat-countries', of('country').slice(0, 6).map(t => [t.value ? region.of(t.value) : 'Nieznany', t.n]));
  const hours = [['Noc (0–6)', 0, 6], ['Rano (6–12)', 6, 12], ['Popołudnie (12–18)', 12, 18], ['Wieczór (18–24)', 18, 24]];
  barList('stat-hours', hours.map(([name, a, b]) => [name, of('hour').filter(t => Number(t.value) >= a && Number(t.value) < b).reduce((n, t) => n + t.n, 0)]));
}
document.querySelectorAll('[data-days]').forEach(b => { b.onclick = () => { days = Number(b.dataset.days); run(null, loadStats); }; });
Object.assign(loaders, { stats: loadStats });
