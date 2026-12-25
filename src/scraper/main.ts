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
import Database from 'better-sqlite3';
import { CompetitionType } from '../types/database.js';
import { ScraperDatabase } from './database.js';
import { isLicense } from './national.js';
import { Downloader } from './downloader.js';
import { siteById, profileUrl, seasonOptions } from './sites.js';
import {
  KICKERTOOL_API,
  matchGames,
  normName,
  parseResultPage,
  parseTournament,
  type KtTournamentRef,
  type StoredGame
} from './kickertool.js';
import {
  scrapeLeagueGame,
  scrapeLeagueSeason,
  scrapeTournament,
  parseLicense,
  scrapeTournamentOverview,
  scrapeTournamentPage,
  TournamentSource,
  type ScrapedCompetition
} from './scrape-utils.js';


/** Reads sources/player-merges.tsv: "old id<TAB>kept id", # comments. */
export function readMergeFile(path: string): Map<number, number> {
  const out = new Map<number, number>();
  for (const raw of readFileSync(path, 'utf-8').split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [from, to] = line.split(/\s+/).map(Number);
    if (!(from > 0 && to > 0) || from === to) throw new Error(`${path}: invalid line "${raw}"`);
    out.set(from, to);
  }
  return out;
}

/** Duplicate profiles (see --merges): old id -> kept id, applied to everything scraped. */
let merges = new Map<number, number>();
const merged = (id: number) => merges.get(id) ?? id;
function applyMerges(c: ScrapedCompetition): ScrapedCompetition {
  if (merges.size === 0) return c;
  const ids = (l: number[]) => l.map(merged);
  return {
    ...c,
    players: c.players.filter(p => !merges.has(p.id)),
    matches: c.matches.map(m => ({ ...m, playerIds: ids(m.playerIds) })),
    unrated: c.unrated?.map(m => ({ ...m, playerIds: ids(m.playerIds) })),
    placements: c.placements?.map(p => ({ ...p, playerIds: ids(p.playerIds) })),
  };
}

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



/** "p1,p2,p11,p22" as stored in tournament_draws, from scraped player ids */
const drawKey = (ids: number[]) => (ids.length === 2 ? `${ids[0]},${ids[1]},0,0` : `${ids[0]},${ids[2]},${ids[1]},${ids[3]}`);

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
  c = applyMerges(c);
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
    // tfvb.de shows draws as a win of one team; keep the draws found on Kickertool
    if (type === CompetitionType.Tournament && existing) {
      const draws = db.tournamentDraws(competitionId);
      if (draws.size > 0) c = { ...c, matches: c.matches.map(m => (draws.get(m.position) === drawKey(m.playerIds) ? { ...m, score1: 1, score2: 1 } : m)) };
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

/** yyyymmdd of today minus/plus `days` */
const shiftDay = (dayKey: number, days: number) => {
  const d = new Date(Date.UTC(Math.floor(dayKey / 10000), (Math.floor(dayKey / 100) % 100) - 1, dayKey % 100) + days * 86400_000);
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
};

/**
 * Reads the finished tournaments of the given Kickertool result pages and
 * marks the matching stored tfvb.de games as draws (see kickertool.ts).
 * Tournaments are read again when they changed, or while not all of their
 * games are matched and they are at most `recheckDays` old (tfvb.de often
 * publishes the results some days later).
 */
const dayNumber = (d: { year: number; month: number; day: number }) => Date.UTC(d.year, d.month - 1, d.day) / 86400_000;

async function syncKickertool(db: ScraperDatabase, downloader: Downloader, slugs: string[], recheckDays: number) {
  let changed = 0, failures = 0, read = 0;
  const today = (() => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); })();
  const recheckFrom = shiftDay(today, -recheckDays);
  const seen = new Set<string>();
  for (const slug of slugs) {
    let refs: KtTournamentRef[];
    try {
      refs = parseResultPage(JSON.parse(await downloader.fetchText(`${KICKERTOOL_API}/page/${encodeURIComponent(slug)}`)));
    } catch (e) {
      failures++;
      console.error(`Kickertool page ${slug} failed: ${e}`);
      continue;
    }
    for (const ref of refs) {
      if (ref.state !== 'finished' || seen.has(ref.id)) continue;
      seen.add(ref.id);
      const prev = db.getKickertoolTournament(ref.id);
      const due = !prev || prev.updatedAt !== ref.updatedAt || (prev.matched < prev.played && prev.dayKey >= recheckFrom);
      if (!due) continue;
      let t;
      try {
        t = parseTournament(JSON.parse(await downloader.fetchText(`${KICKERTOOL_API}/tournaments/${encodeURIComponent(ref.id)}`)));
      } catch (e) {
        failures++;
        console.error(`Kickertool tournament ${ref.id} failed: ${e}`);
        continue;
      }
      read++;
      if (!t) continue;
      const tournament = t;
      const stored: StoredGame[] = db.tournamentGames(shiftDay(t.dayKey, -1), shiftDay(t.dayKey, 1)).map(g => ({
        matchId: g.matchId,
        competitionId: g.competitionId,
        dayKey: g.dayKey,
        position: g.position,
        teams: (g.type === 1 ? [[g.n1], [g.n2]] : [[g.n1, g.n11], [g.n2, g.n22]])
          .map(team => team.map(n => normName(n ?? '')).sort()) as [string[], string[]],
      }));
      const matched = matchGames(tournament, stored);
      const games = matched.flatMap((g, i) => (g ? [{ matchId: g.matchId, draw: tournament.games[i].draw }] : []));
      const draws = games.filter(g => g.draw).length;
      db.transaction(() => {
        db.setKickertoolGames(ref.id, games);
        db.saveKickertoolTournament(ref.id, ref.updatedAt, tournament.dayKey, tournament.games.length, games.length, draws);
      });
      console.log(`Kickertool ${slug} ${tournament.dayKey} ${tournament.name}: ${games.length}/${tournament.games.length} games matched, ${draws} draws`);
    }
  }
  // also after a re-scrape of tfvb.de, so always
  changed = db.transaction(() => db.reconcileTournamentDraws());
  console.log(`Kickertool: ${read} tournaments read, ${changed} games changed`);
  return { changed, failures };
}

