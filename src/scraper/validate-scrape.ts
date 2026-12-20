#!/usr/bin/env node
/**
 * Re-downloads a random sample of competitions that are already stored in a
 * database (e.g. one written by the original C++ scraper), parses them with
 * the current parsers and compares the result with the stored rows.
 * Read-only on the database.
 *
 *   npm run validate:scrape -- ./db-tfvb.sqlite --sample 50 --since 2022
 */
process.env.TZ = 'Europe/Berlin';

import Database from 'better-sqlite3';
import { program } from 'commander';
import { Downloader } from './downloader.js';
import { scrapeLeagueGame, scrapeTournament, TournamentSource, type ScrapedCompetition } from './scrape-utils.js';

program
  .argument('<sqlite>')
  .option('--sample <n>', 'competitions per type', '30')
  .option('--since <year>', 'only competitions from this year on (old pages are gone)', '2022')
  .option('--delay <ms>', 'pause between requests', '300')
  .parse();
const opts = program.opts();
const db = new Database(program.args[0], { readonly: true, fileMustExist: true });
const downloader = new Downloader(parseInt(opts.delay, 10));

type Row = [number, number, number, number, number, number, number, number];
const storedMatches = (competitionId: number): Row[] =>
  (db.prepare('SELECT position, type, score1, score2, p1, p11, p2, p22 FROM matches WHERE competition_id = ? ORDER BY position').all(competitionId) as any[])
    .map(r => [r.position, r.type, r.score1, r.score2, r.p1, r.p11, r.p2, r.p22]);
const scrapedMatches = (c: ScrapedCompetition): Row[] =>
  c.matches.map(m => {
    const [a, b, x, y] = m.playerIds;
    return m.playerIds.length === 2 ? [m.position, 1, m.score1, m.score2, a, 0, b, 0] : [m.position, 2, m.score1, m.score2, a, b, x, y];
  });

const URLS: Record<number, (id: number) => string> = {
  1: id => `https://tfvb.de/index.php/landesliga?task=begegnung_spielplan&id=${id}`,
  3: id => `https://tfvb.de/index.php/turniere?task=turnierdisziplin&id=${id}`
};

let identical = 0;
let different = 0;
let unavailable = 0;
for (const type of [1, 3]) {
  const sample = db.prepare(`
    SELECT c.id, c.tfvbId, c.name, c.year, c.month, c.day, c.unixTimestamp FROM competitions c
    WHERE c.type = ? AND c.year >= ? AND EXISTS (SELECT 1 FROM matches m WHERE m.competition_id = c.id)
    ORDER BY random() LIMIT ?`).all(type, parseInt(opts.since, 10), parseInt(opts.sample, 10)) as any[];

  for (const c of sample) {
    const label = `${type === 1 ? 'league' : 'tournament'} ${c.tfvbId} (${c.year}-${c.month}-${c.day})`;
    let scraped: ScrapedCompetition | string | null;
    try {
      const $ = await downloader.download(URLS[type](c.tfvbId));
      scraped = type === 1 ? scrapeLeagueGame($) : scrapeTournament($, TournamentSource.TFVB);
    } catch (e) {
      scraped = String(e);
    }
    if (!scraped || typeof scraped === 'string') {
      unavailable++;
      console.log(`??   ${label}: not parseable now (${scraped ?? 'no date'})`);
      continue;
    }
    const a = JSON.stringify(scrapedMatches(scraped));
    const b = JSON.stringify(storedMatches(c.id));
    const unix = Math.floor(
      new Date(scraped.dateTime.year, scraped.dateTime.month - 1, scraped.dateTime.day, scraped.dateTime.hour, scraped.dateTime.minute).getTime() / 1000
    );
    const problems = [
      a !== b && `matches differ (${scraped.matches.length} scraped vs ${storedMatches(c.id).length} stored)`,
      scraped.name !== c.name && `name "${scraped.name}" vs "${c.name}"`,
      unix !== c.unixTimestamp && `time ${unix} vs ${c.unixTimestamp}`
    ].filter(Boolean);
    if (problems.length === 0) identical++;
    else different++;
    console.log(`${problems.length ? 'DIFF' : 'OK  '} ${label}${problems.length ? ': ' + problems.join(', ') : ''}`);
  }
}
console.log(`\n${identical} identical, ${different} different, ${unavailable} not available`);
db.close();
