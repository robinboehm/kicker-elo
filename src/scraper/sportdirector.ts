#!/usr/bin/env node
/**
 * League games of Bayern from the BTFV "Sport-Director" (btfv.de/sportdirector),
 * which is not SportsManager: seasons -> leagues -> match reports ("Spielberichte").
 *
 * A report lists the games with abbreviated names ("Wolfrum, A."), its statistics
 * table the full names of both teams ("Wolfrum, Andreas"); the games are matched
 * to them per team. Players have no ids there, so a player is one full name: the
 * id is assigned here and kept in the database (same name = same player). DTFB
 * licenses ("Spielernummer 00-2582") come from the site's player search.
 *
 *   npx tsx src/scraper/sportdirector.ts db-bayern.sqlite [-t latest|all] [--refresh-days 45] [--licenses-max 400]
 */
import { program } from 'commander';
import type { CheerioAPI } from 'cheerio';
import { CompetitionType } from '../types/database.js';
import { ScraperDatabase } from './database.js';
import { Downloader } from './downloader.js';
import { load } from './html.js';

export const SPORTDIRECTOR = 'https://btfv.de/sportdirector';

export interface SdGame {
  position: number;
  double: boolean;
  score1: number;
  score2: number;
  /** full names "Last, First", home side first */
  home: string[];
  away: string[];
}

export interface SdReport {
  league: string;
  date: { year: number; month: number; day: number };
  home: string;
  away: string;
  games: SdGame[];
  warnings: string[];
}

const text = ($: CheerioAPI, el: any) => $(el).text().replace(/\s+/g, ' ').trim();

/** "Wolfrum, Andreas" -> "Wolfrum, A." */
export const abbreviate = (full: string) => {
  const cut = full.lastIndexOf(', ');
  return cut > 0 ? `${full.slice(0, cut)}, ${full.slice(cut + 2).charAt(0)}.` : full;
};

/** One match report. null if it has no result yet. */
export function parseReport(html: string): SdReport | null {
  const $ = load(html);
  const h1 = $('h1').first();
  const league = text($, h1.clone().children('small').remove().end());
  const dm = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(text($, h1.find('small')));
  // newer reports: score board ("tafel"); older ones (until about 2020): "<h2>Heim</h2> <h2> gegen </h2> <h2>Gast</h2>"
  const teams = $('h2').toArray().map(h => text($, h));
  const vs = teams.indexOf('gegen');
  const home = text($, $('.tafel-name.heim').first()) || (vs > 0 ? teams[vs - 1] : '');
  const away = text($, $('.tafel-name.gast').first()) || (vs > 0 ? teams[vs + 1] ?? '' : '');
  if (!dm || !home || !away) return null;
  const date = { day: Number(dm[1]), month: Number(dm[2]), year: Number(dm[3]) };
  const warnings: string[] = [];

  // statistics: "H1 | Wolfrum, Andreas | ..." and "G1 | ..." -> abbreviation -> full names per side
  const roster = { H: new Map<string, string[]>(), G: new Map<string, string[]>() };
  $('td').each((_, td) => {
    const m = /^([HG])\d+$/.exec(text($, td));
    if (!m) return;
    const full = text($, $(td).next('td'));
    if (!full.includes(', ')) return;
    const map = roster[m[1] as 'H' | 'G'];
    const k = abbreviate(full);
    map.set(k, [...new Set([...(map.get(k) ?? []), full])]);
  });
  const resolve = (side: 'H' | 'G', short: string) => {
    const list = roster[side].get(short) ?? (roster[side].has(abbreviate(short)) ? roster[side].get(abbreviate(short)) : undefined);
    return list?.length === 1 ? list[0] : null;
  };

  const games: SdGame[] = [];
  let position = 0;
  // newer: id="block1doppel"/"block1einzel"; older: id="doppel13"/"einzel16"
  $('table[id^="block"], table[id^="doppel"], table[id^="einzel"]').each((_, table) => {
    const double = /doppel/i.test($(table).attr('id') ?? '');
    const rows = $(table).find('tbody tr').toArray();
    for (let i = 0; i < rows.length; i += double ? 2 : 1) {
      position++;
      const cells = (r: any) => $(r).children('td').toArray();
      const first = cells(rows[i]);
      if (first.length < 4) continue;
      const score = /^(\d+):(\d+)$/.exec(text($, first[3]));
      const names = [[text($, first[0])], [text($, first[2])]];
      if (double) {
        const second = rows[i + 1] ? cells(rows[i + 1]) : [];
        names[0].push(second[0] ? text($, second[0]) : '');
        names[1].push(second[1] ? text($, second[1]) : '');
      }
      if (!score) continue; // not played
      const homeFull = names[0].map(n => resolve('H', n));
      const awayFull = names[1].map(n => resolve('G', n));
      if (names.flat().some(n => !n) || [...homeFull, ...awayFull].some(n => !n)) {
        warnings.push(`game ${position}: players ${names.flat().join(' / ')} not identified`);
        continue;
      }
      games.push({ position, double, score1: Number(score[1]), score2: Number(score[2]), home: homeFull as string[], away: awayFull as string[] });
    }
  });
  return { league, date, home, away, games, warnings };
}

