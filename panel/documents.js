'use strict';
/* One job in detail: costs and profit, handover protocol, warranty card. Uses the helpers of panel.js, jobs.js and finance.js. */
const PART_TITLES = { arrival: 'Przyjęcie auta', handover: 'Wydanie auta' };
const plain = n => String(n).replace('.', ',');
const jobProfit = (j, material) => jobTotal(j) - material - j.hall - j.other;
const hourly = (profit, hours) => (hours ? euro(Math.round(profit / hours)) + ' za godzinę' : '');
let detailId = null, detail = null;

function openDetail(id) {
  if (detailId !== id) showPart('job-info');
  detailId = id;
  return openTab('job', '#job-' + id);
}
async function loadDetail() {
  if (!detailId) return openTab('jobs');
  const [d, s] = await Promise.all([api('admin/job/' + detailId), api('admin/stock'), loadJobs(), loadFiles('jobs')]);
  detail = d;
  tax = d.tax;
  stock = s.stock;
  const j = d.job;
  $('detail-title').replaceChildren(...[j.car, j.plate && el('span', { className: 'plate', textContent: j.plate })].filter(Boolean));
  $('detail-meta').textContent = daySpan(j.date, j.days) + (j.time ? ', ' + j.time : '');
  showInfo(jobs.find(i => i.id === detailId));
  $('detail-hours').value = j.hours ? plain(j.hours) : '';
  $('detail-hall').value = plain(j.hall / 100);
  $('detail-other').value = j.other ? plain(j.other / 100) : '';
  showFiles($('job-files'), 'jobs', detailId, true);
  showProfit();
  showUse();
  $('protocol').replaceChildren(partView('arrival'), partView('handover'));
  $('protocol-print').hidden = !d.protocol.arrival_at;
  $('protocol-print').href = '/panel/dokument.html?typ=protokoll&id=' + j.id;
  showWarranty();
}

function showInfo(j) {
  if (!j) return; // Older than the 500 jobs of the list
  const c = detail.job, row = (text, value) => el('div', {}, el('dt', { textContent: text }), el('dd', { textContent: value }));
  $('detail-meta').prepend(badge(jobState(j, today)));
  $('detail-next').replaceChildren(...jobSteps(j));
  $('job-facts').replaceChildren(
    el('div', { className: 'panel' }, el('h2', { textContent: 'Klient' }), el('p', {}, el('strong', { textContent: c.company || c.name })), c.company && c.name ? el('p', { textContent: c.name }) : null,
      ...[[c.street, c.city].filter(Boolean).join(', '), c.phone, c.email].filter(Boolean).map(textContent => el('p', { textContent })),
      c.phone ? el('div', { className: 'actions' }, waLink(c.phone), callLink(c.phone)) : null),
    el('div', { className: 'panel' }, el('h2', { textContent: 'Usługi' }), el('dl', { className: 'lines' }, ...j.items.map(i => row((i.qty > 1 ? i.qty + ' × ' : '') + i.text, i.price ? euro(i.qty * i.price) : 'bez ceny')), row('Razem', euro(jobTotal(j))))),
    ...(j.note ? [el('div', { className: 'panel' }, el('h2', { textContent: 'Notatka' }), el('p', { className: 'text', textContent: j.note }))] : []));
}

