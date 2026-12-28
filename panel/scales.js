'use strict';
/* Bottles on the scale: scan the tag, type what the scale shows, and the consumption goes to the job. Uses the helpers of finance.js and supplies.js. */
let containers = [], weighJob = '', weighed = null, editedContainer = null, scaleBox = null, recentWeighings = [], checkWeight = null;
const grams = n => showAmount(Math.round(n * 10) / 10) + ' g';
const typed = n => showAmount(n).replace(/\s/g, '');
const round2 = n => Math.round(n * 100) / 100;
// The same calculation as on the server
const concentrateOf = (g, c) => { const ml = g / (c.density + c.water); return round2(c.unit === 'g' ? ml * c.density : ml); };
// The mixture in the bottle: concentrate and its water
const mixtureOf = (g, c) => g * (1 + c.water) / (c.density + c.water);
// Hundredths matter only for a coating of 30 ml
const short = n => (n < 10 ? n : Math.round(n));
const describe = (g, c) => { const n = amountUnit(short(concentrateOf(g, c)), c.unit); return c.water ? `${showAmount(Math.round(mixtureOf(g, c)))} ml płynu, czyli ${n} koncentratu` : n; };
const containerName = c => [c.label, c.kind === 'canister' ? 'kanister' : c.water ? `1:${showAmount(c.water)}` : 'bez rozcieńczania'].filter(Boolean).join(', ');

/* NFC. Only Chrome on Android can read tags, everywhere else the bottle is chosen from the list. */
const nfcReady = 'NDEFReader' in window;
let reader = null, onTag = null;
async function startReading() {
  if (reader) return;
  const control = new AbortController(), nfc = new NDEFReader();
  try { await nfc.scan({ signal: control.signal }); } catch (e) {
    throw new ApiError(e.name === 'NotAllowedError' ? 'Telefon nie pozwolił czytać znaczników. Zezwól na NFC dla tej strony.' : e.name === 'NotReadableError' ? 'Włącz NFC w ustawieniach telefonu.' : 'Ten telefon nie czyta znaczników. Wybierz butelkę z listy.');
  }
  reader = control;
  nfc.onreading = e => { if (e.serialNumber && onTag) onTag(e.serialNumber.toLowerCase()); };
  nfc.onreadingerror = () => say('Nie udało się odczytać znacznika. Przyłóż go jeszcze raz.', true, document.querySelector('dialog[open] .msg') || $('msg'));
}
function stopReading() { reader?.abort(); reader = null; showReading(); }
function showReading() {
  $('weigh-scan').hidden = !nfcReady || !!reader;
  $('weigh-scan-text').textContent = !nfcReady ? 'To urządzenie nie czyta znaczników. Wybierz butelkę z listy.' : reader ? 'Przyłóż telefon do znacznika na butelce.' : '';
}
// A tag that was held to the phone while the list is open
function findTag(tag) {
  if (currentView !== 'weigh' || $('container-dialog').open) return;
  const c = containers.find(i => i.tag === tag);
  if (c) { openWeigh(c); return; }
  if ($('weigh-dialog').open) { say('Tego znacznika nie ma na żadnej butelce.', true, $('weigh-msg')); return; }
  openContainer(null, tag);
  say('Nowy znacznik. Wpisz, do której butelki należy.', false, $('container-msg'));
}
$('weigh-scan').onclick = e => run(e.target, async () => { onTag = findTag; await startReading(); showReading(); });
$('container-scan').onclick = e => run(e.target, async () => {
  onTag = tag => { $('container-tag').value = tag; onTag = findTag; $('container-untag').hidden = false; say('Znacznik odczytany. Zapisz butelkę.', false, $('container-msg')); };
  await startReading();
  showReading();
  say('Przyłóż telefon do znacznika.', false, $('container-msg'));
}, $('container-msg'));
$('container-untag').onclick = () => { $('container-tag').value = ''; $('container-untag').hidden = true; };
$('container-dialog').addEventListener('close', () => { onTag = findTag; });
// Reading stops with the view, so that a tag elsewhere does nothing
document.addEventListener('click', () => setTimeout(() => { if (reader && currentView !== 'weigh') stopReading(); }));
window.addEventListener('popstate', () => { if (reader && currentView !== 'weigh') stopReading(); });