/** Season ids of the site (archive menu) */
export function seasonIds(html: string): number[] {
  return [...new Set([...html.matchAll(/\/saison\/anzeigen\/(\d+)/g)].map(m => Number(m[1])))].sort((a, b) => b - a);
}

/**
 * "Spielernummer 00-2582" of a player search with exactly one hit of that name,
 * null without one, undefined if the page is no search result (the site limits
 * how many searches one may make in a row).
 */
export function parseLicenseSearch(html: string, fullName: string): string | null | undefined {
  const $ = load(html);
  if ($('.sd-spielersuche-profil').length === 0) return /Keine Spielernummer gefunden/.test(html) ? null : undefined;
  const hits = $('.sd-spielersuche-profil').toArray()
    .filter(li => text($, $(li).find('h3')) === fullName)
    .map(li => /\b(\d\d-\d{1,5})\b/.exec(text($, li))?.[1])
    .filter(Boolean) as string[];
  return new Set(hits).size === 1 ? hits[0] : null;
}

async function main() {
  program
    .argument('<sqlite>')
    .option('-t, --seasons <which>', '"latest" (the two newest seasons) or "all"', 'latest')
    .option('--refresh-days <days>', 'read stored reports of the last N days again', '45')
    .option('--licenses-max <n>', 'player searches per run at most', '400')
    .option('--licenses-recheck-days <days>', 'look again for players without license after N days', '30')
    .option('--licenses-delay <ms>', 'pause between player searches', '3000')
    .option('--kleague <k>', 'k-factor for league games', '18')
    .option('--ktournament <k>', 'k-factor for tournament games', '24')
    .option('--delay <ms>', 'pause between HTTP requests', '500')
    .parse();
  const opts = program.opts();
  const db = new ScraperDatabase(program.args[0], parseFloat(opts.kleague), parseFloat(opts.ktournament));
  const dl = new Downloader(parseInt(opts.delay, 10));
  let failures = 0, changed = false, searchRequests = 0;

  // players by full name ("Last, First"); new ones get the next free id
  const ids = new Map<string, number>();
  for (const p of db['db'].prepare('SELECT id, firstName, lastName FROM players').all() as any[]) ids.set(`${p.lastName}, ${p.firstName}`, p.id);
  // (ids from 90,000,000 on are profiles from Kickertool tournaments, see kickertool-tournaments.ts)
  let nextId = Math.max(0, ...[...ids.values()].filter(id => id < 90_000_000)) + 1;
  const playerId = (full: string) => {
    let id = ids.get(full);
    if (id === undefined) {
      id = nextId++;
      ids.set(full, id);
      const cut = full.lastIndexOf(', ');
      db.addPlayer(id, full.slice(cut + 2), full.slice(0, cut));
    }
    return id;
  };

  const refreshFrom = (() => {
    const d = new Date(Date.now() - (parseInt(opts.refreshDays, 10) || 0) * 86400_000);
    return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  })();
  const stored = (id: number) =>
    db['db'].prepare('SELECT id, year * 10000 + month * 100 + day AS d FROM competitions WHERE tfvbId = ? AND type = ?').get(id, CompetitionType.League) as { id: number; d: number } | undefined;

  try {
    // the start page is empty; every other page has the season menu (archive) and the current leagues
    const home = await dl.fetchText(`${SPORTDIRECTOR}/spieler/suche`);
    let seasons = seasonIds(home);
    if (opts.seasons !== 'all') seasons = seasons.slice(0, 2);
    const leagues = new Set<number>([...home.matchAll(/\/liga\/anzeigen\/(\d+)/g)].map(m => Number(m[1])));
    for (const s of seasons) {
      try {
        const page = await dl.fetchText(`${SPORTDIRECTOR}/saison/anzeigen/${s}`);
        // the menu links the current season's leagues on every page; collect all, duplicates are skipped
        for (const m of page.matchAll(/\/liga\/anzeigen\/(\d+)/g)) leagues.add(Number(m[1]));
      } catch (e) { failures++; console.error(`season ${s}: ${e}`); }
    }
    console.log(`Seasons ${seasons.join(', ')}: ${leagues.size} leagues`);

    for (const l of [...leagues].sort((a, b) => a - b)) {
      let reports: number[];
      try {
        const page = await dl.fetchText(`${SPORTDIRECTOR}/liga/anzeigen/${l}`);
        reports = [...new Set([...page.matchAll(/\/spielbericht\/anzeigen\/(\d+)/g)].map(m => Number(m[1])))];
      } catch (e) { failures++; console.error(`league ${l}: ${e}`); continue; }
      for (const r of reports) {
        const old = stored(r);
        if (old && old.d < refreshFrom) continue;
        let report: SdReport | null;
        try {
          report = parseReport(await dl.fetchText(`${SPORTDIRECTOR}/spielbericht/anzeigen/${r}`));
        } catch (e) { failures++; console.error(`report ${r}: ${e}`); continue; }
        if (!report || report.games.length === 0) continue;
        report.warnings.forEach(w => console.warn(`League game ${r}: ${w}`));
        const rep = report;
        const n = db.transaction(() => {
          const before = old ? db.competitionGameCount(r, CompetitionType.League) : 0;
          if (old && before === rep.games.length) return 0; // unchanged
          const cid = old?.id ?? db.addCompetition(r, CompetitionType.League, `${rep.home} vs. ${rep.away}`, { ...rep.date, hour: 0, minute: 0 });
          if (old) db.deleteMatches(cid);
          for (const g of rep.games) {
            const h = g.home.map(playerId), a = g.away.map(playerId);
            if (g.double) db.addDoubleMatch(cid, g.position, g.score1, g.score2, h[0], h[1], a[0], a[1]);
            else db.addSingleMatch(cid, g.position, g.score1, g.score2, h[0], a[0]);
          }
          return rep.games.length;
        });
        if (n > 0) { changed = true; console.log(`League game ${r} ${rep.league}: ${rep.home} vs. ${rep.away}: ${n} matches`); }
      }
    }

    // licenses from the player search
    const recheck = Math.floor(Date.now() / 1000) - (parseInt(opts.licensesRecheckDays, 10) || 30) * 86400;
    const todo = db.playersWithoutLicense(recheck).slice(0, parseInt(opts.licensesMax, 10) || 400);
    const names = new Map([...ids].map(([full, id]) => [id, full]));
    let found = 0, searched = 0;
    const searchDl = new Downloader(parseInt(opts.licensesDelay, 10));
    for (const id of todo) {
      const full = names.get(id);
      if (!full) continue;
      const cut = full.lastIndexOf(', ');
      try {
        const url = `${SPORTDIRECTOR}/spieler/suche?nachname=${encodeURIComponent(full.slice(0, cut))}&vorname=${encodeURIComponent(full.slice(cut + 2))}`;
        let html = await searchDl.fetchText(url);
        let license = parseLicenseSearch(html, full);
        if (license === undefined) {
          // the site pauses the search after a few dozen requests in a row
          await new Promise(r => setTimeout(r, 60_000));
          html = await searchDl.fetchText(url);
          license = parseLicenseSearch(html, full);
        }
        if (license === undefined) {
          console.warn(`Licenses: no search result for ${id}, stopping the searches for this run: ${load(html)('main, body').first().text().replace(/\s+/g, ' ').slice(0, 200)}`);
          break;
        }
        db.setLicense(id, license);
        searched++;
        if (license) found++;
      } catch (e) { failures++; console.error(`license of ${id}: ${e}`); }
    }
    searchRequests = searchDl.requestCount;
    console.log(`Licenses: ${searched} of ${todo.length} players searched, ${found} with license`);

    if (changed) db.recompute();
    else console.log('Not recomputing, since nothing changed');
  } finally {
    db.close();
  }
  console.log(`Done: ${dl.requestCount + searchRequests} requests, ${failures} failures`);
  if (failures > 0) process.exitCode = 2;
}

if (process.argv[1]?.endsWith('sportdirector.ts') || process.argv[1]?.endsWith('sportdirector.js')) {
  main().catch(e => { console.error(e); process.exit(1); });
}
