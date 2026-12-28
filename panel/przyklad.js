'use strict';
/* Example mode: the panel with one invented example of every function. It answers all requests of the page itself,
   so the real data is neither shown nor changed. Loaded before the other scripts, and without effect until switched on. */
const DEMO = 'demo', DEMO_DATA = 'demo-data';
const inDemo = (() => { try { return sessionStorage.getItem(DEMO) === '1'; } catch { return false; } })();
function setDemo(on) {
  sessionStorage.removeItem(DEMO_DATA);
  if (on) sessionStorage.setItem(DEMO, '1'); else sessionStorage.removeItem(DEMO);
  location.replace('/panel/?' + Date.now()); // A new address, so that the page really loads again
}

function demoData() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
  const move = (date, n) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const d = n => move(today, n), weekday = new Date(today + 'T12:00:00Z').getUTCDay(), saturday = n => d((6 - weekday + 7) % 7 + 7 * n);
  const item = (text, price, qty = 1) => ({ text, price: price * 100, qty });
  const job = (id, client_id, date, car, plate, items, more) => ({ id, client_id, booking_id: null, status: 'planned', date, days: 1, share: 1, time: '', car, plate, items, size: 1, used: 0, note: '', hours: 0, hall: 5000, other: 0, warranty: null, use: [], photos: [], protocol: { arrival: {}, arrival_at: null, handover: {}, handover_at: null }, ...more });
  const client = (id, name, company, street, city, phone, email, note, paid) => ({ id, name, company, street, city, phone, email, note, paid, rewards: 0 });
  const signs = { customer: 'M60 120L85 60L110 130L135 70L160 125L190 95L220 120L260 85L300 118L350 100', provider: 'M50 130L70 50L120 60L110 95L75 98M130 120L150 90L170 122L200 85L215 125L260 70L262 128L330 105' };
  const golf = { car: 'VW Golf R', plate: 'HH-XX 100', date: d(-9), items: [item('Komplettaufbereitung', 359)], name: 'Max Mustermann', company: '', phone: '0176 04069001' };
  const picture = name => '../../../' + name; // Leads from the address of a stored photo to a picture of the website
  const booking = (id, status, date, service, days, car, name, more) => ({ id, status, date, days, share: 1, daytime: '', lang: 'de', service, size: 1, cond: 1, price_low: 299, price_high: 299, car, note: '', name, phone: '0176 04069004', email: 'kunde@example.com', job_id: null, ...more });
  const invoice = (id, n, kind, job_id, date, clientId, car, items, more) => ({ id, number: today.slice(0, 4) + '-00' + n, kind, job_id, date, clientId, car, items, cancelled_by: null, paid_at: null, paid_how: null, ...more });
  const product = (id, name, unit, pack, qty, min_qty, price, note = '') => ({ id, name, unit, pack, qty, min_qty, price: price / pack, per_car: 0, use_by: null, note, link: '', code: '', buy: null, remind: 1, place: '', opened: null, keep_months: 0 });
  return {
    today, tax: 30,
    clients: [client('c1', 'Max Mustermann', '', 'Musterweg 1', '20095 Hamburg', '0176 04069001', 'max@example.com', 'Woli kontakt po 17:00', 5), client('c2', 'Anna Beispiel', 'Beispiel GmbH', 'Probeallee 12', '22885 Barsbüttel', '0176 04069002', 'anna@example.com', '', 1), client('c3', 'Jan Przykładowy', '', '', '', '0176 04069003', '', '', 0)],
    bookings: [
      booking('b1', 'new', saturday(3), 'onestep', 2, 'Tesla Model 3', 'Lena Muster', { price_low: 349, price_high: 349, note: 'Kratzer an der Fahrertür' }),
      booking('b2', 'confirmed', saturday(2), 'interior', 1, 'Ford Transit', 'Ola Przykład', { lang: 'pl', size: 2, cond: 2, price_low: 279, price_high: 328 }),
      booking('b3', 'cancelled', saturday(1), 'full', 2, 'Kia Ceed', 'Sam Sample', { lang: 'en' })],
    jobs: [
      job('j1', 'c1', saturday(1), 'BMW X5', 'HH-XX 200', [item('Komplettaufbereitung', 429), item('Tierhaarentfernung', 49)], { days: 2, time: '09:00', note: 'Klucz odbiera żona klienta' }),
      job('j2', 'c3', today, 'Audi A4', 'OD-XX 300', [item('Innenreinigung', 239)], { status: 'done', hours: 10, use: [{ id: 'u1', stock_id: 's2', name: 'Interior Cleaner', unit: 'ml', qty: 80, cost: 56, source: 'usual' }] }),
      job('j3', 'c2', d(-5), 'Mercedes Vito', 'OD-XX 400', [item('Außenpflege', 199)], { status: 'done', hours: 5 }),
      job('j4', 'c1', golf.date, golf.car, golf.plate, golf.items, { status: 'done', hours: 15, other: 1500, days: 2, use: [{ id: 'u2', stock_id: 's1', name: 'Shampoo Neutral', unit: 'ml', qty: 20, cost: 18 }],
        photos: [{ id: picture('photos/rear-before.webp'), part: 'arrival' }, { id: picture('photos/clean.webp'), part: 'handover' }],
        protocol: { arrival: { km: '48500', none: false, damage: 'Kleiner Kratzer an der Stoßstange hinten rechts', about: golf, ...signs }, arrival_at: d(-9) + 'T08:05:00Z', handover: { checked: true, happy: true, note: '', about: golf, ...signs }, handover_at: d(-8) + 'T15:30:00Z' },
        warranty: { product: 'Beispiel-Keramik', layers: '2', date: d(-8), months: 24, km: '48500', care: d(357) } })],
    invoices: [
      invoice('i4', 4, 'invoice', 'j3', d(-4), 'c2', 'Mercedes Vito', [item('Außenpflege', 199)]),
      invoice('i3', 3, 'storno', 'j3', d(-5), 'c2', 'Mercedes Vito', [item('Außenpflege', -169)], { cancels: 'i2' }),
      invoice('i2', 2, 'invoice', 'j3', d(-5), 'c2', 'Mercedes Vito', [item('Außenpflege', 169)], { cancelled_by: 'i3' }),
      invoice('i1', 1, 'invoice', 'j4', d(-8), 'c1', golf.car, golf.items, { paid_at: today, paid_how: 'cash' })],
    settings: { taxNumber: '00/000/00000', iban: 'DE00 0000 0000 0000 0000 00', bankName: 'Musterbank', payDays: 14, firstNumber: 1 },
    stock: [{ ...product('s1', 'Shampoo Neutral', 'ml', 1000, 90, 100, 900, 'Sklep internetowy'), code: 'MS-1001', place: 'Regał 1, półka 2', per_car: 20 }, product('s2', 'Interior Cleaner', 'ml', 5000, 3700, 500, 3500), product('s3', 'Mikrofibry', 'Stk', 10, 24, 10, 1500), { ...product('s4', 'Piana aktywna', 'ml', 5000, 1250, 500, 2450), per_car: 50, place: 'Regał 1, półka 1', opened: d(-355), keep_months: 12, use_by: d(10) }, product('s5', 'Płyn do szyb', 'ml', 1000, 40, 0, 600)],
    containers: [['w1', 's2', 'bottle', 'butelka 0,5 l z atomizerem', '04:a1:b2:01', 62, 10, 471], ['w2', 's1', 'bottle', 'butelka 1 l', '04:a1:b2:02', 85, 0, 175], ['w3', 's2', 'canister', '5 l', null, 210, 0, 3870]]
      .map(([id, stock_id, kind, label, tag, tare, water, weight]) => ({ id, stock_id, kind, label, tag, tare, water, weight, volume: kind === 'bottle' ? (id === 'w1' ? 500 : 1000) : 0, density: 1, fine: 0, history: [] })),
    box: { version: 1, latest: 2, update: false, seen: new Date().toISOString(), last: { tag: '04:a1:b2:09', grams: 34.6, scale: 'small', status: 'unknown', at: new Date().toISOString() } }, chosen: null,
    recipes: [['wash', 's1', 20], ['wash', 's4', 50], ['interior', 's2', 80], ['interior', 's5', 30]].map(([stage, stock_id, qty]) => ({ stage, stock_id, qty, typed: qty, weighed: stock_id === 's2' ? 2 : 0, learned: false })),
    stages: [['wash', 'Außenpflege', 'Komplettaufbereitung', 'One-Step-Politur'], ['interior', 'Innenreinigung', 'Komplettaufbereitung'], ['polish', 'One-Step-Politur']].map(([key, ...services]) => ({ key, services })),
    costs: [{ id: 'k1', date: today, category: 'tools', text: 'Mustershop: Poliermaschine', amount: 19480, stock_id: null, stock_qty: null }, { id: 'k2', date: d(-1), category: 'car', text: 'Paliwo', amount: 6000, stock_id: null, stock_qty: null }],
    purchases: [
      { id: 'p1', kind: 'receipt', date: today, shop: 'Mustershop', text: 'Poliermaschine', number: '1042', amount: 19480, delivered: 0, note: '', cost_id: 'k1' },
      { id: 'p2', kind: 'order', date: d(-1), shop: 'Beispiel-Versand', text: 'Pady polerskie, 6 sztuk', number: 'B-20418', amount: 5490, delivered: 0, note: '', cost_id: null, items: [{ id: 'i1', stock_id: null, name: 'Pady polerskie', packs: 6, qty: 6, amount: 5490 }] },
      { id: 'p4', kind: 'order', date: d(-4), shop: 'Detailing House', text: 'Piana aktywna 5L, Interior Cleaner 5L', number: '10001', amount: 5950, delivered: 0, status: 'paid', note: 'W sklepie: 255,46 zł, kurs 4,2935 (NBP).', cost_id: null, items: [{ id: 'i2', stock_id: 's4', name: 'Piana aktywna 5L', packs: 1, qty: 5000, amount: 2450, unit: 'ml' }, { id: 'i3', stock_id: 's2', name: 'Interior Cleaner 5L', packs: 1, qty: 5000, amount: 3500, unit: 'ml' }] },
      { id: 'p3', kind: 'other', date: d(-30), shop: 'Muster Versicherung', text: 'Ubezpieczenie działalności', number: 'V-77', amount: 0, delivered: 0, note: 'Odnowić za rok', cost_id: null }],
    tools: [
      { id: 't1', name: 'Polerka', brand: 'Muster Pro 15', serial: 'MP15-004217', date: today, price: 19480, shop: 'Mustershop', warranty: d(730), status: 'used', note: '', purchase_id: 'p1' },
      { id: 't2', name: 'Odkurzacz', brand: 'Beispiel WD 5', serial: 'WD5-881', date: d(-200), price: 14900, shop: 'Baumarkt', warranty: d(530), status: 'repair', note: 'Nie włącza się, oddany do serwisu', purchase_id: null }],
    files: [['purchases', 'p1', 'panel/beispiel/beleg.webp'], ['tools', 't1', 'panel/beispiel/typenschild.webp'], ['stock', 's1', 'panel/beispiel/shampoo.webp'], ['jobs', 'j4', 'photos/hood-after.webp']].map(([owner, owner_id, name]) => ({ owner, owner_id, id: picture(name), type: 'image/jpeg', name })),
    calendar: {
      weekdays: [5, 6, 0], holidays: true, fridayFrom: '14:00', perDay: 1, noticeDays: 1, blocked: [saturday(4)], extra: [move(saturday(2), 3)], google: { connected: true, ok: Date.now(), days: 1, dates: [move(saturday(4), 1)] },
      packages: Object.fromEntries(Object.entries({ interior: 1, exterior: 1, full: 2, ceramic: 2, ceramicplus: 3, onestep: 2, twostage: 3, multistage: 4, complete: 4 }).map(([k, days]) => [k, { days, friday: k === 'exterior', perDay: k === 'exterior' ? 2 : 1, notice: days > 3 ? 14 : 0, leave: days > 3, warm: k.startsWith('ceramic') || k === 'complete' }]))
    }
  };
}

