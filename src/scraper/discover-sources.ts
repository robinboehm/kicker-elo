#!/usr/bin/env node
/**
 * Discovers the league overview URLs of every competition menu of a
 * Landesverband's SportsManager site for every season (by submitting the
 * season filter), and merges them into a sources file (existing lines are kept).
 *
 *   npm run sources:discover -- sources/tfvb-league.sources
 *   npm run sources:discover -- sources/mtfv-league.sources mtfv
 *   npm run sources:discover -- sources/hamburg-league.sources hamburg
 *
 * Sites without fixed league menus (src/scraper/sites.ts): every
 * "?view=sportsmanager" menu link of the home page that lists competitions.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { load, collectElements, root, attr } from './html.js';
import { siteById } from './sites.js';

async function post(url: string, body: Record<string, string>): Promise<string> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'kicker-elo-scraper' },
    body: new URLSearchParams(body)
  });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

const target = process.argv[2] ?? 'sources/tfvb-league.sources';
const site = siteById(process.argv[3] ?? 'tfvb');
const BASE = site.base;
/** competition ids on a page: links (veranstaltungid=…) and anchors of the season list (#vid…) */
const competitionIds = (html: string) => [...new Set([...html.matchAll(/(?:veranstaltungid=|#vid)(\d+)/g)].map(m => m[1]))];
/** the options of a menu's season filter, newest first */
const seasonOptions = (html: string) => {
  const $ = load(html);
  return collectElements(root($), e => e.name === 'option' && e.parent?.type === 'tag' && attr(e.parent as any, 'name') === 'filter_saison_id')
    .map(o => ({ id: attr(o, 'value'), label: $(o).text().trim() }));
};
const get = async (url: string) => {
  const res = await fetch(url, { headers: { 'User-Agent': 'kicker-elo-scraper' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
};

/** menu paths (relative to BASE) of the home page whose page links competitions */
async function findLeagueMenus(): Promise<string[]> {
  const home = await get(BASE);
  const origin = new URL(BASE).origin;
  const basePath = new URL(BASE).pathname.replace(/\/$/, '');
  const paths = new Set<string>();
  for (const m of home.matchAll(/href="([^"]*view=sportsmanager[^"]*)"/g)) {
    const url = new URL(m[1].replace(/&amp;/g, '&'), BASE);
    if (url.origin !== origin || !url.pathname.startsWith(basePath + '/')) continue;
    paths.add(url.pathname.slice(basePath.length + 1));
  }
  const menus: string[] = [];
  for (const path of [...paths].sort()) {
    if (/turnier|rangliste|termin|spielersuche|spielorte|vereine|statistik|schiedsrichter|hall-of-fame|mannschaften|anmeldung/i.test(path)) continue;
    const html = await get(`${BASE}/${path}`).catch(() => '');
    // some menus show a competition only as team list; keep those that show its games.
    // A season that has not started has no games yet: then look at the season before
    // (stfv.de shows the next season's Classic leagues months ahead).
    let ids = competitionIds(html).slice(0, 5);
    const previous = seasonOptions(html)[1];
    if (previous) ids = [...ids, ...competitionIds(await post(`${BASE}/${path}`, { filter_saison_id: previous.id, task: '' }).catch(() => '')).slice(0, 5)];
    for (const id of ids) {
      const page = await get(`${BASE}/${path}?task=veranstaltung&veranstaltungid=${id}`).catch(() => '');
      if (page.includes('begegnung_spielplan')) { menus.push(path); break; }
    }
    await new Promise(r => setTimeout(r, 200));
  }
  console.log(`League menus: ${menus.join(', ') || 'none'}`);
  return menus;
}

const MENUS = site.leagueMenus ?? await findLeagueMenus();
if (!MENUS.length) { console.log('no league menus'); process.exit(0); }
const existing = existsSync(target) ? readFileSync(target, 'utf8').split('\n') : [];
const known = new Set(existing.map(l => l.trim()).filter(l => l && !l.startsWith('#')));
const knownIds = new Set([...known].map(u => u.match(/veranstaltungid=(\d+)/)?.[1]).filter(Boolean));

const added: string[] = [];
const addIds = (menu: string, label: string, html: string) => {
  for (const id of competitionIds(html)) {
    if (knownIds.has(id)) continue;
    knownIds.add(id);
    added.push(`# ${menu} ${label}`, `${BASE}/${menu}?task=veranstaltung&veranstaltungid=${id}`);
    console.log(`new: ${menu} ${label} -> ${id}`);
  }
};

for (const menu of MENUS) {
  let page: string;
  try {
    page = await get(`${BASE}/${menu}`);
  } catch {
    continue; // menu does not exist (any more)
  }
  // each menu has its own season filter; a menu without one only shows the current season
  const seasons = seasonOptions(page);
  console.log(`${menu}: seasons ${seasons.map(s => s.label).join(', ') || 'none'}`);
  if (!seasons.length) addIds(menu, 'current', page);
  for (const season of seasons) {
    try {
      addIds(menu, season.label, await post(`${BASE}/${menu}`, { filter_saison_id: season.id, task: '' }));
    } catch (e) {
      console.warn(`${menu} ${season.label}: ${e}`);
    }
    await new Promise(r => setTimeout(r, 200));
  }
}

if (added.length) {
  writeFileSync(target, [...existing.filter((l, i, a) => i < a.length - 1 || l !== ''), ...added, ''].join('\n'));
}
console.log(`${added.length / 2} new sources written to ${target}`);