/* Costs and profit */
function showProfit() {
  const material = detail.use.reduce((n, u) => n + u.cost, 0), j = detail.job, profit = jobProfit(j, material);
  $('detail-sums').replaceChildren(...[['Cena', euro(jobTotal(j))], ['Chemia', euro(material)], ['Zysk', euro(profit)], [`Po podatku (${tax}%)`, euro(afterTax(profit)), hourly(afterTax(profit), j.hours)]]
    .map(([k, v, more]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }), more ? el('dd', { className: 'was', textContent: more }) : null)));
}
$('detail-costs').onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    const money = id => ($(id).value.trim() ? cents($(id).value) : 0);
    await api('admin/job-costs/' + detailId, 'PUT', { hours: $('detail-hours').value.trim() ? amountOf($('detail-hours').value) : 0, hall: money('detail-hall'), other: money('detail-other') });
    await loadDetail();
    say('Koszty zapisane.');
  });
};
function showUse() {
  $('use-list').replaceChildren(...detail.use.map(u => el('li', {}, el('span', {}, u.name, el('small', { textContent: euro(u.cost) + ({ usual: ', szacunek', weighed: ', z wagi' }[u.source] || '') })),
    el('label', {}, el('input', { value: showAmount(u.qty).replace(/\s/g, ''), inputMode: 'decimal', ariaLabel: `${u.name}, ilość`, onchange: e => run(e.target, async () => {
      const qty = amountOf(e.target.value);
      if (!qty) throw new ApiError('Wpisz ilość większą od zera albo usuń ten produkt.');
      await api('admin/use/' + u.id, 'PUT', { qty });
      await loadDetail();
    }) }), unitName(u.unit)),
    el('button', { textContent: 'Usuń', ariaLabel: 'Usuń ' + u.name, onclick: e => run(e.target, async () => {
      await api('admin/use/' + u.id, 'DELETE');
      await loadDetail();
    }) }))));
  const plan = detail.usual.filter(n => !detail.use.some(u => u.stock_id === n.stock_id));
  $('use-plan').hidden = !plan.length;
  $('use-plan').textContent = `Po kliknięciu „Zrobione” odejmie się z magazynu: ${plan.map(n => `${n.name} ${amountUnit(n.qty, n.unit)}`).join(', ')}. Potem możesz to poprawić.`;
  $('use-form').hidden = !stock.length;
  $('use-empty').hidden = !!stock.length;
  $('use-stock').replaceChildren(el('option', { value: '', textContent: 'Wybierz produkt' }), ...stock.map(s => el('option', { value: s.id, textContent: s.name + (s.qty ? '' : ' (brak)') })));
  $('use-qty').value = '';
  showUseUnit();
}
function showUseUnit() {
  const s = stock.find(i => i.id === $('use-stock').value);
  $('use-unit').textContent = s ? `Ile zużyłeś (${unitName(s.unit)})` : 'Ile zużyłeś';
}
$('use-stock').onchange = showUseUnit;
$('use-weigh').onclick = () => openScales(detailId);
$('use-form').onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    await api('admin/use', 'POST', { job_id: detailId, stock_id: $('use-stock').value, qty: amountOf($('use-qty').value) });
    await loadDetail();
  });
};