/* List */
function containerRow(c) {
  const left = c.tare ? `W środku ${describe(Math.max(0, c.weight - c.tare), c)}` : `Ostatnio ${grams(c.weight)}`;
  return el('li', {}, el('button', { onclick: () => openWeigh(c) }, icon(c.kind === 'canister' ? 'box' : 'scale'),
    el('span', {}, c.name, el('small', { textContent: containerName(c) }), el('small', { textContent: left + (c.tag ? '' : ' · bez znacznika') })), icon('next')));
}
function showContainers() {
  const q = $('weigh-search').value.trim().toLowerCase(), list = containers.filter(c => `${c.name} ${c.label}`.toLowerCase().includes(q));
  const group = (title, items) => (items.length ? [el('h2', { textContent: title }), el('ul', { className: 'menu' }, ...items.map(containerRow))] : []);
  $('weigh-search').hidden = containers.length < 8;
  $('weigh-ready').hidden = !containers.length;
  $('weigh-empty').hidden = !!containers.length;
  $('weigh-empty').textContent = stock.some(s => s.unit !== 'Stk') ? 'Dodaj pierwszą butelkę: wybierz produkt, wpisz rozcieńczenie i zważ ją. Potem po każdym zleceniu wystarczy jedno ważenie.' : 'Dodaj najpierw produkty w Magazynie. Potem przypiszesz do nich butelki.';
  $('container-list').replaceChildren(...(list.length ? [...group('Butelki', list.filter(c => c.kind === 'bottle')), ...group('Kanistry', list.filter(c => c.kind === 'canister'))] : [el('p', { className: 'empty', textContent: 'Nie ma takiej butelki.' })]));
}
// The job of today is chosen by its date, otherwise one that ended yesterday. A choice made by hand counts until the next day.
let jobChosen = false;
const jobByDate = begun => {
  const on = date => begun.filter(j => j.date <= date && lastDay(j.date, j.days) >= date), now = on(today), list = now.length ? now : on(lastDay(today, 0));
  return { job: list.find(j => j.status === 'planned') || list[0], several: list.length > 1 };
};
function showWeighJobs() {
  const begun = jobs.filter(j => j.date <= today).slice(0, 30), auto = jobByDate(begun), byHand = jobChosen && (!weighJob || jobs.some(j => j.id === weighJob));
  if (!byHand) weighJob = auto.job?.id || '';
  const chosen = jobs.find(j => j.id === weighJob), list = chosen && !begun.includes(chosen) ? [chosen, ...begun] : begun;
  $('weigh-job').replaceChildren(...list.map(j => el('option', { value: j.id, textContent: `${j.car}${j.plate ? ` (${j.plate})` : ''}, ${day(j.date)}`, selected: j.id === weighJob })), el('option', { value: '', textContent: 'Bez zlecenia, tylko odejmij z magazynu', selected: !weighJob }));
  $('weigh-job-text').textContent = byHand ? 'Wybrane ręcznie, tylko na dzisiaj.' : auto.several ? 'W tym dniu masz więcej niż jedno auto. Sprawdź, czy wybrane jest właściwe.' : auto.job ? 'Wybrane samo po dacie zlecenia.' : 'Nie ma zlecenia na dzisiaj ani na wczoraj.';
}
async function loadScales() {
  const [c, s] = await Promise.all([api('admin/containers'), api('admin/stock'), loadJobs()]);
  ({ containers, box: scaleBox, recent: recentWeighings, check: checkWeight } = c);
  jobChosen = c.chosen !== null;
  if (jobChosen) weighJob = c.chosen;
  ({ stock } = s);
  showWeighJobs();
  showContainers();
  showBox();
  showReading();
}
// The server keeps the choice, because the scale on the shelf uses it too
const chooseJob = id => api('admin/scale/job', 'PUT', { job_id: id });
async function openScales(jobId) { await chooseJob(jobId); return openTab('weigh'); }
$('weigh-job').onchange = e => run(null, async () => {
  try { await chooseJob(e.target.value); } finally { await loadScales(); }
});
$('weigh-search').oninput = showContainers;

