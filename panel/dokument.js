'use strict';
/* Handover protocol and warranty card on A4, filled from the job */
const $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search), id = query.get('id'), type = query.get('typ');
const day = d => d.split('-').reverse().join('.');
const time = iso => new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' });
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
}
const heading = ([de, sub]) => el('h2', {}, de, sub ? el('small', { textContent: sub }) : null);
const facts = list => el('dl', {}, ...list.filter(f => f[1]).map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
const bullets = list => el('ul', {}, ...list.map(t => el('li', { textContent: t })));
const signLine = (text, path) => el('div', {}, path ? signatureImage(path) : el('i'), el('span', { textContent: text }));

function protocol({ protocol: p, photos }) {
  const j = p.arrival.about;
  const statement = ([de, sub], value) => el('p', {}, de + (value ? ': ' : ''), value ? el('strong', { textContent: value }) : null, el('small', { textContent: sub }));
  const signed = part => el('div', { className: 'signs' }, signLine(`${DOC.signCustomer[0]}, ${time(p[part + '_at'])}`, p[part].customer), signLine(`${DOC.signProvider[0]}, ${time(p[part + '_at'])}`, p[part].provider));
  const pictures = part => {
    const list = photos.filter(f => f.part === part);
    return list.length ? el('section', { className: 'pictures' }, heading([`${DOC.photos[0]}: ${DOC[part][0]}`, DOC.photos[1]]), el('div', {}, ...list.map(f => el('img', { src: '/api/admin/photos/' + f.id, alt: '' })))) : null;
  };
  const a = p.arrival, h = p.handover;
  return [heading(DOC.customer), facts([['Name', [j.company, j.name].filter(Boolean).join(', ')], ['Telefon', j.phone], ['Marke / Modell', j.car], ['Kennzeichen', j.plate], ['Datum', day(j.date)], [DOC.km[0], a.km && a.km + ' km']]),
    heading(DOC.service), el('p', { textContent: serviceNames(j.items) }),
    heading(DOC.arrival), a.none ? statement(DOC.none) : statement(DOC.damage, a.damage), statement(DOC.things), signed('arrival'),
    ...(p.handover_at ? [heading(DOC.handover), h.checked ? statement(DOC.checked) : null, h.happy ? statement(DOC.happy) : null, h.note ? statement(DOC.note, h.note) : null, signed('handover')] : []),
    pictures('arrival'), pictures('handover')];
}

function warranty({ job: j }) {
  const w = j.warranty;
  return [heading(['Kunde und Fahrzeug']), facts([['Name', [j.company, j.name].filter(Boolean).join(', ')], ['Marke / Modell', j.car], ['Telefon', j.phone], ['Kennzeichen', j.plate], ['E-Mail', j.email], ['Kilometerstand', w.km && w.km + ' km']]),
    heading(['Produkt und Auftragung']), facts([['Produkt', w.product], ['Datum der Auftragung', day(w.date)], ['Schichten', w.layers], ['Garantiedauer', w.months + ' Monate'], ['Nächster Pflegetermin', w.care && day(w.care)]]),
    heading(['Garantiebedingungen']), bullets([
      'Die Garantie deckt den Verlust von Glanz und wasserabweisender Wirkung unter normaler Nutzung ab, sofern die Pflegehinweise eingehalten werden.',
      'Voraussetzung ist mindestens ein Kontrolltermin pro Jahr bei Piotr Ostrowski Auto Detailing (kostenlose Sichtprüfung).',
      'Die Garantie erlischt bei Lackschäden durch Unfall oder äußere Einwirkung, unsachgemäßer Pflege, Verwendung aggressiver oder alkalischer Reiniger sowie Politur durch Dritte oder Reparaturlackierung ohne erneute Versiegelung.',
      'Keine Garantie besteht auf Steinschlag, Kratzer durch mechanische Einwirkung und Umweltschäden (z. B. Vogelkot, Baumharz, Industriefallout).',
      'Im Garantiefall melden Sie sich bitte bei mir. Name, Anschrift und Kontaktdaten des Garantiegebers stehen oben auf dieser Karte.',
      'Ihre gesetzlichen Rechte bei Mängeln werden durch diese Garantie nicht eingeschränkt. Ihre Inanspruchnahme ist unentgeltlich.']),
    heading(['Pflegehinweise']), bullets(['Handwäsche alle 2 bis 3 Wochen mit pH-neutralem Shampoo.', 'Keine Waschstraßen mit rotierenden Bürsten, nur berührungslose Wäsche oder Handwäsche.', 'Auffrischung mit Sprüh-Topper alle 3 bis 6 Monate.', 'Insekten, Vogelkot und Baumharz zeitnah entfernen.']),
    el('div', { className: 'signs' }, signLine('Datum, Unterschrift Kunde'), signLine('Datum, Unterschrift Piotr Ostrowski')), el('p', { className: 'keep', textContent: 'Bewahren Sie diese Karte für den Garantiefall auf.' })];
}

(async () => {
  try {
    const res = await fetch('/api/admin/job/' + encodeURIComponent(id)).catch(() => { throw new Error('Brak połączenia z internetem.'); });
    if (!res.ok) throw new Error(res.status === 401 ? 'Zaloguj się w panelu i otwórz dokument ponownie.' : 'Nie ma takiego zlecenia.');
    const data = await res.json(), card = type === 'garantie';
    $('back').href = '/panel/#job-' + data.job.id;
    if (card ? !data.job.warranty : !data.protocol.arrival_at) throw new Error(card ? 'Wypełnij najpierw kartę gwarancyjną.' : 'Protokół nie jest jeszcze podpisany.');
    $('title').replaceChildren(card ? 'Garantiekarte Keramikversiegelung' : DOC.protocol[0], card ? '' : el('small', { textContent: DOC.protocol[1] }));
    // The title becomes the name of the PDF file
    document.title = `${card ? 'Garantiekarte' : 'Übergabeprotokoll'} ${data.job.car} ${data.job.date}`;
    $('body').replaceChildren(...(card ? warranty : protocol)(data).filter(Boolean));
    $('sheet').hidden = $('print').hidden = false;
  } catch (e) {
    $('msg').textContent = e.message;
    $('msg').classList.add('error');
  }
})();
$('print').onclick = () => print();