/* Handover protocol */
function partView(part) {
  const p = detail.protocol, d = p[part], signed = p[part + '_at'], photos = detail.photos.filter(f => f.part === part);
  const title = el('h3', { textContent: PART_TITLES[part] });
  if (part === 'handover' && !p.arrival_at) return el('article', {}, title, el('p', { className: 'meta', textContent: 'Najpierw podpiszcie przyjęcie auta.' }));
  const pictures = el('div', { className: 'photos' }, ...photos.map(f => el('div', {},
    photoButton('/api/admin/photos/' + f.id),
    signed ? null : el('button', { className: 'danger', textContent: 'Usuń', onclick: e => run(e.target, async () => {
      if (!confirm('Usunąć to zdjęcie na stałe?')) return;
      await keepPart(part);
      await api('admin/photos/' + f.id, 'DELETE');
      await loadDetail();
    }) }))));
  if (signed) {
    const facts = part === 'arrival' ? [d.km && `Przebieg: ${d.km} km`, d.none && 'Bez widocznych uszkodzeń', d.damage] : [d.checked && 'Efekt sprawdzony z klientem', d.happy && 'Klient zadowolony', d.note];
    return el('article', {}, title, el('p', { className: 'state', textContent: 'Podpisane ' + new Date(signed).toLocaleString('pl', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Berlin' }) }),
      ...facts.filter(Boolean).map(t => el('p', { textContent: t })), pictures);
  }
  const check = (name, label) => el('label', { className: 'check' }, el('input', { type: 'checkbox', name, checked: !!d[name] }), label);
  const area = (name, label, max) => el('label', {}, label, el('textarea', { name, rows: 3, maxLength: max, value: d[name] || '' }));
  const fields = part === 'arrival'
    ? [el('label', {}, 'Przebieg (km)', el('input', { name: 'km', inputMode: 'numeric', maxLength: 12, value: d.km || '' })), area('damage', 'Uszkodzenia, najlepiej po niemiecku', 2000), check('none', 'Bez widocznych uszkodzeń')]
    : [check('checked', 'Efekt sprawdzony z klientem'), check('happy', 'Klient zadowolony'), area('note', 'Uwagi, najlepiej po niemiecku', 2000)];
  const picker = el('input', { type: 'file', accept: 'image/*', multiple: true, className: 'sr', onchange: () => run(null, async () => {
    await keepPart(part);
    const files = [...picker.files];
    try {
      for (const [i, file] of files.entries()) {
        say(`Zapisuję zdjęcie ${i + 1} z ${files.length}...`);
        await api('admin/photos', 'POST', { job_id: detailId, part, data: await smallPhoto(file) });
      }
    } finally { await loadDetail(); }
    say('Zdjęcia zapisane.');
  }) });
  return el('article', {}, title, el('form', { id: 'part-' + part, className: 'fields', onsubmit: e => { e.preventDefault(); run(e.submitter, async () => { await keepPart(part); say('Zapisane.'); }); } },
    ...fields, pictures, el('div', { className: 'actions' }, el('label', { className: 'secondary file' }, 'Dodaj zdjęcia', picker), el('button', { className: 'secondary', textContent: 'Zapisz' }),
      el('button', { type: 'button', className: 'primary', textContent: 'Do podpisu', onclick: e => run(e.target, async () => {
        const data = readPart(part);
        if (part === 'arrival' && !data.none && !data.damage.trim()) throw new ApiError('Opisz uszkodzenia albo zaznacz, że ich nie ma.');
        if (part === 'arrival' && data.none && data.damage.trim()) throw new ApiError('Opisałeś uszkodzenia i zaznaczyłeś, że ich nie ma. Popraw jedno z nich.');
        await keepPart(part);
        openSign(part, data);
      }) }))));
}
const readPart = part => Object.fromEntries([...$('part-' + part).querySelectorAll('[name]')].map(i => [i.name, i.type === 'checkbox' ? i.checked : i.value]));
const keepPart = part => api('admin/protocol/' + detailId, 'PUT', { part, data: readPart(part) });
// A phone photo has several megabytes. This size still shows scratches and keeps the database small.
async function smallPhoto(file, side = 1400) {
  let image;
  try { image = await createImageBitmap(file); } catch { throw new ApiError('Tego pliku nie da się otworzyć jako zdjęcia.'); }
  const scale = Math.min(1, side / Math.max(image.width, image.height)), canvas = el('canvas', { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL('image/jpeg', 0.72).split(',')[1];
}

/* Signing. The customer reads what was written down, then both sign with a finger. */
const label = ([de, sub]) => [el('strong', { textContent: de }), el('span', { className: 'meta', textContent: sub })];
let pads = [], signing = null;
function pad(text) {
  const box = signatureImage(''), line = box.firstChild;
  let path = '', last = null;
  const point = e => { const r = box.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * 600), Math.round((e.clientY - r.top) / r.height * 200)].map(n => Math.max(0, Math.min(600, n))); };
  box.setAttribute('class', 'pad');
  box.onpointerdown = e => { box.setPointerCapture(e.pointerId); last = point(e); path += `M${last.join(' ')}L${last.join(' ')}`; line.setAttribute('d', path); };
  box.onpointermove = e => {
    if (!last) return;
    const p = point(e);
    if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 3) return;
    path += `L${p.join(' ')}`;
    last = p;
    line.setAttribute('d', path);
  };
  box.onpointerup = box.onpointercancel = () => { last = null; };
  const node = el('div', { className: 'sign' }, el('p', {}, ...label(text)), box, el('button', { type: 'button', className: 'danger', textContent: 'Löschen', onclick: () => { path = ''; line.setAttribute('d', ''); } }));
  return { node, read: () => path };
}
function openSign(part, data) {
  signing = { part, data };
  const row = (t, value) => el('div', {}, el('p', {}, ...label(t)), value ? el('p', { className: 'value', textContent: value }) : null), n = detail.photos.filter(f => f.part === part).length;
  const j = detail.job;
  $('sign-title').textContent = DOC[part][0];
  $('sign-sub').textContent = DOC[part][1];
  $('sign-text').replaceChildren(...[
    row(DOC.customer, [j.company, j.name, j.car, j.plate].filter(Boolean).join(', ')), row(DOC.service, serviceNames(j.items)),
    ...(part === 'arrival' ? [data.km && row(DOC.km, data.km + ' km'), data.none ? row(DOC.none) : row(DOC.damage, data.damage)] : [data.checked && row(DOC.checked), data.happy && row(DOC.happy), data.note && row(DOC.note, data.note)]),
    n && row(DOC.photos, String(n)), part === 'arrival' && row(DOC.things)].filter(Boolean));
  pads = [pad(DOC.signCustomer), pad(DOC.signProvider)];
  $('sign-pads').replaceChildren(...pads.map(p => p.node));
  say('', false, $('sign-msg'));
  $('sign-dialog').showModal();
  $('sign-dialog').scrollTop = 0;
}
$('sign-dialog').firstElementChild.onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    const [customer, provider] = pads.map(p => p.read());
    if (customer.length < 20 || provider.length < 20) throw new ApiError('Brakuje podpisu. Podpisać muszą się obie osoby.');
    await api('admin/protocol/' + detailId, 'PUT', { part: signing.part, sign: true, data: { ...signing.data, customer, provider } });
    $('sign-dialog').close();
    await loadDetail();
    say('Podpisane i zapisane.');
  }, $('sign-msg'));
};

