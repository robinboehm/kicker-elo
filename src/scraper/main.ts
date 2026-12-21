#!/usr/bin/env node
/**
 * Scrapes league games and tournaments from tfvb.de (or dtfb.de) into the
 * SQLite database and recomputes ELO. Port of legacy/scraper/main.cpp.
 *
 *   npm run scrape -- ./db-tfvb.sqlite -l sources/tfvb-league.sources -t 23 24
 */
// tfvb.de prints Berlin wall-clock times; the original server ran in that zone.
process.env.TZ = 'Europe/Berlin';

import { readFileSync } from 'node:fs';
import { program } from 'commander';
import { CompetitionType } from '../types/database.js';
import { ScraperDatabase } from './database.js';
import { Downloader } from './downloader.js';
import {
  scrapeLeagueGame,
  scrapeLeagueSeason,
  scrapeTournament,
  scrapeTournamentOverview,
  scrapeTournamentPage,
  TournamentSource,
  type ScrapedCompetition
} from './scrape-utils.js';

const TOURNAMENT_OVERVIEW: Record<TournamentSource, string> = {
  [TournamentSource.TFVB]: 'https://tfvb.de/index.php/turniere',
  [TournamentSource.DTFB]: 'https://dtfb.de/wettbewerbe/turnierserie/turnierergebnisse'
};