let checkedTag = ''; // Its tag is known from now on, although the last weighing did not know it
/* The scale on the shelf, which reads the tag and sends the weight by itself */
const BOX_STATUS = {
  unknown: 'Tego znacznika nie ma na żadnej butelce.', small: 'Ta butelka należy na mały blat. Zważ ją tam.', control: 'Kanister zważony, stan w magazynie poprawiony.', light: 'Pokazała mniej, niż waży pusta butelka. Zważ ją jeszcze raz.', same: 'Waga bez zmian, nic nie zapisano.'
};
const moment = at => new Date(at).toLocaleString('pl', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Berlin' });
function showBox() {
  const last = scaleBox?.last, unknown = last?.status === 'unknown' && last.tag !== checkedTag && !containers.some(c => c.tag === last.tag);
  $('box-text').textContent = !scaleBox ? 'Gdy złożysz wagę, połącz ją tutaj z aplikacją.' : scaleBox.seen ? `Połączona. Ostatnio odezwała się ${moment(scaleBox.seen)}.` : 'Czeka na pierwsze połączenie. Wpisz kod w ustawieniach wagi.';
  $('box-last').textContent = last && BOX_STATUS[last.status] && (last.status !== 'unknown' || unknown) ? `Ostatnie ważenie, ${grams(last.grams)}: ${BOX_STATUS[last.status]}` : '';
  $('box-assign').hidden = $('box-check').hidden = !unknown;
  const measured = Object.entries(checkWeight?.results || {});
  $('box-accuracy').textContent = !scaleBox ? '' : !checkWeight ? 'Kontrola dokładności: naklej znacznik na rzecz o znanej wadze, postaw ją na wadze i kliknij „To ciężar kontrolny”.'
    : `${measured.length ? 'Kontrola dokładności: ' + measured.map(([k, r]) => `${k === 'small' ? 'mały' : 'duży'} blat ${r.ok ? 'dobrze' : 'skalibruj'} (${r.off > 0 ? '+' : ''}${grams(r.off)}, ${moment(r.at)})`).join(', ') + '.' : 'Ciężar kontrolny zapisany.'}${checkWeight.due ? ' Minął miesiąc, postaw go na wadze.' : ''}`;
  const newer = scaleBox?.version && scaleBox.version < scaleBox.latest;
  $('box-program').textContent = !scaleBox?.version ? '' : !newer ? `Program wagi: ${scaleBox.version}, najnowszy.` : scaleBox.update ? `Program ${scaleBox.latest} czeka na wagę. Zainstaluje się po jej włączeniu albo po najbliższym ważeniu. Nie wyłączaj jej wtedy przez dwie minuty.` : `Program wagi: ${scaleBox.version}. Jest nowszy: ${scaleBox.latest}.`;
  $('box-update').hidden = !newer || scaleBox.update;
  $('box-code').textContent = scaleBox ? 'Nowy kod' : 'Połącz wagę';
  $('box-off').hidden = !scaleBox;
  $('box-recent').hidden = !recentWeighings.length;
  $('box-list').replaceChildren(...recentWeighings.map(w => el('li', {}, el('span', {}, w.name, el('small', { textContent: [moment(w.at), w.label, w.kind === 'use' ? w.car || 'bez zlecenia' : ''].filter(Boolean).join(' · ') })),
    el('strong', { textContent: w.kind === 'refill' ? 'dolane' : w.kind === 'control' ? 'kontrola' : amountUnit(w.qty, w.unit) }))));
}
$('box-assign').onclick = () => openContainer(null, scaleBox.last.tag, scaleBox.last);
$('box-code').onclick = e => run(e.target, async () => {
  if (scaleBox && !confirm('Utworzyć nowy kod? Stary przestanie działać i trzeba będzie wpisać nowy w wadze.')) return;
  const { code } = await api('admin/scale', 'POST', {});
  await loadScales();
  $('box-secret').textContent = code.match(/.{4}/g).join(' ');
  $('box-secret-row').hidden = false;
});
$('box-check').onclick = () => { $('check-grams').value = ''; say('', false, $('check-msg')); $('check-dialog').showModal(); };
$('check-dialog').firstElementChild.onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    await api('admin/scale/check', 'PUT', { tag: scaleBox.last.tag, grams: amountOf($('check-grams').value) });
    checkedTag = scaleBox.last.tag;
    $('check-dialog').close();
    await loadScales();
    say('Ciężar kontrolny zapisany. Postaw go na wadze jeszcze raz.');
  }, $('check-msg'));
};
$('box-update').onclick = e => run(e.target, async () => { await api('admin/scale/update', 'PUT', {}); await loadScales(); });
$('box-off').onclick = e => run(e.target, async () => {
  if (!confirm('Odłączyć wagę? Zapisane ważenia zostaną.')) return;
  await api('admin/scale', 'DELETE');
  $('box-secret-row').hidden = true;
  await loadScales();
});
// While the list is open, a bottle put on the scale appears by itself
setInterval(async () => {
  if (currentView !== 'weigh' || document.hidden || !scaleBox || document.querySelector('dialog[open]')) return;
  try {
    const { box, recent } = await api('admin/containers');
    if (JSON.stringify([box, recent]) !== JSON.stringify([scaleBox, recentWeighings]) && currentView === 'weigh' && !document.querySelector('dialog[open]')) await loadScales();
  } catch { /* Tried again in a few seconds */ }
}, 5000);

