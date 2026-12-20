#!/usr/bin/env node
/**
 * Discovers the league overview URLs of every TFVB competition menu for every
 * season by submitting the season filter on tfvb.de, and merges them into a
 * sources file (existing lines are kept).
 *
 *   npm run sources:discover -- sources/tfvb-league.sources
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { load, collectElements, root, attr } from './html.js';

const BASE = 'https://tfvb.de/index.php';
/** Berlin-internal competitions with league-style match reports */
const MENUS = [
  'landesliga', 'verbandsliga', 'bezirksliga', 'kreisliga', 'uebergangsliga',
  'pokal', 'b-pokal', 'relegation', 'qualifikation-regionalliga'
];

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
const existing = existsSync(target) ? readFileSync(target, 'utf8').split('\n') : [];
const known = new Set(existing.map(l => l.trim()).filter(l => l && !l.startsWith('#')));
const knownIds = new Set([...known].map(u => u.match(/veranstaltungid=(\d+)/)?.[1]).filter(Boolean));

const firstPage = load(await (await fetch(`${BASE}/landesliga`)).text());
const seasons = collectElements(root(firstPage), e => e.name === 'option' && e.parent?.type === 'tag' && attr(e.parent as any, 'name') === 'filter_saison_id')
  .map(o => ({ id: attr(o, 'value'), label: firstPage(o).text().trim() }));
console.log(`Seasons: ${seasons.map(s => s.label).join(', ')}`);

const added: string[] = [];
for (const menu of MENUS) {
  for (const season of seasons) {
    let html: string;
    try {
      html = await post(`${BASE}/${menu}`, { filter_saison_id: season.id, task: '' });
    } catch {
      continue; // menu does not exist (any more)
    }
    const ids = new Set([...html.matchAll(/veranstaltungid=(\d+)/g)].map(m => m[1]));
    for (const id of ids) {
      if (knownIds.has(id)) continue;
      knownIds.add(id);
      const url = `${BASE}/${menu}?task=veranstaltung&veranstaltungid=${id}`;
      added.push(`# ${menu} ${season.label}`, url);
      console.log(`new: ${menu} ${season.label} -> ${id}`);
    }
    await new Promise(r => setTimeout(r, 200));
  }
}

if (added.length) {
  writeFileSync(target, [...existing.filter((l, i, a) => i < a.length - 1 || l !== ''), ...added, ''].join('\n'));
}
console.log(`${added.length / 2} new sources written to ${target}`);