/**
 * Draws from the Kickertool tournaments of the DTFB calendar, as kept in the
 * cache of the Germany-wide rating (national.ts --cache). Its games carry DTFB
 * licenses, so they are matched by the players' licenses instead of names: this
 * works for every Landesverband whose profiles show licenses, without knowing
 * its Kickertool result pages. Only the draw flag is used, nothing is stored
 * from Kickertool but the tournament id.
 */
function syncKickertoolCache(db: ScraperDatabase, cachePath: string, recheckDays: number) {
  const today = (() => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); })();
  const recheckFrom = shiftDay(today, -recheckDays);
  const cache = new Database(cachePath, { readonly: true });
  const rows = cache.prepare("SELECT id, updated_at, day, name, games FROM kickertool WHERE day > 0 AND games != '[]'").all() as any[];
  cache.close();
  let read = 0, matchedTotal = 0, drawsTotal = 0;
  for (const r of rows) {
    const prev = db.getKickertoolTournament(r.id);
    if (prev && prev.updatedAt === r.updated_at && !(prev.matched < prev.played && prev.dayKey >= recheckFrom)) continue;
    // games with players without DTFB number (cache format 2) cannot be matched by license
    const list = (JSON.parse(r.games) as [string[], string[], number][]).filter(([a, b]) => [...a, ...b].every(isLicense));
    const t = { dayKey: r.day as number, games: list.map(([a, b, x]) => ({ teams: [[...a].sort(), [...b].sort()] as [string[], string[]], draw: x === 0.5 })) };
    const stored: StoredGame[] = db.tournamentGames(shiftDay(t.dayKey, -1), shiftDay(t.dayKey, 1)).map(g => ({
      matchId: g.matchId,
      competitionId: g.competitionId,
      dayKey: g.dayKey,
      position: g.position,
      teams: (g.type === 1 ? [[g.l1], [g.l2]] : [[g.l1, g.l11], [g.l2, g.l22]]).map(team => team.map(l => l ?? '').sort()) as [string[], string[]],
    }));
    read++;
    const matched = matchGames(t as any, stored);
    const games = matched.flatMap((g, i) => (g ? [{ matchId: g.matchId, draw: t.games[i].draw }] : []));
    const draws = games.filter(g => g.draw).length;
    db.transaction(() => {
      db.setKickertoolGames(r.id, games);
      db.saveKickertoolTournament(r.id, r.updated_at, t.dayKey, t.games.length, games.length, draws);
    });
    matchedTotal += games.length;
    drawsTotal += draws;
    if (games.length) console.log(`Kickertool ${t.dayKey} ${r.name}: ${games.length}/${t.games.length} games matched, ${draws} draws`);
  }
  const changed = db.transaction(() => db.reconcileTournamentDraws());
  console.log(`Kickertool (DTFB calendar): ${read} tournaments checked, ${matchedTotal} games matched, ${drawsTotal} draws, ${changed} games changed`);
  return { changed };
}

