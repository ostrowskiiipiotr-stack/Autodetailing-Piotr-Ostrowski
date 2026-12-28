// Writes index.html, pl/index.html, en/index.html and sitemap.xml. Run: npm run build
import { mkdir, writeFile } from 'node:fs/promises';
import { extras, groups, packages } from './packages.mjs';
import texts from './texts.mjs';

const ROOT = new URL('../', import.meta.url), HOME = 'https://piotr-ostrowski-autodetailing.de/', PHONE = '+49 176 4152 8287', MAIL = 'ostrowski.autodetailing@gmail.com', INSTAGRAM = 'https://www.instagram.com/ostrowski_autodetailing';
const LANGS = [['de', '', 'DE', 'Deutsch', 'de_DE'], ['pl', 'pl/', 'PL', 'Polski', 'pl_PL'], ['en', 'en/', 'EN', 'English', 'en_GB']];
const offered = packages.filter(p => p.offered !== false);
const fill = (s, values) => s.replace(/{(\w+)}/g, (_, k) => values[k]);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const alternates = LANGS.map(([l, path]) => [l, HOME + path]).concat([['x-default', HOME]]);

function page([lang, path, , , locale]) {
  const t = texts[lang], p = t.packages, f = t.form, up = path ? '../' : '', wa = `https://wa.me/4917641528287?text=${encodeURIComponent(t.waText)}`;
  const from = Object.fromEntries(offered.map(o => [o.id, o.price[0]]));
  const time = o => (o.half ? p.half : o.days === 1 ? p.day : fill(p.days, { n: o.days }));
  const data = { lang, t: f, services: Object.fromEntries(offered.map(o => [o.id, { name: o[lang].name, note: o[lang].note, price: o.price }])), extras: extras.map(e => ({ id: e.id, price: e.price, from: e.from, only: e.only, name: e[lang] })) };
  const business = { '@context': 'https://schema.org', '@type': 'LocalBusiness', name: 'Piotr Ostrowski Auto Detailing', url: HOME, image: HOME + 'icons/share.png', telephone: '+4917641528287', email: MAIL, priceRange: `${Math.min(...offered.map(o => o.price[0]))}–${Math.max(...offered.map(o => o.price[2]))} €`, address: { '@type': 'PostalAddress', postalCode: '22885', addressLocality: 'Barsbüttel', addressCountry: 'DE' }, sameAs: [INSTAGRAM] };

  const pack = o => `<article class="pack">
<div class="pack-text"><h4>${esc(o[lang].name)}</h4><p>${esc(o[lang].text)}</p>${o[lang].note ? `<p class="note">${esc(o[lang].note)}</p>` : ''}
<details><summary>${p.details}</summary><ul>${o[lang].items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></details></div>
<dl class="prices">${o.price.map((n, i) => `<div><dt>${p.sizes[i]}</dt><dd>${n} €</dd></div>`).join('')}<div class="time"><dt>${p.time}</dt><dd>${time(o)}</dd></div></dl>
<a class="button light" href="#termin" data-choose="${o.id}" aria-label="${esc(o[lang].name)}: ${p.choose}">${p.choose}</a>
</article>`;
  const field = (id, label, input) => `<label class="field"><span>${label}</span>${input.replace('<input', `<input id="${id}"`).replace('<textarea', `<textarea id="${id}"`)}</label>`;
  const choices = (name, list, checked) => `<div class="choices">${list.map((s, i) => `<label><input type="radio" name="${name}" value="${i}"${i === checked ? ' checked' : ''}><span>${s}</span></label>`).join('')}</div>`;

  return `<!DOCTYPE html>
<!-- Made by site/build.mjs. Change the files in site/ and run: npm run build -->
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(t.title)}</title>
<meta name="description" content="${esc(t.description)}">
<link rel="canonical" href="${HOME + path}">
${alternates.map(([l, url]) => `<link rel="alternate" hreflang="${l}" href="${url}">`).join('\n')}
<meta property="og:type" content="website">
<meta property="og:locale" content="${locale}">
<meta property="og:url" content="${HOME + path}">
<meta property="og:title" content="${esc(t.title)}">
<meta property="og:description" content="${esc(t.description)}">
<meta property="og:image" content="${HOME}icons/share.png">
<meta name="theme-color" content="#e8e4de">
<link rel="manifest" href="${up}manifest.webmanifest">
<link rel="icon" href="${up}icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${up}icons/icon-180.png">
<link rel="stylesheet" href="${up}fonts/fonts.css">
<link rel="stylesheet" href="${up}site.css">
<script type="application/ld+json">${JSON.stringify(business)}</script>
</head>
<body>
<a class="skip" href="#main">${t.skip}</a>
<header class="top">
<a class="brand" href="./"><img src="${up}icons/logo.svg" alt="" width="46" height="40"><span>Piotr Ostrowski<br>Auto Detailing</span></a>
<nav class="menu"><a href="#pakete">${t.nav.packages}</a><a href="#ablauf">${t.nav.steps}</a><a href="#fragen">${t.nav.questions}</a><a href="#kontakt">${t.nav.contact}</a></nav>
<nav class="langs" aria-label="${t.languages}">${LANGS.map(([l, to, short, name]) => `<a href="${up + to || './'}" lang="${l}" hreflang="${l}" title="${name}"${l === lang ? ' aria-current="page"' : ''}>${short}</a>`).join('')}</nav>
</header>
<main id="main">
<section class="hero">
<div class="hero-text"><h1>${t.h1}</h1><p>${fill(t.lead, from).replace(/ €/g, '&nbsp;€')}</p>
<div class="buttons"><a class="button" href="#termin">${t.book}</a><a class="button light" href="${wa}" target="_blank" rel="noopener">${t.wa}</a></div></div>
<figure class="compare" id="compare">
<div class="photos">
<img src="${up}photos/roof-before.webp" alt="${t.work.roof[0]}" width="1000" height="750" draggable="false">
<img class="clean" src="${up}photos/roof-after.webp" alt="${t.work.roof[1]}" width="1000" height="750" draggable="false">
<span class="line" aria-hidden="true"></span>
<input type="range" min="0" max="100" value="50" aria-label="${t.slider}">
</div>
<figcaption><span>${t.before}</span><small>${t.drag}</small><span>${t.after}</span></figcaption>
</figure>
</section>

<section class="wrap" id="arbeit">
<h2>${t.work.title}</h2><p class="lead">${t.work.lead}</p>
<div class="work">${t.work.pairs.map(w => `<figure><div>${w.photos.map(([file, alt], i) => `<span><img src="${up}photos/${file}.webp" alt="${alt}" width="720" height="720" loading="lazy"><b>${i ? t.after : t.before}</b></span>`).join('')}</div><figcaption>${w.text}</figcaption></figure>`).join('\n')}</div>
</section>

<section id="pakete" class="wrap">
<h2>${p.title}</h2><p class="lead">${p.lead}</p>
${groups.map(g => `<h3>${g[lang]}</h3>\n${offered.filter(o => o.group === g.id).map(pack).join('\n')}`).join('\n')}
<h3>${p.extras}</h3>
<ul class="extras">${extras.map(e => `<li><span>${esc(e[lang])}</span><b>${e.from ? fill(p.from, { p: e.price }) : e.price + ' €'}</b></li>`).join('')}</ul>
<p class="small">${p.tax}</p>
</section>

<section id="termin" class="sand"><div class="wrap">
<h2>${t.booking.title}</h2><p class="lead">${t.booking.lead}</p>
<form id="calc" novalidate>
<div class="fields">
<fieldset><legend>${f.part1}</legend>
<label class="field"><span>${f.service}</span><select id="c-service">${groups.map(g => `<optgroup label="${g[lang]}">${offered.filter(o => o.group === g.id).map(o => `<option value="${o.id}">${esc(o[lang].name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
<div class="field" role="radiogroup" aria-label="${f.size}"><span>${f.size}</span>${choices('size', f.sizes, 1)}</div>
<div class="field" role="group" aria-label="${f.extras}"><span>${f.extras}</span><div class="checks" id="c-extras">${extras.map(e => `<label><input type="checkbox" value="${e.id}"><span>${esc(e[lang])}</span><b>${e.from ? fill(p.from, { p: e.price }) : e.price + ' €'}</b></label>`).join('')}</div></div>
${field('c-car', f.car, '<input type="text" autocomplete="off" maxlength="80">')}
</fieldset>
<fieldset id="booking" hidden><legend>${f.dates}</legend>
<div class="cal-head"><button type="button" id="cal-prev" aria-label="${f.prev}">‹</button><strong id="cal-month" aria-live="polite"></strong><button type="button" id="cal-next" aria-label="${f.next}">›</button></div>
<div id="cal-week" class="cal-row" aria-hidden="true"></div>
<div id="cal-days" class="cal-row"></div>
<p id="cal-note" aria-live="polite"></p>
<div class="field" id="f-daytime" role="radiogroup" aria-label="${f.daytime}"><span>${f.daytime}</span>${choices('daytime', f.daytimes, 0)}</div>
</fieldset>
<fieldset><legend>${f.part3}</legend>
<div class="pair">${field('c-name', f.name, '<input type="text" autocomplete="name" maxlength="80">')}${field('c-phone', f.phone, '<input type="tel" autocomplete="tel" maxlength="30">')}</div>
${field('c-email', f.email, '<input type="email" autocomplete="email" maxlength="120">')}
${field('c-note', f.note, '<textarea rows="3" maxlength="350"></textarea>')}
<div class="trap" aria-hidden="true"><label>Website<input id="c-website" type="text" tabindex="-1" autocomplete="off"></label></div>
</fieldset>
</div>
<aside class="summary">
<p id="s-service"></p>
<output id="c-price" for="c-service c-extras"></output>
<p id="s-date" hidden></p>
<button id="c-book" class="button" type="submit" hidden>${f.book}</button>
<a id="c-wa" class="button" target="_blank" rel="noopener" href="${wa}">${f.wa}</a>
<p id="c-msg" role="alert"></p>
<p id="c-privacy" class="small" hidden>${f.bookNote} <a href="${up}datenschutz.html">${t.privacy}</a></p>
</aside>
</form>
<div id="booked" tabindex="-1" hidden><h3>${f.doneTitle}</h3><p id="booked-text"></p></div>
</div></section>

<section id="ablauf" class="wrap">
<h2>${t.steps.title}</h2>
<ol class="steps">${t.steps.list.map(([a, b]) => `<li><h3>${a}</h3><p>${b}</p></li>`).join('')}</ol>
</section>

<section class="wrap about">
<h2>${t.about.title}</h2>
<div>${t.about.text.map(s => `<p>${s}</p>`).join('')}<a class="link" href="${INSTAGRAM}" target="_blank" rel="noopener">@ostrowski_autodetailing</a></div>
</section>

<section id="fragen" class="wrap about">
<h2>${t.questions.title}</h2>
<div>${t.questions.list.map(([q, a]) => `<details class="question"><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
</section>
</main>

<footer id="kontakt"><div class="wrap">
<h2>${t.contact.title}</h2><p class="lead">${t.contact.lead}</p>
<div class="buttons"><a class="button" href="${wa}" target="_blank" rel="noopener">${t.wa}</a></div>
<dl class="contact"><div><dt>${t.contact.phone}</dt><dd><a href="tel:+4917641528287">${PHONE}</a></dd></div><div><dt>${t.contact.mail}</dt><dd><a href="mailto:${MAIL}">${MAIL.replace('@', '<wbr>@')}</a></dd></div><div><dt>${t.contact.place}</dt><dd>${t.contact.placeText}</dd></div></dl>
<p class="legal"><span>Piotr Ostrowski Auto Detailing</span><a href="${INSTAGRAM}" target="_blank" rel="noopener">Instagram</a><a href="${up}impressum.html">${t.imprint}</a><a href="${up}datenschutz.html">${t.privacy}</a></p>
</div></footer>
<div class="bar" id="bar"><a class="button" href="#termin">${t.book}</a><a class="button light" href="${wa}" target="_blank" rel="noopener">${t.wa}</a></div>
<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script src="${up}site.js"></script>
</body>
</html>
`;
}

for (const lang of LANGS) {
  await mkdir(new URL(lang[1] || './', ROOT), { recursive: true });
  await writeFile(new URL(lang[1] + 'index.html', ROOT), page(lang));
}
await writeFile(new URL('sitemap.xml', ROOT), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${LANGS.map(([, path]) => `<url><loc>${HOME + path}</loc>${alternates.map(([l, url]) => `<xhtml:link rel="alternate" hreflang="${l}" href="${url}"/>`).join('')}</url>`).join('\n')}
</urlset>
`);