/** Reads sources/player-names.tsv: "id<TAB>first<TAB>last", # comments. */
export function readNameFile(path: string): { id: number; firstName: string; lastName: string }[] {
  const out: { id: number; firstName: string; lastName: string }[] = [];
  for (const raw of readFileSync(path, 'utf-8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [id, firstName, lastName] = raw.split('\t').map((x) => x.trim());
    if (!(Number(id) > 0) || firstName === undefined || !lastName) throw new Error(`${path}: invalid line "${line}"`);
    out.push({ id: Number(id), firstName, lastName });
  }
  return out;
}

export function readSourceFiles(paths: string[]): string[] {
  const urls: string[] = [];
  for (const path of paths) {
    for (const raw of readFileSync(path, 'utf-8').split('\n')) {
      const line = raw.trim();
      if (line && !line.startsWith('#')) urls.push(line);
    }
  }
  return [...new Set(urls)];
}

/** Resolves a link found on a scraped page; only same-site links are followed. */
export function absolute(href: string, base: string): string {
  const url = new URL(href, base);
  if (url.origin !== new URL(base).origin) throw new Error(`off-site link ignored: ${url}`);
  return url.toString();
}



function sameMatches(a: ScrapedCompetition['matches'], b: ScrapedCompetition['matches']): boolean {
  const key = (m: ScrapedCompetition['matches'][number]) => `${m.position}|${m.score1}|${m.score2}|${m.playerIds.join(',')}`;
  return a.length === b.length && a.every((m, i) => key(m) === key(b[i]));
}

/**
 * Stores a scraped competition. New competitions are added like the C++
 * scraper did. With `replace`, the matches of an existing competition are
 * replaced if the page now shows something different (results entered
 * later, corrected line-ups, merged player accounts).
 * Returns the number of matches written (0 = nothing changed).
 */
function store(db: ScraperDatabase, tfvbId: number, type: CompetitionType, c: ScrapedCompetition, replace = false): number {
  return db.transaction(() => {
    for (const p of c.players) db.addPlayer(p.id, p.firstName, p.lastName);
    const existing = db.getCompetition(tfvbId, type);
    const unrated = c.unrated ?? [];
    if (!existing && c.matches.length === 0 && unrated.length === 0) {
      // nothing to store yet (C++ created the empty competition anyway)
      db.addCompetition(tfvbId, type, c.name, c.dateTime);
      return 0;
    }
    const competitionId = existing?.id ?? db.addCompetition(tfvbId, type, c.name, c.dateTime);
    if (c.unrated && db.setUnratedMatches(competitionId, unrated)) {
      console.log(`  ${tfvbId}: ${unrated.length} games without rating (player without profile)`);
    }
    if (c.placements && db.setPlacements(competitionId, c.placements)) {
      console.log(`  ${tfvbId}: final standings stored (${c.placements.length} places)`);
    }
    if (existing && existing.matches.length > 0) {
      if (!replace || c.matches.length === 0 || sameMatches(existing.matches, c.matches)) return 0;
      console.log(`  ${tfvbId}: matches changed online (${existing.matches.length} -> ${c.matches.length}), replacing`);
      db.deleteMatches(existing.id);
    }
    for (const m of c.matches) {
      const [a, b, x, y] = m.playerIds;
      if (m.playerIds.length === 2) db.addSingleMatch(competitionId, m.position, m.score1, m.score2, a, b);
      else db.addDoubleMatch(competitionId, m.position, m.score1, m.score2, a, b, x, y);
    }
    return c.matches.length;
  });
}

async function main() {
  program
    .name('kicker-elo-scraper')
    .description('Scrapes foosball league games and tournaments from TFVB/DTFB and computes ELO')
    .argument('<sqlite>', 'path to SQLite database')
    .option('-l, --league-sources <paths...>', 'files with league overview URLs, one per line')
    .option('-t, --tournament-seasons <ids...>', 'tournament season ids (sportsmanager_filter_saison_id) to scrape')
    .option('-s, --tournament-source <source>', 'tfvb or dtfb', 'tfvb')
    .option('--kleague <k>', 'k-factor for 2-set league games (1-set games count half)', '18')
    .option('--ktournament <k>', 'k-factor for tournament games (mini-challengers count half)', '24')
    .option('--delay <ms>', 'pause between HTTP requests', '500')
    .option('--refresh-days <days>', 're-scrape stored competitions of the last N days and replace changed matches', '0')
    .option('--backfill-unrated', 'also read all stored tournaments of the given seasons, but only to store games without rating and final standings (rated matches stay untouched)')
    .option('-r, --recompute', 'force recomputation of ELO')
    .option('--names <path>', 'file with fixed player names (privacy requests, renames), applied after scraping')
    .parse();

  const opts = program.opts();
  const sqlitePath = program.args[0];
  const kLeague = parseFloat(opts.kleague);
  const kTournament = parseFloat(opts.ktournament);
  if (Number.isNaN(kLeague) || Number.isNaN(kTournament)) throw new Error('invalid k-factor');
  const source = String(opts.tournamentSource).toLowerCase() as TournamentSource;
  if (!Object.values(TournamentSource).includes(source)) throw new Error('tournament source must be tfvb or dtfb');

  console.log(`kLeague = ${kLeague}, kTournament = ${kTournament}`);
  const db = new ScraperDatabase(sqlitePath, kLeague, kTournament);
  const downloader = new Downloader(parseInt(opts.delay, 10));
  let changed = false;
  let failures = 0;
  const refreshDays = parseInt(opts.refreshDays, 10) || 0;
  const dayKey = (days: number) => {
    if (!(days > 0)) return Infinity;
    const d = new Date(Date.now() - days * 86400_000);
    return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  };
  const refreshFrom = dayKey(refreshDays);
  const backfill = !!opts.backfillUnrated;
  /** true if the rated matches of a stored competition may be replaced from a fresh scrape */
  const refreshable = (tfvbId: number, type: CompetitionType) => {
    const c = db.getCompetition(tfvbId, type);
    return !c || c.matches.length === 0 || c.dateKey >= refreshFrom;
  };
  /** true if a competition should be scraped (again) */
  const wanted = (tfvbId: number, type: CompetitionType) =>
    refreshable(tfvbId, type) || (backfill && type === CompetitionType.Tournament);

  try {
    // ---- league games
    const leagueSources = readSourceFiles(opts.leagueSources ?? []);
    console.log(`Scraping ${leagueSources.length} league URLs`);
    const seenGames = new Set<number>();
    for (const sourceUrl of leagueSources) {
      let games;
      try {
        games = scrapeLeagueSeason(await downloader.download(sourceUrl));
      } catch (e) {
        failures++;
        console.error(`League overview failed ${sourceUrl}: ${e}`);
        continue;
      }
      const todo = games.filter(g => !seenGames.has(g.tfvbId) && wanted(g.tfvbId, CompetitionType.League));
      games.forEach(g => seenGames.add(g.tfvbId));
      console.log(`${sourceUrl}: ${games.length} games, ${todo.length} new`);

      for (const game of todo) {
        try {
          const scraped = scrapeLeagueGame(await downloader.download(absolute(game.url, sourceUrl)));
          if (!scraped) {
            console.warn(`League game ${game.tfvbId}: invalid match date, skipped`);
            continue;
          }
          scraped.warnings.forEach(w => console.warn(`League game ${game.tfvbId}: ${w}`));
          const n = store(db, game.tfvbId, CompetitionType.League, scraped, true);
          if (n > 0) console.log(`League game ${game.tfvbId} ${scraped.name}: ${n} matches`);
          if (n > 0) changed = true;
        } catch (e) {
          failures++;
          console.error(`League game ${game.tfvbId} failed: ${e}`);
        }
      }
    }

    // ---- tournaments (only when seasons are given, like the C++ version)
    for (const season of opts.tournamentSeasons ?? []) {
      const overviewUrl = TOURNAMENT_OVERVIEW[source];
      let pages: string[];
      try {
        pages = scrapeTournamentOverview(
          await downloader.download(overviewUrl, { cookies: { sportsmanager_filter_saison_id: String(season) } })
        );
      } catch (e) {
        failures++;
        console.error(`Tournament overview (season ${season}) failed: ${e}`);
        continue;
      }
      console.log(`Season ${season}: ${pages.length} tournaments`);

      for (const page of pages) {
        try {
          const disciplines = scrapeTournamentPage(await downloader.download(absolute(page, overviewUrl)));
          for (const t of disciplines) {
            if (!wanted(t.tfvbId, CompetitionType.Tournament)) continue;
            const scraped = scrapeTournament(await downloader.download(absolute(t.url, overviewUrl)), source);
            if (typeof scraped === 'string') {
              console.warn(`Tournament ${t.tfvbId}: ${scraped}`);
              continue;
            }
            scraped.warnings.forEach(w => console.warn(`Tournament ${t.tfvbId}: ${w}`));
            const n = store(db, t.tfvbId, CompetitionType.Tournament, scraped, refreshable(t.tfvbId, CompetitionType.Tournament));
            if (n > 0) console.log(`Tournament ${t.tfvbId} ${scraped.name}: ${n} matches`);
            if (n > 0) changed = true;
          }
        } catch (e) {
          failures++;
          console.error(`Tournament page ${page} failed: ${e}`);
        }
      }
    }

    if (opts.names) {
      const n = db.applyNames(readNameFile(opts.names));
      console.log(`Fixed names from ${opts.names}: ${n} changed`);
    }

    if (changed || opts.recompute) db.recompute();
    else console.log('Not recomputing, since nothing changed');
  } finally {
    db.close();
  }

  console.log(`Done: ${downloader.requestCount} requests, ${failures} failures`);
  if (failures > 0) process.exitCode = 2;
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
