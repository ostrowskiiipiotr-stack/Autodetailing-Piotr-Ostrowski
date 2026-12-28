// The drawing in the first section: one car, once dirty and once clean. The visitor moves the line between them.
const BODY = 'M58 290C55 250 60 218 78 202L98 190C132 130 172 98 232 89C330 75 500 72 592 84C664 95 732 140 792 182C884 190 992 201 1062 227C1110 245 1130 264 1132 298L1130 322C1128 332 1120 336 1108 336H1010A80 80 0 0 0 850 336H350A80 80 0 0 0 190 336H92C70 336 61 324 58 290Z';
const GLASS = 'M140 186C162 138 192 114 242 107C340 95 490 93 580 103C640 111 696 146 738 184C540 176 330 176 140 186Z';
const spokes = (x, y) => Array.from({ length: 10 }, (_, i) => `<path d="M${x - 5} ${y - 12}L${x - 9} ${y - 47}H${x + 9}L${x + 5} ${y - 12}Z" transform="rotate(${i * 36} ${x} ${y})"/>`).join('');
const wheel = (x, clean) => `<circle cx="${x}" cy="336" r="68" fill="${clean ? '#15171a' : '#4a443c'}"/><circle cx="${x}" cy="336" r="50" fill="${clean ? '#2b2f34' : '#5d564b'}"/><g fill="${clean ? '#dfe4e8' : '#8b8272'}">${spokes(x, 336)}<circle cx="${x}" cy="336" r="14"/></g><circle cx="${x}" cy="336" r="50" fill="none" stroke="${clean ? '#f6f8f9' : '#978d7b'}" stroke-width="4"/>`;
// Always the same spots, so every build gives the same file
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const mud = Array.from({ length: 120 }, () => {
  const wheelX = rnd() < 0.5 ? 270 : 930, near = rnd() < 0.7, x = near ? wheelX + (rnd() - 0.6) * 340 : 70 + rnd() * 1050, y = 336 - Math.pow(rnd(), 1.8) * 150, r = 2 + rnd() * 9;
  return `<ellipse cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" rx="${r.toFixed(1)}" ry="${(r * (0.5 + rnd() * 0.5)).toFixed(1)}"/>`;
}).join('');

const layer = clean => {
  const id = clean ? 'c' : 'd';
  return `<path d="M188 336A82 82 0 0 1 352 336ZM848 336A82 82 0 0 1 1012 336Z" fill="#17191c"/><path d="${BODY}" fill="url(#${id}-paint)"/><g clip-path="url(#body)">
<path d="M40 292C300 306 860 306 1150 290V350H40Z" fill="${clean ? '#0a2a57' : '#5b5f5c'}"/>
${clean ? '<path d="M60 236C330 214 820 212 1130 262V276C820 238 330 240 60 262Z" fill="#8fb9ee" opacity=".55"/><path d="M800 188C900 194 1010 206 1070 232C980 220 880 208 790 204Z" fill="#d8e9ff" opacity=".85"/><path d="M200 104C330 80 520 78 610 94C520 86 330 88 214 108Z" fill="#cfe3ff" opacity=".9"/>'
    : `<path d="M40 262C300 246 860 250 1150 280V350H40Z" fill="#7b6a50" opacity=".55"/><g fill="#5e4d36">${mud}</g><path d="M60 210C330 194 800 196 1110 236" fill="none" stroke="#a9aba4" stroke-width="5" opacity=".6"/>`}</g>
<path d="${GLASS}" fill="url(#${id}-glass)"/>
${clean ? '<path d="M560 101L500 179H440L510 97ZM430 95L372 177H350L410 95Z" fill="#fff" opacity=".28"/>' : '<path d="M160 180C220 120 300 112 330 112C300 130 260 160 250 180ZM520 178C600 120 640 130 690 160C650 160 600 170 590 180Z" fill="#a59a86" opacity=".7"/>'}
<g fill="none" stroke="${clean ? '#0a2a57' : '#4f5557'}" stroke-width="12"><path d="M318 98L306 180"/><path d="M520 96L532 180"/></g>
<g fill="none" stroke="${clean ? '#0b2c5c' : '#4c5254'}" stroke-width="3"><path d="M306 182C300 230 312 262 350 300"/><path d="M532 180C538 230 538 270 530 306"/><path d="M742 184C760 220 762 262 750 306"/></g>
<g fill="${clean ? '#bcd6f7' : '#7f8482'}"><rect x="330" y="212" width="46" height="8" rx="4"/><rect x="556" y="210" width="46" height="8" rx="4"/></g>
<path d="M1040 224C1080 232 1112 250 1120 268C1090 266 1058 254 1030 232Z" fill="${clean ? '#f7fbff' : '#a69d8b'}"/><path d="M64 226C82 214 104 214 112 222C108 240 86 250 62 250Z" fill="${clean ? '#d3262f' : '#7d4a42'}"/>
<path d="M716 166C736 152 764 156 768 172C760 184 730 186 716 180Z" fill="${clean ? '#12407f' : '#62696b'}"/>
${wheel(270, clean)}${wheel(930, clean)}`;
};
const stop = list => list.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('');
const gradient = (id, list) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stop(list)}</linearGradient>`;
const svg = (cls, inner) => `<svg class="${cls}" viewBox="0 40 1200 380" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">${inner}</svg>`;
export default `${svg('dirty', `<defs><clipPath id="body"><path d="${BODY}"/></clipPath>${gradient('c-paint', [[0, '#3f86dc'], [0.42, '#1c5cb0'], [0.5, '#5b9be8'], [0.56, '#154a94'], [1, '#0d3570']])}${gradient('d-paint', [[0, '#8b9395'], [0.5, '#757e81'], [1, '#686a66']])}${gradient('c-glass', [[0, '#5c7388'], [1, '#1b2733']])}${gradient('d-glass', [[0, '#8b8c85'], [1, '#64665f']])}</defs>
<ellipse cx="600" cy="402" rx="560" ry="12" fill="#a59d91"/>${layer(false)}`)}
${svg('clean', `<ellipse cx="600" cy="402" rx="560" ry="12" fill="#a59d91"/>${layer(true)}<path d="M1010 120C1014 150 1022 158 1052 162C1022 166 1014 174 1010 204C1006 174 998 166 968 162C998 158 1006 150 1010 120Z" fill="#fff"/>`)}`;