/** Licenses are only needed for the Germany-wide rating; they do not change any ELO here. */
async function syncLicenses(db: ScraperDatabase, downloader: Downloader, urlTemplate: string, recheckDays: number, max: number) {
  const ids = db.playersWithoutLicense(Math.floor(Date.now() / 1000) - recheckDays * 86400).slice(0, max);
  let found = 0;
  let failures = 0;
  for (const id of ids) {
    try {
      const $ = await downloader.download(urlTemplate.replace('{id}', String(id)));
      const license = parseLicense($.html());
      db.setLicense(id, license);
      if (license) found++;
    } catch (e) {
      failures++;
      console.error(`License of player ${id} failed: ${e}`);
    }
  }
  console.log(`Licenses: ${ids.length} profiles read, ${found} with license`);
  return { failures };
}

async function main() {
  program
    .name('kicker-elo-scraper')
    .description('Scrapes foosball league games and tournaments from TFVB/DTFB and computes ELO')
    .argument('<sqlite>', 'path to SQLite database')
    .option('-l, --league-sources <paths...>', 'files with league overview URLs, one per line')
    .option('-t, --tournament-seasons <ids...>', 'tournament season ids (sportsmanager_filter_saison_id) to scrape; "latest" = the two newest, "all" = every season of the site')
    .option('-s, --tournament-source <site>', 'SportsManager site, see src/scraper/sites.ts (tfvb, dtfb, mtfv, hamburg, nrw, …)', 'tfvb')
    .option('--kleague <k>', 'k-factor for 2-set league games (1-set games count half)', '18')
    .option('--ktournament <k>', 'k-factor for tournament games (mini-challengers count half)', '24')
    .option('--delay <ms>', 'pause between HTTP requests', '500')
    .option('--max-league-minutes <minutes>', 'stop reading new league games after N minutes (the rest follows in the next run)')
    .option('--refresh-days <days>', 're-scrape stored competitions of the last N days and replace changed matches', '0')
    .option('--backfill-unrated', 'also read all stored tournaments of the given seasons, but only to store games without rating and final standings (rated matches stay untouched)')
    .option('-r, --recompute', 'force recomputation of ELO')
    .option('--kickertool <path>', 'file with Kickertool result page slugs (live.kickertool3.de/<slug>), one per line: draws of tournament games')
    .option('--kickertool-cache <path>', 'Kickertool cache of the Germany-wide rating (de-cache.sqlite): draws of tournament games, matched by DTFB license')
    .option('--kickertool-recheck-days <days>', 'read Kickertool tournaments of the last N days again while not all games are matched', '60')
    .option('--licenses [url]', 'read DTFB license numbers from player profile pages, URL with {id} (default: a profile URL of the site), e.g. https://tfvb.de/index.php/landesliga?task=spieler_details&id={id}')
    .option('--licenses-recheck-days <days>', 'look again for players without license after N days', '30')
    .option('--licenses-max <n>', 'profile pages to read per run at most', '3000')
    .option('--merges <path>', 'file with duplicate profiles of one person (old id, kept id), applied before scraping')
    .option('--names <path>', 'file with fixed player names (privacy requests, renames), applied after scraping')
    .parse();

  const opts = program.opts();
  const sqlitePath = program.args[0];
  const kLeague = parseFloat(opts.kleague);
  const kTournament = parseFloat(opts.ktournament);
  if (Number.isNaN(kLeague) || Number.isNaN(kTournament)) throw new Error('invalid k-factor');
  const site = siteById(String(opts.tournamentSource));
  const source: TournamentSource = site.layout;

  console.log(`kLeague = ${kLeague}, kTournament = ${kTournament}`);
  const db = new ScraperDatabase(sqlitePath, kLeague, kTournament);
  const downloader = new Downloader(parseInt(opts.delay, 10));
  let changed = false;
  let failures = 0;
  if (opts.merges) {
    merges = readMergeFile(opts.merges);
    const n = db.mergePlayers(merges);
    console.log(`Merged duplicate profiles from ${opts.merges}: ${n} rows changed`);
    if (n > 0) changed = true;
  }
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
    // time budget for league games: a site with many new competitions (first scrape of
    // newly found leagues) is read over several runs; what is left counts as new next time
    const leagueDeadline = opts.maxLeagueMinutes ? Date.now() + Number(opts.maxLeagueMinutes) * 60_000 : Infinity;
    let leftOver = 0;
    for (const sourceUrl of leagueSources) {
      if (Date.now() > leagueDeadline) { leftOver++; continue; }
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
        if (Date.now() > leagueDeadline) { leftOver++; break; }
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

    if (leftOver) console.log(`League time budget used up: ${leftOver} league overviews not finished, the next run continues`);

    // ---- tournaments (only when seasons are given, like the C++ version)
    const overviewUrl = site.tournaments;
    let seasons: string[] = opts.tournamentSeasons ?? [];
    if (seasons.includes('all') || seasons.includes('latest')) {
      try {
        const all = seasonOptions((await downloader.download(overviewUrl)).html());
        seasons = seasons.includes('all') ? all : all.slice(0, 2);
        console.log(`Tournament seasons of ${site.id}: ${seasons.join(' ')}`);
      } catch (e) {
        failures++;
        console.error(`Tournament seasons of ${site.id} failed: ${e}`);
        seasons = [];
      }
    }
    for (const season of seasons) {
      let pages: ReturnType<typeof scrapeTournamentOverview>;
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

      for (const { url: page, date: shownDate } of pages) {
        const overviewDate = site.keepPageDates ? null : shownDate;
        try {
          const disciplines = scrapeTournamentPage(await downloader.download(absolute(page, overviewUrl)));
          for (const t of disciplines) {
            // mtfv.de shows wrong dates on some tournament pages (all 21.11.2025), the overview has them right
            if (overviewDate && db.fixCompetitionDate(t.tfvbId, CompetitionType.Tournament, overviewDate, 7)) {
              console.log(`Tournament ${t.tfvbId}: date corrected from the season overview`);
              changed = true;
            }
            if (!wanted(t.tfvbId, CompetitionType.Tournament)) continue;
            const scraped = scrapeTournament(await downloader.download(absolute(t.url, overviewUrl)), source);
            if (typeof scraped === 'string') {
              console.warn(`Tournament ${t.tfvbId}: ${scraped}`);
              continue;
            }
            if (overviewDate && Math.abs(dayNumber(scraped.dateTime) - dayNumber(overviewDate)) > 7) {
              scraped.warnings.push(`page date ${scraped.dateTime.day}.${scraped.dateTime.month}.${scraped.dateTime.year} differs from the season overview, using ${overviewDate.day}.${overviewDate.month}.${overviewDate.year}`);
              scraped.dateTime = { ...scraped.dateTime, ...overviewDate };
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

    if (opts.kickertool) {
      const slugs = readSourceFiles([opts.kickertool]);
      const r = await syncKickertool(db, downloader, slugs, parseInt(opts.kickertoolRecheckDays, 10) || 0);
      failures += r.failures;
      if (r.changed > 0) changed = true;
    }

    if (opts.licenses) {
      const r = await syncLicenses(db, downloader, opts.licenses === true ? profileUrl(site) : String(opts.licenses),
        parseInt(opts.licensesRecheckDays, 10) || 30, parseInt(opts.licensesMax, 10) || 3000);
      failures += r.failures;
    }

    if (opts.kickertoolCache) {
      const r = syncKickertoolCache(db, String(opts.kickertoolCache), parseInt(opts.kickertoolRecheckDays, 10) || 0);
      if (r.changed > 0) changed = true;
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
