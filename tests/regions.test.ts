import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'cheerio';
import { parseLicense, scrapeLeagueGame, scrapeTournament, TournamentSource } from '../src/scraper/scrape-utils.ts';
import { compactTournament, idLicense, licenseId } from '../src/scraper/national.ts';

const link = (id: number, name: string) =>
  `<a href="https://mtfv.de/ligabetrieb/aktuelle-saison?task=spieler_details&id=${id}">${name}</a>`;

/** mtfv.de league game: running totals with the game's own score in a title attribute */
const mtfvLeague = (score: string) => `<html><body>
  <table class="contentpaneopen"><tr><td>Samstag, 18.04.2026 11:00, Halle</td></tr></table>
  <table><tr><th class="sectiontableheader"></th>
  <th class="sectiontableheader" style="text-align: left"><a href="#">Wettbewerbe</a> &gt; <a href="#">Landesliga</a> &gt; Team A&nbsp;vs.&nbsp;Team B</th></tr>
  <tr class="sectiontableentry1"><td>1</td><td id="bilder_heim_1"></td><td>${link(1, 'Eins, Anna')}</td>
    <td>${score}</td><td>${link(2, 'Zwei, Bert')}</td><td id="bilder_gast_1"></td></tr>
  </table></body></html>`;

test('mtfv.de league game: score from the title, not the running totals', () => {
  const g = scrapeLeagueGame(load(mtfvLeague(
    '<span title="3:6"><span>11<br/><span>+3</span></span><span>:</span><span><strong>18</strong><br/><span>+6</span></span></span>')))!;
  assert.equal(g.name, 'Team A vs. Team B');
  assert.deepEqual(g.matches, [{ position: 0, score1: 3, score2: 6, playerIds: [1, 2] }]);
  assert.deepEqual(g.warnings, []);
});

test('mtfv.de league game: score split into spans (older seasons)', () => {
  const g = scrapeLeagueGame(load(mtfvLeague('<span><span>3</span><span>:</span><span><strong>5</strong></span></span>')))!;
  assert.deepEqual(g.matches.map(m => [m.score1, m.score2]), [[3, 5]]);
});

test('mtfv.de tournament: winner/loser rows without nested tables', () => {
  const html = `<html><body><div><div>
    <table class="uk-table contentpaneopen"><tr><td>Halle, Samstag, 06.12.2026 11:00, Turnier</td></tr><tr><td>Mini Challenger: OD</td></tr></table>
    </div>
    <div>${link(1, 'Eins, Anna')} ${link(2, 'Zwei, Bert')} ${link(3, 'Drei, Carl')} ${link(4, 'Vier, Dora')}</div>
    <table class="contentpaneopen">
      <tr class="sectiontableheader"><th><strong>Gewinner</strong></th><th id="bildID_0"></th><th>Verlierer</th><th id="bildID_1"></th></tr>
      <tr class="sectiontableentry1"><td> Eins, Anna<br />Zwei, Bert </td><td id="bildID_2"></td><td> Drei, Carl<br />Vier, Dora </td><td id="bildID_3"></td></tr>
      <tr class="sectiontableentry2"><td> Drei, Carl<br />Vier, Dora </td><td id="bildID_4"></td><td> Eins, Anna<br />Zwei, Bert </td><td id="bildID_5"></td></tr>
    </table></div></body></html>`;
  const t = scrapeTournament(load(html), TournamentSource.MTFV);
  assert.notEqual(typeof t, 'string', String(t));
  if (typeof t === 'string') return;
  // read bottom-up like tfvb.de: the last row is the first game
  assert.deepEqual(t.matches.map(m => m.playerIds), [[3, 4, 1, 2], [1, 2, 3, 4]]);
});

test('license from a SportsManager profile page', () => {
  assert.equal(parseLicense('<td>Nationale Spielernr.:</td><td> <b>05-3422</b></td>'), '05-3422');
  assert.equal(parseLicense('<td>Nationale Spielernr.:&nbsp;</td><td></td>'), null);
  assert.equal(licenseId('05-3422'), 503422);
  assert.equal(idLicense(503422), '05-3422');
  assert.equal(idLicense(1200081), '12-0081');
});

test('Kickertool export: only games with licensed players, draws as 0.5', () => {
  const p = (_id: string) => ({ _id, type: 'player', firstName: 'F' + _id, lastName: 'L' });
  const c = compactTournament({
    tournaments: [{ name: 'Cup', startTime: '2026-12-05T23:00:00.000Z' }],
    entries: [p('02-1'), p('02-2'), p('player-x'), { _id: 't1', type: 'team', players: ['02-1', '02-2'] },
      { _id: 't2', type: 'team', players: ['12-3', '12-4'] }],
    matches: [
      { state: 'played', entries: ['02-1', '02-2'], winner: 1, startTime: '2026-12-06T10:00:00Z' },
      { state: 'played', entries: ['02-1', 'player-x'], winner: 0, startTime: '2026-12-06T10:05:00Z' },
      { state: 'played', entries: ['t1', 't2'], draw: true, startTime: '2026-12-06T10:10:00Z' },
      { state: 'open', entries: ['02-1', '02-2'] },
    ],
  }, '2026-12-06');
  assert.equal(c!.day, 20261206);
  assert.deepEqual(c!.games, [[['02-1'], ['02-2'], 0], [['02-1', '02-2'], ['12-3', '12-4'], 0.5]]);
  assert.equal(c!.names['02-1'], 'F02-1 L');
  assert.equal(c!.names['player-x'], undefined);
});
