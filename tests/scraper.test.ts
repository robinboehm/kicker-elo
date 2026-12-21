/**
 * Parser tests against real pages from tfvb.de. The expected rows were
 * exported from the database written by the original C++ scraper, so these
 * tests prove both versions read the same data from the same HTML.
 */
process.env.TZ = 'Europe/Berlin';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load, lastIdParam, qtToInt } from '../src/scraper/html.ts';
import {
  scrapeLeagueGame,
  scrapeLeagueSeason,
  scrapeTournament,
  TournamentSource,
  type ScrapedCompetition
} from '../src/scraper/scrape-utils.ts';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

/** "tfvbId|position|score1|score2|type|p1|p11|p2|p22" rows, as in the C++ database */
function expectedRows(file: string, tfvbId: number): string[] {
  return fixture(file).trim().split('\n').filter(l => l.startsWith(`${tfvbId}|`));
}
function toRows(tfvbId: number, c: ScrapedCompetition): string[] {
  return c.matches.map(m => {
    const [a, b, x, y] = m.playerIds;
    const cols = m.playerIds.length === 2 ? [1, a, 0, b, 0] : [2, a, b, x, y];
    return [tfvbId, m.position, m.score1, m.score2, ...cols].join('|');
  });
}
const unix = (c: ScrapedCompetition) =>
  new Date(c.dateTime.year, c.dateTime.month - 1, c.dateTime.day, c.dateTime.hour, c.dateTime.minute).getTime() / 1000;

test('league game page is parsed exactly like the C++ scraper', () => {
  const game = scrapeLeagueGame(load(fixture('game14644.html')));
  assert.ok(game);
  assert.equal(game.name, 'cassiopeia eins! vs. BKB Supersonic II');
  assert.equal(unix(game), 1725300000);
  assert.deepEqual(toRows(14644, game), expectedRows('game14644.expected.txt', 14644));
});

for (const id of [1300, 1485]) {
  test(`tournament ${id} is parsed exactly like the C++ scraper`, () => {
    const t = scrapeTournament(load(fixture(`t${id}.html`)), TournamentSource.TFVB);
    assert.ok(typeof t !== 'string', String(t));
    assert.match(t.name, /^Mini-Challenger/); // half k-factor depends on this name
    assert.deepEqual(toRows(id, t), expectedRows('tournaments.expected.txt', id));
  });
}

test('league overview lists every game once', () => {
  const games = scrapeLeagueSeason(load(fixture('league240.html')));
  assert.equal(games.length, 90);
  assert.equal(new Set(games.map(g => g.tfvbId)).size, 90);
  assert.ok(games.every(g => g.url.includes('begegnung_spielplan')));
});

test('live and unconfirmed games are skipped, team names containing "live" are not', () => {
  const html = `<html><body><table>
    <tr><td><a href="/x?task=begegnung_spielplan&veranstaltungid=1&id=1">A vs B</a> <span>live</span></td></tr>
    <tr><td><a href="/x?task=begegnung_spielplan&veranstaltungid=1&id=2">Olive vs C</a></td></tr>
    <tr><td><a href="/x?task=begegnung_spielplan&veranstaltungid=1&id=3">D vs E</a><span>unbestätigt</span></td></tr>
  </table></body></html>`;
  assert.deepEqual(scrapeLeagueSeason(load(html)).map(g => g.tfvbId), [2]);
});

test('tournament without a parseable date is rejected instead of dated today', () => {
  const html = `<html><body><div id="right_sidebar"><table class="contentpaneopen"><tr><td>kein Datum</td></tr><tr><td>Name</td></tr></table></div></body></html>`;
  assert.equal(typeof scrapeTournament(load(html), TournamentSource.TFVB), 'string');
});

test('Qt number parsing semantics', () => {
  assert.equal(qtToInt(' 6 '), 6);
  assert.equal(qtToInt('6a'), null);
  assert.equal(lastIdParam('/index.php?task=spieler_details&id=123'), 123);
  assert.equal(lastIdParam('/index.php?task=spieler_details&id=123&Itemid=5'), 0);
});

test('tournament final standings (Endplatzierungen)', () => {
  const t = scrapeTournament(load(fixture('t1485.html')), TournamentSource.TFVB);
  assert.ok(typeof t !== 'string');
  assert.deepEqual(t.placements?.slice(0, 3), [
    { place: 1, playerIds: [7181, 7183] },
    { place: 2, playerIds: [7177, 8020] },
    { place: 3, playerIds: [179] }
  ]);
  assert.equal(t.placements?.length, 6);
});