/* Warranty card */
function showWarranty() {
  const w = detail.job.warranty;
  $('warranty-text').textContent = w ? `${w.product}, ${w.months} mies. od ${day(w.date)}${w.care ? '. Przegląd: ' + day(w.care) : ''}` : 'Dla powłoki ceramicznej. Dane klienta i auta wpiszą się same.';
  $('warranty-edit').textContent = w ? 'Zmień' : 'Wypełnij kartę';
  $('warranty-print').hidden = !w;
  $('warranty-print').href = '/panel/dokument.html?typ=garantie&id=' + detail.job.id;
}
$('warranty-edit').onclick = () => {
  const nextYear = new Date(detail.job.date + 'T12:00:00Z');
  nextYear.setUTCFullYear(nextYear.getUTCFullYear() + 1);
  const w = detail.job.warranty || { product: '', layers: '', date: detail.job.date, months: '', km: detail.protocol.arrival.km || '', care: nextYear.toISOString().slice(0, 10) };
  $('warranty-dialog').querySelectorAll('[name]').forEach(i => { i.value = w[i.name]; });
  say('', false, $('warranty-msg'));
  $('warranty-dialog').showModal();
};
$('warranty-dialog').firstElementChild.onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    const w = Object.fromEntries(new FormData(e.target));
    await api('admin/warranty/' + detailId, 'PUT', { ...w, months: Number(w.months) });
    $('warranty-dialog').close();
    await loadDetail();
    say('Karta gwarancyjna zapisana.');
  }, $('warranty-msg'));
};
$('detail-back').onclick = () => openTab('jobs');
$('detail-edit').onclick = e => run(e.target, () => openJob(detailId));

Object.assign(loaders, { job: loadDetail });
