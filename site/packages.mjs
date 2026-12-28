// Packages and extras of the website in all languages. After a change run: npm run build
// price: small car, medium car, SUV or van. days: how long the car stays, only for the text;
// the calendar uses the settings of the panel. note: shown with the package and at the calendar. offered: false keeps a package off the website.
export const groups = [
  { id: 'clean', de: 'Reinigung und Schutz', pl: 'Czyszczenie i ochrona', en: 'Cleaning and protection' },
  { id: 'paint', de: 'Politur und Keramik', pl: 'Polerowanie i ceramika', en: 'Polishing and ceramic' }
];

export const packages = [
  {
    id: 'interior', group: 'clean', price: [199, 239, 279], days: 1,
    de: { name: 'Innenreinigung', text: 'Für Autos, denen man Alltag, Kinder oder Hund ansieht.', items: ['Alles gründlich gesaugt, auch der Kofferraum', 'Sitze, Teppiche und Fußmatten mit dem Extraktionsgerät gewaschen', 'Dachhimmel schonend gereinigt', 'Kunststoffe, Knöpfe und Lüftungen mit dem Pinsel gereinigt und geschützt', 'Leder gereinigt und gepflegt', 'Scheiben von innen'] },
    pl: { name: 'Czyszczenie wnętrza', text: 'Dla aut, po których widać codzienną jazdę, dzieci albo psa.', items: ['Dokładne odkurzanie, także bagażnika', 'Pranie foteli, wykładziny i dywaników odkurzaczem ekstrakcyjnym', 'Delikatne czyszczenie podsufitki', 'Plastiki, przyciski i kratki wyczyszczone pędzelkiem i zabezpieczone', 'Czyszczenie i pielęgnacja skóry', 'Szyby od środka'] },
    en: { name: 'Interior detail', text: 'For cars that show daily driving, children or a dog.', items: ['Thorough vacuuming, boot included', 'Seats, carpets and mats washed with an extraction machine', 'Headliner cleaned gently', 'Plastics, buttons and vents brushed clean and protected', 'Leather cleaned and conditioned', 'Windows from the inside'] }
  },
  {
    id: 'exterior', group: 'clean', price: [149, 169, 199], days: 1, half: true,
    de: { name: 'Außenpflege + Lackschutz', text: 'Sauberer, glatter Lack, von dem Wasser und Schmutz leichter ablaufen.', items: ['Felgen, Reifen und Radkästen', 'Schaum und Handwäsche mit zwei Eimern', 'Flugrost, Teer und Insekten entfernt', 'Versiegelung für den Lack, hält 3 bis 6 Monate', 'Kunststoffe, Reifen und Scheiben gepflegt'] },
    pl: { name: 'Zewnątrz + ochrona lakieru', text: 'Czysty, gładki lakier, z którego łatwiej spływa woda i brud.', items: ['Felgi, opony i nadkola', 'Piana i mycie ręczne na dwa wiadra', 'Usunięcie osadu metalicznego, smoły i owadów', 'Zabezpieczenie lakieru na 3 do 6 miesięcy', 'Pielęgnacja plastików, opon i szyb'] },
    en: { name: 'Exterior + paint protection', text: 'Clean, smooth paint that sheds water and dirt more easily.', items: ['Wheels, tyres and wheel arches', 'Snow foam and two-bucket hand wash', 'Iron deposits, tar and insects removed', 'Paint sealant that lasts 3 to 6 months', 'Plastics, tyres and windows treated'] }
  },
  {
    id: 'full', group: 'clean', price: [299, 359, 429], days: 2,
    de: { name: 'Komplettaufbereitung', text: 'Innen und außen zusammen, 49 € günstiger als beide Pakete einzeln.', items: ['Die ganze Innenreinigung', 'Die ganze Außenpflege mit Lackschutz', 'Die Polster trocknen über Nacht'] },
    pl: { name: 'Wnętrze + zewnątrz', text: 'Oba pakiety razem, o 49 € taniej niż osobno.', items: ['Pełne czyszczenie wnętrza', 'Pełna pielęgnacja z zewnątrz z ochroną lakieru', 'Tapicerka schnie przez noc'] },
    en: { name: 'Full detail', text: 'Inside and outside together, €49 less than both packages separately.', items: ['The complete interior detail', 'The complete exterior care with paint protection', 'Upholstery dries overnight'] }
  },
  {
    id: 'onestep', group: 'paint', price: [299, 349, 419], days: 2,
    de: { name: 'Politur One Step', text: 'Gegen matten Lack, leichte Kratzer und Schlieren aus der Waschanlage.', items: ['Handwäsche und gründliche Lackreinigung', 'Kanten, Gummis und Kunststoffe abgeklebt', 'Probefläche, dann eine Politur auf dem ganzen Auto', 'Kontrolle unter der Lampe', 'Versiegelung für 3 bis 6 Monate', 'Tiefe Kratzer bleiben sichtbar'] },
    pl: { name: 'Polerowanie One Step', text: 'Na matowy lakier, lekkie rysy i ślady po myjni automatycznej.', items: ['Mycie ręczne i dokładne oczyszczenie lakieru', 'Oklejenie krawędzi, gum i plastików', 'Próba, a potem jeden etap polerowania na całym aucie', 'Kontrola pod lampą', 'Zabezpieczenie na 3 do 6 miesięcy', 'Głębokie rysy pozostają widoczne'] },
    en: { name: 'One-step polish', text: 'For dull paint, light scratches and car-wash swirls.', items: ['Hand wash and thorough paint decontamination', 'Edges, rubber and plastics masked', 'Test spot, then one polishing stage on the whole car', 'Inspection under a lamp', 'Sealant for 3 to 6 months', 'Deep scratches stay visible'] }
  },
  {
    id: 'ceramicplus', group: 'paint', price: [749, 849, 999], days: 3,
    de: { name: 'Keramik + One Step', text: 'Meine Empfehlung für gebrauchte Autos: erst polieren, dann langfristig schützen.', note: 'Nur von Mai bis September, da die Beschichtung mindestens 10 °C braucht.', items: ['Handwäsche und gründliche Lackreinigung', 'Politur in einem Schritt', 'Lack entfettet und Keramik aufgetragen', 'Aushärtung in der Halle über Nacht', 'Schutz für 1 bis 3 Jahre, je nach Pflege', 'Scheiben, Kunststoffe und Reifen gepflegt'] },
    pl: { name: 'Ceramika + One Step', text: 'Polecam do aut używanych: najpierw polerowanie, potem długa ochrona.', note: 'Tylko od maja do września, bo powłoka potrzebuje co najmniej 10 °C.', items: ['Mycie ręczne i dokładne oczyszczenie lakieru', 'Polerowanie w jednym etapie', 'Odtłuszczenie lakieru i nałożenie ceramiki', 'Utwardzanie w hali przez noc', 'Ochrona na 1 do 3 lat, zależnie od pielęgnacji', 'Pielęgnacja szyb, plastików i opon'] },
    en: { name: 'Ceramic + one-step polish', text: 'My choice for used cars: polish first, then protect for the long term.', note: 'Only from May to September, because the coating needs at least 10 °C.', items: ['Hand wash and thorough paint decontamination', 'One polishing stage', 'Paint degreased and ceramic coating applied', 'Curing indoors overnight', 'Protection for 1 to 3 years, depending on care', 'Windows, plastics and tyres treated'] }
  },
  {
    id: 'ceramic', group: 'paint', price: [599, 699, 799], days: 2,
    de: { name: 'Keramik für Neuwagen', text: 'Nur für neue oder frisch polierte Autos. Keramik versteckt keine Kratzer.', note: 'Nur von Mai bis September, da die Beschichtung mindestens 10 °C braucht.', items: ['Handwäsche und gründliche Lackreinigung', 'Lack entfettet und Keramik aufgetragen', 'Aushärtung in der Halle über Nacht', 'Schutz für 1 bis 3 Jahre, je nach Pflege', 'Scheiben, Kunststoffe und Reifen gepflegt'] },
    pl: { name: 'Ceramika na nowe auto', text: 'Tylko dla aut nowych albo świeżo polerowanych. Ceramika nie ukrywa rys.', note: 'Tylko od maja do września, bo powłoka potrzebuje co najmniej 10 °C.', items: ['Mycie ręczne i dokładne oczyszczenie lakieru', 'Odtłuszczenie lakieru i nałożenie ceramiki', 'Utwardzanie w hali przez noc', 'Ochrona na 1 do 3 lat, zależnie od pielęgnacji', 'Pielęgnacja szyb, plastików i opon'] },
    en: { name: 'Ceramic for new cars', text: 'Only for new or freshly polished cars. Ceramic does not hide scratches.', note: 'Only from May to September, because the coating needs at least 10 °C.', items: ['Hand wash and thorough paint decontamination', 'Paint degreased and ceramic coating applied', 'Curing indoors overnight', 'Protection for 1 to 3 years, depending on care', 'Windows, plastics and tyres treated'] }
  },
  {
    id: 'twostage', group: 'paint', price: [449, 529, 619], days: 3, offered: false,
    de: { name: 'Politur in 2 Stufen', text: 'Für Lack mit deutlichen Kratzern und Hologrammen.', items: ['Handwäsche und gründliche Lackreinigung', 'Kanten, Gummis und Kunststoffe abgeklebt', 'Stufe 1 nimmt die Kratzer heraus', 'Stufe 2 bringt den Glanz', 'Kontrolle unter der Lampe', 'Versiegelung für 3 bis 6 Monate'] },
    pl: { name: 'Polerowanie w 2 etapach', text: 'Na lakier z wyraźnymi rysami i hologramami.', items: ['Mycie ręczne i dokładne oczyszczenie lakieru', 'Oklejenie krawędzi, gum i plastików', 'Etap 1 usuwa rysy', 'Etap 2 daje połysk', 'Kontrola pod lampą', 'Zabezpieczenie na 3 do 6 miesięcy'] },
    en: { name: 'Two-stage polish', text: 'For paint with visible scratches and holograms.', items: ['Hand wash and thorough paint decontamination', 'Edges, rubber and plastics masked', 'Stage 1 removes the scratches', 'Stage 2 brings the gloss', 'Inspection under a lamp', 'Sealant for 3 to 6 months'] }
  },
  {
    id: 'complete', group: 'paint', price: [1049, 1199, 1399], days: 4, offered: false,
    de: { name: 'Full-Paket', text: 'Politur in 2 Stufen, Keramik und Innenraum. Bitte mindestens 2 Wochen vorher anfragen.', note: 'Nur von Mai bis September, da die Beschichtung mindestens 10 °C braucht.', items: ['Politur in 2 Stufen', 'Keramik für 1 bis 3 Jahre, je nach Pflege', 'Die ganze Innenreinigung', 'Motorraumreinigung inklusive'] },
    pl: { name: 'Pakiet Full', text: 'Polerowanie w 2 etapach, ceramika i wnętrze. Rezerwacja co najmniej 2 tygodnie wcześniej.', note: 'Tylko od maja do września, bo powłoka potrzebuje co najmniej 10 °C.', items: ['Polerowanie w 2 etapach', 'Ceramika na 1 do 3 lat, zależnie od pielęgnacji', 'Pełne czyszczenie wnętrza', 'Czyszczenie komory silnika w cenie'] },
    en: { name: 'Full package', text: 'Two-stage polish, ceramic and interior. Please book at least 2 weeks ahead.', note: 'Only from May to September, because the coating needs at least 10 °C.', items: ['Two-stage polish', 'Ceramic for 1 to 3 years, depending on care', 'The complete interior detail', 'Engine bay cleaning included'] }
  }
];

// from: the final price depends on the condition. With "only" the extra makes sense just with these packages.
export const extras = [
  { id: 'engine', price: 49, de: 'Motorraumreinigung, schonend ohne Hochdruck', pl: 'Czyszczenie komory silnika, delikatnie, bez myjki ciśnieniowej', en: 'Engine bay cleaning, gentle, no pressure washer' },
  { id: 'hair', price: 49, from: true, only: ['interior', 'full', 'complete'], de: 'Tierhaarentfernung', pl: 'Usunięcie sierści zwierząt', en: 'Pet hair removal' },
  { id: 'dirt', price: 49, from: true, only: ['interior', 'full', 'complete'], de: 'Stark verschmutzter Innenraum', pl: 'Mocno zabrudzone wnętrze', en: 'Heavily soiled interior' }
];