/* Weighing */
function openWeigh(c) {
  weighed = c;
  const canister = c.kind === 'canister', job = jobs.find(j => j.id === weighJob);
  $('weigh-title').textContent = c.name;
  $('weigh-info').textContent = `${containerName(c)}. Ostatnio: ${grams(c.weight)}. ${canister ? `W magazynie: ${amountUnit(c.stock_qty, c.unit)}.` : job ? `Zlecenie: ${job.car}.` : 'Bez zlecenia.'}`;
  $('weigh-value').value = '';
  $('weigh-closed').value = 0;
  $('weigh-closed-row').hidden = !canister;
  $('weigh-refill').hidden = canister;
  $('weigh-save').textContent = canister ? 'Popraw stan' : 'Zapisz zużycie';
  $('weigh-undo').hidden = !c.last?.undo;
  $('weigh-mix').hidden = canister || !c.water;
  say('', false, $('weigh-msg'));
  showWeighResult();
  if (!$('weigh-dialog').open) $('weigh-dialog').showModal();
  $('weigh-value').focus();
}
const bottlesOf = c => containers.filter(b => b.stock_id === c.stock_id && b.kind === 'bottle' && b.tare).reduce((n, b) => n + concentrateOf(Math.max(0, b.weight - b.tare), b), 0);
function showWeighResult() {
  const c = weighed, box = $('weigh-result');
  let g;
  try { g = amountOf($('weigh-value').value); } catch { box.textContent = ''; return; }
  const used = c.weight - g;
  if (c.tare && g < c.tare - 2) box.textContent = 'To mniej, niż waży pusta butelka.';
  else if (c.kind === 'canister') box.textContent = `Razem z butelkami: ${amountUnit(short(concentrateOf(Math.max(0, g - c.tare), c) + bottlesOf(c) + Number($('weigh-closed').value) * c.pack), c.unit)}. Aplikacja wpisze to do magazynu.`;
  else if (used < -2) box.textContent = `Przybyło ${describe(-used, c)}. Kliknij „Dolałem”.`;
  else if (used <= 0.3) box.textContent = 'Bez zużycia.';
  else box.textContent = `Zużycie: ${describe(used, c)}${c.price ? `, ${euro(Math.round(concentrateOf(used, c) * c.price))}` : ''}.`;
}
$('weigh-value').oninput = $('weigh-closed').oninput = showWeighResult;
async function saveWeighing(kind) {
  const c = weighed, body = { kind, weight: amountOf($('weigh-value').value), job_id: weighJob || null };
  if (kind === 'control') body.closed = Number($('weigh-closed').value);
  const { qty, unit, cost } = await api(`admin/containers/${c.id}/weigh`, 'POST', body);
  $('weigh-dialog').close();
  await loadScales();
  say(kind === 'refill' ? `${c.name}: dolewanie zapisane. Stan magazynu się nie zmienia, bo to ten sam koncentrat.` : kind === 'control' ? `${c.name}: stan poprawiony o ${qty > 0 ? '+' : ''}${amountUnit(qty, unit)}.` : qty ? `${c.name}: zużycie ${amountUnit(qty, unit)}${cost ? ', ' + euro(cost) : ''}. Zapisane.` : `${c.name}: bez zużycia. Zapisane.`);
}
$('weigh-dialog').firstElementChild.onsubmit = e => { e.preventDefault(); run(e.submitter, () => saveWeighing(weighed.kind === 'canister' ? 'control' : 'use'), $('weigh-msg')); };
$('weigh-refill').onclick = e => run(e.target, () => saveWeighing('refill'), $('weigh-msg'));
$('weigh-undo').onclick = e => run(e.target, async () => {
  const { last } = weighed, what = { use: 'zużycie', refill: 'dolewanie', control: 'poprawkę stanu' }[last.kind];
  if (!confirm(`Cofnąć ${what} z ${new Date(last.at).toLocaleString('pl', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Berlin' })}?`)) return;
  await api(`admin/containers/${weighed.id}/undo`, 'POST');
  $('weigh-dialog').close();
  await loadScales();
  say('Ostatnie ważenie cofnięte.');
}, $('weigh-msg'));
$('weigh-edit').onclick = () => { $('weigh-dialog').close(); openContainer(weighed); };