// The part of the server that the panel needs, on the examples in "s"
function demoAnswer(s, path, method, body) {
  const [area, id, action] = path.split('/'), get = method === 'GET', fresh = () => 'x' + Math.random().toString(36).slice(2);
  const find = (list, key) => list.find(x => x.id === key), sum = items => items.reduce((n, i) => n + i.qty * i.price, 0);
  const cost = c => ({ ...c, purchase_id: s.purchases.find(p => p.cost_id === c.id)?.id || null });
  const valid = i => i.kind === 'invoice' && !i.cancelled_by, material = j => j.use.reduce((n, u) => n + u.cost, 0);
  // The usual quantities of a job, as in worker/supplies.js
  const usual = j => {
    const need = {};
    for (const r of s.recipes) if (s.stages.find(x => x.key === r.stage)?.services.some(name => j.items.some(i => i.text === name))) need[r.stock_id] = (need[r.stock_id] || 0) + r.qty;
    return Object.entries(need).map(([key, qty]) => { const p = find(s.stock, key); return { stock_id: key, name: p.name, unit: p.unit, qty: Math.ceil(qty * [.85, 1, 1.25, 1.6][j.size ?? 1]) }; });
  };
  const useUp = (j, key, qty) => {
    const p = find(s.stock, key), n = Math.min(qty, p.qty);
    if (!n) return;
    p.qty -= n;
    j.use.push({ id: fresh(), stock_id: key, name: p.name, unit: p.unit, qty: n, cost: Math.round(n * p.price) });
  };
  const client = i => find(s.clients, i.clientId), nextNumber = () => `${s.today.slice(0, 4)}-${String(s.invoices.length + 1).padStart(3, '0')}`;
  const save = (list, extra = {}) => {
    if (method === 'DELETE') { list.splice(list.indexOf(find(list, id)), 1); return { ok: true }; }
    const old = id && find(list, id), record = { ...(old || { id: fresh() }), ...body, ...extra };
    if (old) Object.assign(old, record); else list.unshift(record);
    return { id: record.id };
  };
  if (area === 'auth') return { signedIn: true };
  if (area === 'bookings') {
    if (!get) Object.assign(find(s.bookings, id), body);
    return { bookings: s.bookings, today: s.today };
  }
  if (area === 'jobs') {
    if (get) return { today: s.today, tax: s.tax, jobs: s.jobs.map(j => { const c = find(s.clients, j.client_id), i = s.invoices.find(x => x.job_id === j.id && valid(x)); return { ...j, client_name: c.name, client_company: c.company, phone: c.phone, invoice_id: i?.id, invoice_number: i?.number, paid_at: i?.paid_at, material: material(j), warranty: !!j.warranty }; }).sort((a, b) => b.date.localeCompare(a.date)) };
    const empty = { time: '', plate: '', note: '', status: 'planned', hours: 0, hall: 5000, other: 0, warranty: null, use: [], photos: [], protocol: { arrival: {}, arrival_at: null, handover: {}, handover_at: null } };
    if (body.booking_id) {
      const b = find(s.bookings, body.booking_id), c = { id: fresh(), name: b.name, company: '', street: '', city: '', phone: b.phone, email: b.email, note: '', paid: 0, rewards: 0 };
      if (b.job_id) return { id: b.job_id };
      s.clients.push(c);
      s.jobs.unshift({ ...empty, id: b.job_id = fresh(), client_id: c.id, date: b.date, days: b.days, share: b.share, car: b.car, items: [{ text: 'Innenreinigung', qty: 1, price: 0 }], note: b.note });
      return { id: b.job_id };
    }
    if (method === 'DELETE') return save(s.jobs);
    const { client_id, date, days, share, size, time, car, plate, note, items, status } = body;
    body = { client_id, date, days, share, size, time, car, plate, note, items, status };
    const saved = save(s.jobs, id ? {} : empty), j = find(s.jobs, saved.id);
    if (status === 'done' && !j.used) { usual(j).filter(n => !j.use.some(u => u.stock_id === n.stock_id)).forEach(n => useUp(j, n.stock_id, n.qty)); j.used = 1; }
    return saved;
  }
  if (area === 'job') { const j = find(s.jobs, id), { id: _, note: __, ...c } = find(s.clients, j.client_id); return { tax: s.tax, today: s.today, usual: j.used || j.status === 'done' ? [] : usual(j), job: { ...c, ...j }, use: j.use, photos: j.photos, protocol: j.protocol }; }
  if (area === 'job-costs') { Object.assign(find(s.jobs, id), body); return {}; }
  if (area === 'use') {
    if (method === 'POST') { useUp(find(s.jobs, body.job_id), body.stock_id, body.qty); return {}; }
    const j = s.jobs.find(x => find(x.use, id)), u = find(j.use, id), p = find(s.stock, u.stock_id), qty = method === 'PUT' ? body.qty : 0;
    p.qty = Math.max(0, p.qty + u.qty - qty);
    if (qty) Object.assign(u, { qty, cost: Math.round(qty * p.price) }); else j.use = j.use.filter(x => x !== u);
    return {};
  }
  if (area === 'protocol') {
    const j = find(s.jobs, id), c = find(s.clients, j.client_id);
    j.protocol[body.part] = { ...body.data, about: { ...j, name: c.name, company: c.company, phone: c.phone, protocol: null } };
    if (body.sign) j.protocol[body.part + '_at'] = new Date().toISOString();
    return {};
  }
  if (area === 'warranty') { find(s.jobs, id).warranty = body; return {}; }
  if (area === 'clients') {
    if (!get) return save(s.clients, id ? {} : { paid: 0, rewards: 0 });
    return { clients: s.clients.map(c => { const mine = s.jobs.filter(j => j.client_id === c.id).map(j => j.date).sort(); return { ...c, jobs: mine.length, last_date: mine.at(-1) }; }) };
  }
  if (area === 'invoices') {
    if (get && !id) return { invoices: s.invoices.map(i => ({ ...i, total: sum(i.items), client: client(i).company || client(i).name })) };
    if (get) { const i = find(s.invoices, id), j = find(s.jobs, i.job_id), old = i.cancels && find(s.invoices, i.cancels); return { ...i, total: sum(i.items), data: { seller: { name: 'Piotr Rafał Ostrowski', company: 'Piotr Ostrowski Auto Detailing', street: 'Am Hühnerbruch 33', city: '21354 Bleckede', phone: '+49 176 4152 8287', email: 'ostrowski.autodetailing@gmail.com', ...s.settings }, client: client(i), items: i.items, car: i.car, plate: j?.plate, serviceDate: j?.date || i.date, payDays: s.settings.payDays, cancels: old && { number: old.number, date: old.date } } }; }
    if (method === 'PATCH') { Object.assign(find(s.invoices, id), { paid_how: body.paid_how, paid_at: body.paid_how ? s.today : null }); return {}; }
    const i = { id: fresh(), number: nextNumber(), date: s.today, cancelled_by: null, paid_at: null, paid_how: null };
    if (action === 'cancel') { const old = find(s.invoices, id); old.cancelled_by = i.id; s.invoices.unshift({ ...old, ...i, kind: 'storno', cancels: id, items: old.items.map(x => ({ ...x, price: -x.price })) }); return { id: i.id }; }
    const j = find(s.jobs, body.job_id);
    if (!sum(j.items)) return { error: 'no_price' };
    s.invoices.unshift({ ...i, kind: 'invoice', job_id: j.id, clientId: j.client_id, car: j.car, items: j.items });
    return { id: i.id };
  }
  if (area === 'invoice-settings') { if (!get) Object.assign(s.settings, body); return s.settings; }
  if (area === 'tax') { s.tax = body.percent; return {}; }
  if (area === 'finance') {
    const open = s.invoices.filter(i => valid(i) && !i.paid_at);
    return { tax: s.tax, today: s.today, years: [Number(s.today.slice(0, 4))], open: { n: open.length, total: open.reduce((n, i) => n + sum(i.items), 0) },
      income: s.invoices.filter(i => valid(i) && i.paid_at?.startsWith(id)).map(i => ({ id: i.id, number: i.number, date: i.paid_at, paid_how: i.paid_how, total: sum(i.items), client: client(i).name })), costs: s.costs.filter(c => c.date.startsWith(id)).map(cost) };
  }
  if (area === 'costs') {
    if (method === 'POST' && body.stock_id) find(s.stock, body.stock_id).qty += body.stock_qty;
    return save(s.costs);
  }
  if (area === 'stock') {
    if (get) return { stock: s.stock.map(p => ({ ...p, planned: s.jobs.filter(j => j.status === 'planned').flatMap(usual).filter(n => n.stock_id === p.id).reduce((n, x) => n + x.qty, 0),
      coming: s.purchases.filter(o => !o.delivered).flatMap(o => o.items || []).filter(i => i.stock_id === p.id).reduce((n, i) => n + i.qty, 0) })) };
    if (action === 'buy') { find(s.stock, id).buy = body.packs; return {}; }
    if (action === 'open') { Object.assign(find(s.stock, id), { opened: s.today, use_by: s.today.replace(/^\d+/, y => Number(y) + 1) }); return {}; }
    if (action === 'use') { const p = find(s.stock, id); p.qty = Math.max(0, p.qty + body.change); return {}; }
    return save(s.stock, id ? {} : { buy: null });
  }
  if (area === 'scale') {
    if (id === 'job') s.chosen = body.job_id;
    else if (id === 'update') s.box.update = true;
    else if (id === 'check') s.check = { grams: body.grams, results: {}, due: false };
    else if (id !== 'mix') s.box = method === 'DELETE' ? null : { seen: null, last: null };
    return { code: 'BEISPIELABCD2345' };
  }
  if (area === 'containers') {
    const inside = (c, g) => Math.round(g / (c.density + c.water) * 100) / 100;
    if (get) return { containers: s.containers.map(({ history, ...c }) => { const p = find(s.stock, c.stock_id), w = history.at(-1); return { ...c, name: p.name, unit: p.unit, price: p.price, pack: p.pack, stock_qty: p.qty, last: w ? { kind: w.kind, at: w.at, qty: w.qty, undo: w.after === c.weight } : null }; }), box: s.box, check: s.check || null, chosen: s.chosen,
      recent: s.containers.flatMap(c => c.history.map(w => ({ ...w, name: find(s.stock, c.stock_id).name, unit: find(s.stock, c.stock_id).unit, label: c.label, car: w.job_id && find(s.jobs, w.job_id)?.car }))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8) };
    if (!action) return save(s.containers, id ? {} : { history: [] });
    const c = find(s.containers, id), p = find(s.stock, c.stock_id);
    if (action === 'undo') {
      const w = c.history.pop(), j = w.job_id && find(s.jobs, w.job_id);
      p.qty += w.kind === 'control' ? -w.qty : w.qty;
      if (j) j.use = j.use.filter(u => u.id !== w.use_id);
      c.weight = w.before;
      return {};
    }
    const { kind, weight, closed } = body, used = c.weight - weight, w = { kind, before: c.weight, after: weight, at: new Date().toISOString(), qty: 0, job_id: null };
    if (c.tare && weight < c.tare - 2) return { error: 'too_light' };
    if (kind === 'use' && used < -2) return { error: 'heavier' };
    if (kind === 'refill' && used > 2) return { error: 'lighter' };
    if (kind === 'use' && used > .3) {
      const j = body.job_id && find(s.jobs, body.job_id);
      w.qty = Math.min(p.qty, inside(c, used));
      if (j) for (const u of j.use.filter(x => x.stock_id === p.id && x.source === 'usual')) { p.qty += u.qty; j.use.splice(j.use.indexOf(u), 1); }
      if (j && w.qty) { useUp(j, p.id, w.qty); Object.assign(w, { job_id: j.id, use_id: j.use.at(-1).id }); j.use.at(-1).source = 'weighed'; } else p.qty -= w.qty;
    }
    if (kind === 'control') { w.qty = inside(c, weight - c.tare) + closed * p.pack + s.containers.filter(b => b.stock_id === p.id && b.kind === 'bottle').reduce((n, b) => n + inside(b, b.weight - b.tare), 0) - p.qty; p.qty += w.qty; }
    c.weight = weight;
    c.history.push(w);
    return { qty: w.qty, unit: p.unit, cost: kind === 'use' ? Math.round(w.qty * p.price) : 0 };
  }
  if (area === 'recipes') {
    if (!get) s.recipes = [...s.recipes.filter(r => r.stage !== id), ...body.items.map(i => ({ ...i, stage: id }))];
    return { recipes: s.recipes, stages: s.stages };
  }
  if (area === 'order') {
    const items = body.items.map(i => { const p = find(s.stock, i.stock_id); p.buy = null; return { ...i, name: p.name, unit: p.unit, qty: p.pack * i.packs, amount: 0, price: p.price * p.pack * i.packs }; }), order = { id: fresh(), kind: 'order', date: s.today, shop: 'Detailing House', text: items.map(i => i.name).join(', '), number: '', amount: Math.round(items.reduce((n, i) => n + i.price, 0)), delivered: 0, note: '', cost_id: null, items };
    s.purchases.unshift(order);
    return { id: order.id };
  }
  if (area === 'tools') return get ? { tools: s.tools } : save(s.tools);
  if (area === 'order-mail') return { address: 'zamowienia-przyklad@example.com', code: null, link: null, last: s.today + 'T08:15:00Z' };
  if (area === 'purchases') {
    for (const { item, stock_id } of body?.links || []) {
      const i = find(s.purchases, id).items.find(x => x.id === item);
      if (stock_id === 'new') s.stock.push({ id: i.stock_id = fresh(), name: i.name, unit: 'Stk', pack: 1, qty: 0, min_qty: 0, price: i.amount / i.qty, note: '', link: '', buy: null, remind: 0 });
      else { const p = find(s.stock, stock_id); i.stock_id = stock_id; i.qty = i.packs * p.pack; }
      i.unit = find(s.stock, i.stock_id).unit;
    }
    delete body?.links;
    if (get) return { purchases: s.purchases.map(p => ({ ...p, category: find(s.costs, p.cost_id)?.category || null })) };
    const old = id && find(s.purchases, id);
    if (old?.cost_id) s.costs = s.costs.filter(c => c.id !== old.cost_id);
    if (old && method !== 'DELETE' && !!old.delivered !== body.delivered) for (const i of old.items || []) if (i.stock_id) { const p = find(s.stock, i.stock_id); p.qty = Math.max(0, p.qty + (body.delivered ? i.qty : -i.qty)); }
    const cost_id = body.category ? fresh() : null;
    if (cost_id) s.costs.unshift({ id: cost_id, date: body.date, category: body.category, text: [body.shop, body.text].filter(Boolean).join(': '), amount: body.amount, stock_id: null });
    return save(s.purchases, { cost_id });
  }
  if (area === 'files' && get) return { files: s.files.filter(f => f.owner === id), size: 12400000 };
  if (area === 'file' && method === 'DELETE') { s.files = s.files.filter(f => f.id !== id); return {}; }
  if (area === 'calendar') {
    if (!get) Object.assign(s.calendar, body);
    const from = n => { const d = new Date(s.today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    return { ...s.calendar, next: Object.fromEntries(Object.keys(s.calendar.packages).map(k => [k, [from(20), from(27), from(34)]])) };
  }
  if (area === 'blocked' || area === 'extra') {
    const list = s.calendar[area].filter(d => d !== body.date);
    for (let d = body.date; method === 'POST' && d <= (body.to || body.date); d = new Date(Date.parse(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10)) if (!list.includes(d)) list.push(d);
    s.calendar[area] = list.sort();
    return {};
  }
  if (area === 'stats') {
    const days = Number(id), date = n => new Date(Date.parse(s.today + 'T12:00:00Z') - n * 864e5).toISOString().slice(0, 10);
    const daily = Array.from({ length: days }, (_, i) => ({ date: date(days - 1 - i), n: 3 + (i * 7 + (i % 5) * 4) % 13 })), visitors = daily.reduce((n, x) => n + x.n, 0);
    const shares = [['visitor', '', 1], ['view', '', 1.8], ['calc', '', .3], ['booking', '', .03], ['whatsapp', '', .06], ['call', '', .03], ['mail', '', .01], ['instagram', '', .08], ['source', 'google.com', .5], ['source', 'instagram.com', .3], ['source', 'direct', .2], ['service', 'full', .12], ['service', 'interior', .1], ['device', 'phone', .7], ['device', 'computer', .3], ['country', 'DE', .9], ['country', 'PL', .1], ['hour', '9', .3], ['hour', '15', .3], ['hour', '20', .4]];
    return { from: daily[0].date, today: s.today, before: daily[0].date, first: s.today, old: [], daily, totals: shares.map(([kind, value, n]) => ({ kind, value, n: Math.max(1, Math.round(visitors * n)) })) };
  }
  return { error: 'example' };
}

if (inDemo) {
  document.documentElement.classList.add('demo');
  delete window.PushManager; // The real notifications of this device stay as they are
  const real = window.fetch;
  window.fetch = async (url, { method = 'GET', body } = {}) => {
    const path = /^\/api\/(?:admin\/)?(.*)$/.exec(url)?.[1];
    if (path === undefined) return real(url);
    const s = JSON.parse(sessionStorage.getItem(DEMO_DATA)) || demoData();
    let answer;
    try { answer = demoAnswer(s, decodeURIComponent(path), method, body ? JSON.parse(body) : {}); } catch (e) { console.error(e); answer = { error: 'example' }; }
    sessionStorage.setItem(DEMO_DATA, JSON.stringify(s));
    return new Response(JSON.stringify(answer), { status: answer.error ? 409 : 200 });
  };
  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div'), button = document.createElement('button');
    bar.className = 'demo-bar';
    bar.lang = 'pl';
    button.textContent = 'Wróć do moich danych';
    button.onclick = () => setDemo(false);
    bar.append('To są przykłady, nie Twoje dane.', button);
    document.body.prepend(bar);
  });
  // Nobody is called or written to by accident
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="tel:"], a[href^="https://wa.me/"]');
    if (!a) return;
    e.preventDefault();
    say(a.href.startsWith('tel:') ? 'Tu telefon zadzwoni do klienta.' : 'Tu otworzy się WhatsApp z klientem, a przy potwierdzonej rezerwacji także z gotową wiadomością.');
  }, true);
}
