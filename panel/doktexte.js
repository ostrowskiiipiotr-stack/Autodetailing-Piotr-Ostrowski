'use strict';
/* German texts of the handover protocol, each with its Polish and English subtitle. Used for signing and for printing. */
const DOC = {
  protocol: ['Fahrzeug-Übergabeprotokoll', 'Protokół przekazania pojazdu · Vehicle handover protocol'],
  customer: ['Kunde und Fahrzeug', 'Klient i pojazd · Customer and vehicle'],
  service: ['Beauftragte Leistung', 'Zamówiona usługa · Booked service'],
  arrival: ['Zustand bei Annahme', 'Stan przy przyjęciu · Condition at drop-off'],
  damage: ['Vorhandene Schäden und Auffälligkeiten', 'Istniejące uszkodzenia · Existing damage'],
  none: ['Keine sichtbaren Schäden festgestellt', 'Nie stwierdzono widocznych uszkodzeń · No visible damage found'],
  things: ['Gefundene persönliche Gegenstände werden gesammelt und in einem Karton im Kofferraum hinterlegt.', 'Znalezione rzeczy osobiste są odkładane do kartonu w bagażniku. · Personal items found are left in a box in the trunk.'],
  handover: ['Übergabe nach Fertigstellung', 'Wydanie po wykonaniu usługi · Handover after completion'],
  checked: ['Ergebnis mit dem Kunden begutachtet', 'Efekt sprawdzony z klientem · Result checked with the customer'],
  happy: ['Kunde zufrieden', 'Klient zadowolony · Customer satisfied'],
  note: ['Anmerkungen', 'Uwagi · Remarks'],
  signCustomer: ['Unterschrift Kunde', 'Podpis klienta · Customer signature'],
  signProvider: ['Unterschrift Piotr Ostrowski', 'Podpis wykonawcy · Provider signature'],
  km: ['Kilometerstand', 'Przebieg · Mileage'],
  photos: ['Fotos', 'Zdjęcia · Photos']
};
// Services without the discount line
const serviceNames = items => items.filter(i => i.price >= 0).map(i => i.text).join(', ');
const SVG = 'http://www.w3.org/2000/svg';
function signatureImage(path) {
  const svg = document.createElementNS(SVG, 'svg'), line = document.createElementNS(SVG, 'path');
  svg.setAttribute('viewBox', '0 0 600 200');
  line.setAttribute('d', path);
  svg.append(line);
  return svg;
}