/* Mixing: the amounts for a bottle, and the scale leads through them */
const mixtureFor = (ml, c) => { const part = ml / (1 + c.water); return { water: part * c.water, concentrate: part * c.density }; };
function showMix() {
  let ml;
  try { ml = amountOf($('mix-ml').value); } catch { $('mix-result').textContent = $('mix-hint').textContent = ''; return; }
  const c = weighed, { water, concentrate } = mixtureFor(ml, c);
  $('mix-result').textContent = `${grams(water)} wody, potem ${grams(concentrate)} koncentratu.`;
  $('mix-hint').textContent = [c.volume && c.tare && ml + mixtureOf(Math.max(0, c.weight - c.tare), c) > c.volume + 5 && 'Razem z resztką to więcej, niż mieści butelka. Jeśli jest pusta, najpierw ją zważ.', concentrate < 20 && 'Koncentratu jest mało. Odmierz go na małym blacie, jeśli pełna butelka waży mniej niż 1 kg, albo zrób więcej płynu.',
    !scaleBox ? 'Waga na półce nie jest jeszcze połączona.' : !c.tag ? 'Przypisz do butelki znacznik, wtedy waga poprowadzi Cię krok po kroku.' : 'Po wysłaniu masz 30 minut, żeby postawić butelkę na wadze. Zacznij, gdy ekran pokaże „Dolej wodę”.'].filter(Boolean).join(' ');
}
$('mix-ml').oninput = showMix;
$('weigh-mix').onclick = () => {
  const c = weighed;
  $('weigh-dialog').close();
  $('mix-title').textContent = c.name;
  $('mix-info').textContent = `${containerName(c)}. Rozcieńczenie zmienisz w „Edytuj butelkę”.`;
  // What still fits into the bottle, rounded down
  const inside = c.tare ? mixtureOf(Math.max(0, c.weight - c.tare), c) : 0;
  $('mix-ml').value = c.volume ? Math.max(0, Math.floor((c.volume - inside) / 10) * 10) || '' : '500';
  $('mix-send').hidden = !scaleBox || !c.tag;
  say('', false, $('mix-msg'));
  showMix();
  $('mix-dialog').showModal();
};
$('mix-dialog').firstElementChild.onsubmit = e => {
  e.preventDefault();
  if ($('mix-send').hidden) return;
  run(e.submitter, async () => {
    await api('admin/scale/mix', 'PUT', { container_id: weighed.id, ml: amountOf($('mix-ml').value) });
    $('mix-dialog').close();
    say(`${weighed.name}: wysłane. Postaw butelkę na wadze.`);
  }, $('mix-msg'));
};

