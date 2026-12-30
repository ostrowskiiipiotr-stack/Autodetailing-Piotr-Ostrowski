// Visitor statistics without cookies and without personal data: only daily totals are kept.
// Someone who comes twice in a day is recognised by a hash of IP address and browser with a random
// salt. Salt and hashes are deleted when the next day starts, so nobody can be followed over days.
import { HttpError, json, addDays, berlinDate, getSetting, putSetting, randomToken, sha256 } from './util.js';
import { session } from './auth.js';

const EVENTS = ['whatsapp', 'call', 'mail', 'instagram', 'calc', 'service'];
const SERVICES = ['interior', 'exterior', 'full', 'ceramic', 'ceramicplus', 'onestep', 'twostage', 'multistage'];
const SOURCES = [[/(^|\.)google\./, 'Google'], [/(^|\.)bing\.com$/, 'Bing'], [/(^|\.)instagram\.com$/, 'Instagram'], [/(^|\.)(facebook\.com|fb\.com)$/, 'Facebook'], [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)(whatsapp\.com|wa\.me)$/, 'WhatsApp'], [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'], [/(^|\.)ecosia\.org$/, 'Ecosia']];
const BOTS = /bot|crawl|spider|slurp|headless|lighthouse|preview|monitor|curl|wget|python|axios|externalhit|scan/i;
// Networks of data centres. Programs that open the page from there call themselves ordinary browsers,
// for example when Facebook checks a link that someone posted.
const DATA_CENTRES = /facebook|meta platforms|google|amazon|\baws\b|microsoft|azure|oracle|digitalocean|linode|\bovh\b|hetzner|contabo|vultr|choopa|constant company|leaseweb|m247|datacamp|scaleway|alibaba|tencent|huawei cloud|censys|palo alto|hosting|datacent|data cent|\bcolo\b|server/i;
const isProgram = (agent, network = '') => !agent || BOTS.test(agent) || DATA_CENTRES.test(network);

const count = (env, date, kind, value = '') =>
  env.DB.prepare('INSERT INTO stats (date, kind, value, n) VALUES (?, ?, ?, 1) ON CONFLICT (date, kind, value) DO UPDATE SET n = n + 1').bind(date, kind, value);

function source(referrer) {
  if (!referrer) return 'direct';
  let host;
  try { host = new URL(String(referrer)).hostname.replace(/^www\./, '').toLowerCase(); } catch { return 'direct'; }
  return SOURCES.find(([test]) => test.test(host))?.[1] || host.slice(0, 60) || 'direct';
}

async function todaysSalt(env, today) {
  const old = await getSetting(env, 'stat-salt');
  if (old?.date === today) return old.salt;
  await forgetVisitors(env);
  await putSetting(env, 'stat-salt', { date: today, salt: randomToken() });
  return (await getSetting(env, 'stat-salt')).salt;
}
const forgetVisitors = env => env.DB.batch([env.DB.prepare('DELETE FROM seen'), env.DB.prepare("DELETE FROM settings WHERE key = 'stat-salt'")]);

export async function countVisit(request, env, body) {
  const ip = request.headers.get('cf-connecting-ip') || 'local', agent = request.headers.get('user-agent') || '';
  if (isProgram(agent, request.cf?.asOrganization) || !(await env.VISIT_LIMIT.limit({ key: ip })).success || (await session(request, env))) return json({ ok: true });
  const today = berlinDate();
  if (body.event === 'view') {
    const steps = [count(env, today, 'view')];
    const hash = await sha256([await todaysSalt(env, today), ip, agent].join('|'));
    if ((await env.DB.prepare('INSERT OR IGNORE INTO seen (hash) VALUES (?)').bind(hash).run()).meta.changes) {
      const hour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit' }).format(new Date());
      steps.push(count(env, today, 'visitor'), count(env, today, 'source', source(body.referrer)), count(env, today, 'hour', hour),
        count(env, today, 'device', /iPad|Tablet/i.test(agent) ? 'tablet' : /Mobi|Android|iPhone/i.test(agent) ? 'phone' : 'computer'),
        count(env, today, 'country', /^[A-Z]{2}$/.test(request.cf?.country) ? request.cf.country : ''));
    }
    await env.DB.batch(steps);
  } else {
    if (!EVENTS.includes(body.event) || (body.event === 'service' && !SERVICES.includes(body.value))) throw new HttpError(400, 'invalid');
    await count(env, today, body.event, body.event === 'service' ? body.value : '').run();
  }
  return json({ ok: true });
}
export const countBooking = env => count(env, berlinDate(), 'booking').run();

// Called by the daily clean-up: also covers days on which nobody visits
export async function cleanStats(env) {
  if ((await getSetting(env, 'stat-salt'))?.date !== berlinDate()) await forgetVisitors(env);
  await env.DB.prepare('DELETE FROM stats WHERE date < ?').bind(berlinDate(-800)).run();
}

export async function readStats(env, days) {
  if (![7, 30, 90, 365].includes(days)) throw new HttpError(400, 'invalid');
  const today = berlinDate(), from = addDays(today, 1 - days), before = addDays(from, -days);
  const [totals, old, daily, first] = await env.DB.batch([
    env.DB.prepare('SELECT kind, value, SUM(n) AS n FROM stats WHERE date >= ? GROUP BY kind, value ORDER BY n DESC').bind(from),
    env.DB.prepare('SELECT kind, SUM(n) AS n FROM stats WHERE date >= ? AND date < ? GROUP BY kind').bind(before, from),
    env.DB.prepare("SELECT date, n FROM stats WHERE kind = 'visitor' AND date >= ? ORDER BY date").bind(from),
    env.DB.prepare('SELECT MIN(date) AS d FROM stats')
  ]);
  return json({ from, today, totals: totals.results, old: old.results, daily: daily.results, first: first.results[0].d, before });
}
