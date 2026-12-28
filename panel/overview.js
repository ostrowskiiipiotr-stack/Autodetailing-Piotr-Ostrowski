'use strict';
/* Start page and month view. Uses the helpers of the other scripts. */

// Jobs and bookings in one list. A booking that became a job is only listed as the job.
function appointments(jobList, bookings, today) {
  return [
    ...jobList.map(j => ({ date: j.date, days: j.days, time: j.time, car: j.car, info: [serviceNames(j.items), j.client_company || j.client_name], state: jobState(j, today), open: () => openDetail(j.id) })),
    ...bookings.filter(b => !b.job_id && ['new', 'confirmed'].includes(b.status)).map(b => ({ date: b.date, days: b.days, time: DAYTIMES[b.daytime] || '', car: b.car, info: [SERVICES[b.service] || b.service, b.name], state: bookingState(b, today), ask: b.status === 'new', open: () => openTab('bookings') }))
  ].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
}
const dateText = (d, options) => new Intl.DateTimeFormat('pl', { ...options, timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
const capital = s => s[0].toUpperCase() + s.slice(1);
const appointmentRow = a => el('li', {}, el('button', { onclick: a.open },
  el('span', { className: 'date' }, el('b', { textContent: Number(a.date.slice(8)) }), dateText(a.date, { month: 'short' })),
  el('span', {}, a.car, el('small', { textContent: dateText(a.date, { weekday: 'long' }) + (a.days > 1 ? ` (${a.days} dni)` : '') + (a.time ? ', ' + a.time : '') }), el('small', { textContent: a.info.filter(Boolean).join(' · ') }),
    a.state[1] === 'plan' ? null : el('small', {}, badge(a.state))), icon('next')));
const emptyRow = textContent => el('li', { className: 'empty', textContent });

/* Start */
async function loadHome() {
  const [{ bookings }, list, { stock: products }, { taxNumber }, bought] = await Promise.all([api('admin/bookings'), api('admin/jobs'), api('admin/stock'), api('admin/invoice-settings'), api('admin/purchases')]);
  const finances = await api('admin/finance/' + list.today.slice(0, 4));
  ({ jobs, today, tax } = list);
  $('home-date').textContent = capital(longDay(today));

  const open = bookings.filter(b => !b.job_id), waiting = open.filter(b => b.status === 'new'), past = open.filter(b => b.status === 'confirmed' && lastDay(b.date, b.days) < today);
  const late = jobs.filter(j => j.status === 'planned' && lastDay(j.date, j.days) < today), unbilled = jobs.filter(j => j.status === 'done' && !j.invoice_id), buy = products.filter(toBuy), onTheWay = bought.purchases.filter(p => p.kind === 'order' && !p.delivered && !ORDER_STATES[p.status]);
  const names = rows => rows.slice(0, 3).map(r => r.car || r.name || r.shop).join(', ') + (rows.length > 3 ? ` i ${rows.length - 3} więcej` : '');
  const task = (sign, title, text, n, action) => el('li', {}, el('button', { onclick: action }, icon(sign), el('span', {}, title, el('small', { textContent: text })), n ? el('span', { className: 'count', textContent: n }) : null, icon('next')));
  const jobTask = (sign, title, rows) => (rows.length ? [task(sign, title, names(rows), rows.length, () => (rows.length === 1 ? openDetail(rows[0].id) : openTab('jobs')))] : []);
  const tasks = [
    ...(waiting.length ? [task('inbox', 'Potwierdź rezerwacje', names(waiting), waiting.length, () => openTab('bookings'))] : []),
    ...(past.length ? [task('inbox', 'Zamknij minione terminy', names(past), past.length, () => openTab('bookings'))] : []),
    ...jobTask('check', 'Zamknij minione zlecenia', late),
    ...jobTask('invoice', 'Wystaw rachunek', unbilled),
    ...(finances.open.n ? [task('money', 'Czekasz na zapłatę', euro(finances.open.total), finances.open.n, () => openTab('invoices'))] : []),
    ...(buy.length ? [task('box', 'Dokup do magazynu', names(buy), buy.length, () => openTab('stock'))] : []),
    ...(onTheWay.length ? [task('cart', 'Zamówienia w drodze', names(onTheWay), onTheWay.length, () => { purchaseKind = 'order'; openTab('purchases'); })] : []),
    ...(taxNumber ? [] : [task('settings', 'Uzupełnij dane do rachunku', 'Bez Steuernummer nie wystawisz rachunku', 0, () => openTab('settings'))])
  ];
  $('todo').replaceChildren(...(tasks.length ? tasks : [emptyRow('Wszystko zrobione. Nic na Ciebie nie czeka.')]));

  const next = appointments(jobs.filter(j => j.status === 'planned'), bookings, today).filter(a => lastDay(a.date, a.days) >= today).slice(0, 5);
  $('upcoming').replaceChildren(...(next.length ? next.map(appointmentRow) : [emptyRow('Nie ma zaplanowanych terminów.')]));

  const month = today.slice(0, 7), inMonth = rows => total(rows.filter(r => r.date.startsWith(month))), income = inMonth(finances.income), costs = inMonth(finances.costs);
  $('home-month').textContent = 'Pieniądze: ' + dateText(today, { month: 'long' });
  $('home-sums').replaceChildren(...[['Zostaje po podatku', afterTax(income - costs)], ['Przychody', income], ['Koszty', costs]].map(([k, v], i) => el('div', { className: i ? '' : 'main' }, el('dt', { textContent: k }), el('dd', { textContent: euro(v) }))));
}
$('home-job').onclick = e => run(e.currentTarget, () => openJob());
$('home-cost').onclick = e => run(e.currentTarget, () => openCost());

/* Month */
let calendarData = null, shownMonth = '', shownDay = '';
function showMonth(settings, list, now) {
  calendarData = { settings, list, now };
  shownDay ||= now;
  shownMonth ||= now.slice(0, 7);
  drawMonth();
}
const onDay = d => calendarData.list.filter(a => a.date <= d && d <= lastDay(a.date, a.days));
function drawMonth() {
  const { settings: s, now } = calendarData, first = shownMonth + '-01', weekday = new Date(first + 'T12:00:00Z').getUTCDay();
  const dates = Array.from({ length: 31 }, (_, i) => lastDay(first, i + 1)).filter(d => d.startsWith(shownMonth));
  $('month-title').textContent = capital(dateText(first, { month: 'long', year: 'numeric' }));
  $('month-grid').replaceChildren(...dates.map((d, i) => {
    const items = onDay(d), shut = s.blocked.includes(d) || s.google.dates.includes(d), extra = s.extra.includes(d);
    const spoken = [longDay(d), ...items.map(a => a.car), shut && 'zajęty', extra && 'dodatkowo wolny'].filter(Boolean).join(', ');
    const button = el('button', { type: 'button', ariaLabel: spoken, className: [shut && 'shut', extra && 'extra', d === now && 'now', d < now && 'gone'].filter(Boolean).join(' '), onclick: () => { shownDay = d; drawMonth(); } },
      el('b', { textContent: i + 1 }), ...items.slice(0, 3).map(a => el('i', { className: a.ask ? 'ask' : 'job', textContent: a.car })));
    button.setAttribute('aria-pressed', d === shownDay);
    if (!i) button.style.gridColumnStart = (weekday + 6) % 7 + 1;
    return button;
  }));
  drawDay();
}
function drawDay() {
  const { settings: s, now } = calendarData, d = shownDay, items = onDay(d), blocked = s.blocked.includes(d);
  const facts = [blocked && 'Dzień oznaczony jako zajęty, klienci go nie zarezerwują.', s.google.dates.includes(d) && 'Zajęty przez wpis w Kalendarzu Google.', s.extra.includes(d) && 'Dodatkowy wolny dzień, klienci mogą go rezerwować.'].filter(Boolean);
  $('month-day').replaceChildren(el('h2', { textContent: capital(longDay(d)) }), ...facts.map(textContent => el('p', { textContent })),
    el('ul', { className: 'menu' }, ...(items.length ? items.map(appointmentRow) : [emptyRow('Nic nie zaplanowano.')])),
    ...(d < now ? [] : [el('div', { className: 'actions' }, el('button', { className: 'secondary', textContent: blocked ? 'Zwolnij ten dzień' : 'Oznacz jako zajęty', onclick: e => run(e.target, async () => {
      await api('admin/blocked', blocked ? 'DELETE' : 'POST', { date: d });
      await loadCalendar();
    }) }))]));
}
function moveMonth(step) {
  const d = new Date(shownMonth + '-15T12:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + step);
  shownMonth = d.toISOString().slice(0, 7);
  drawMonth();
}
$('month-prev').onclick = () => moveMonth(-1);
$('month-next').onclick = () => moveMonth(1);

Object.assign(loaders, { home: loadHome });