/* A bottle or canister */
function showKind() {
  const canister = $('container-kind').value === 'canister';
  $('container-volume-row').hidden = $('container-water-row').hidden = $('container-water-hint').hidden = $('container-tare-hint').hidden = canister;
  $('container-water').required = !canister;
  $('container-tare').required = canister;
}
$('container-kind').onchange = showKind;
function openContainer(c, tag = '', measured = null) {
  editedContainer = c || null;
  $('container-title').textContent = c ? 'Butelka' : 'Nowa butelka';
  say('', false, $('container-msg'));
  $('container-stock').replaceChildren(el('option', { value: '', textContent: 'Wybierz produkt' }), ...stock.filter(s => s.unit !== 'Stk').map(s => el('option', { value: s.id, textContent: s.name, selected: s.id === c?.stock_id })));
  $('container-kind').value = c ? c.kind : 'bottle';
  $('container-label').value = c ? c.label : '';
  $('container-water').value = c ? typed(c.water) : '';
  $('container-volume').value = c?.volume ? typed(c.volume) : '';
  $('container-tare').value = c?.tare ? typed(c.tare) : '';
  $('container-weight').value = c ? typed(c.weight) : measured ? typed(measured.grams) : '';
  $('container-fine').checked = c ? !!c.fine : measured?.scale === 'small';
  $('container-density').value = c ? typed(c.density) : '1';
  $('container-tag').value = c?.tag || tag;
  $('container-scan').hidden = !nfcReady;
  $('container-untag').hidden = !$('container-tag').value;
  $('container-delete').hidden = !c;
  showKind();
  $('container-dialog').showModal();
}
$('container-new').onclick = () => openContainer();
$('container-dialog').firstElementChild.onsubmit = e => {
  e.preventDefault();
  run(e.submitter, async () => {
    const kind = $('container-kind').value, number = id => ($(id).value.trim() ? amountOf($(id).value) : 0);
    await api('admin/containers' + (editedContainer ? '/' + editedContainer.id : ''), editedContainer ? 'PUT' : 'POST', { stock_id: $('container-stock').value, kind, label: $('container-label').value, tag: $('container-tag').value,
      water: kind === 'canister' ? 0 : amountOf($('container-water').value), tare: number('container-tare'), volume: kind === 'canister' ? 0 : number('container-volume'), weight: amountOf($('container-weight').value), density: amountOf($('container-density').value), fine: $('container-fine').checked });
    $('container-dialog').close();
    await loadScales();
    say('Butelka zapisana.');
  }, $('container-msg'));
};
$('container-delete').onclick = e => run(e.target, async () => {
  if (!confirm('Usunąć tę butelkę? Zapisane zużycie zostanie w zleceniach, a stan magazynu się nie zmieni.')) return;
  await api('admin/containers/' + editedContainer.id, 'DELETE');
  $('container-dialog').close();
  await loadScales();
}, $('container-msg'));

Object.assign(loaders, { weigh: loadScales });
