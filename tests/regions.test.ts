import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'cheerio';
import { parseLicense, parseOverviewDate, scrapeLeagueGame, scrapeTournament, TournamentSource } from '../src/scraper/scrape-utils.ts';
import { compactTournament, disciplineCompetitionName, idLicense, licenseId, splitKtName } from '../src/scraper/national.ts';
import { seasonOptions } from '../src/scraper/sites.ts';
import { regionById } from '../src/regions.ts';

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

const mtfvTournament = `<html><body><div><div>
    <table class="uk-table contentpaneopen"><tr><td>Halle, Samstag, 06.12.2026 11:00, Turnier</td></tr><tr><td>Mini Challenger: OD</td></tr></table>
    </div>
    <div>${link(1, 'Eins, Anna')} ${link(2, 'Zwei, Bert')} ${link(3, 'Drei, Carl')} ${link(4, 'Vier, Dora')}</div>
    <table class="contentpaneopen">
      <tr class="sectiontableheader"><th><strong>Gewinner</strong></th><th id="bildID_0"></th><th>Verlierer</th><th id="bildID_1"></th></tr>
      <tr class="sectiontableentry1"><td> Eins, Anna<br />Zwei, Bert </td><td id="bildID_2"></td><td> Drei, Carl<br />Vier, Dora </td><td id="bildID_3"></td></tr>
      <tr class="sectiontableentry2"><td> Drei, Carl<br />Vier, Dora </td><td id="bildID_4"></td><td> Eins, Anna<br />Zwei, Bert </td><td id="bildID_5"></td></tr>
    </table></div></body></html>`;

/** tfvh.de: header table without "uk-table", one nested table per side like tfvb.de */
const side = (...names: string[]) => `<table><tbody>${names.map(n => `<tr><td>${n}</td></tr>`).join('')}</tbody></table>`;
const nestedTournament = `<html><body>
    <table class="contentpaneopen"><tr><td>Alsfeld Stadthalle, Sa., 28.11.2026 00:00 Uhr, 34Meldungen</td></tr><tr><td>Landesmeisterschaft 2026: Herren Einzel</td></tr></table>
    <table class="contentpaneopen"><tr class="sectiontableentry1"><td>1</td><td>${link(1, 'Eins, Anna')}</td></tr></table>
    <div>${link(2, 'Zwei, Bert')} ${link(3, 'Drei, Carl')}</div>
    <table>
      <tr class="sectiontableentry1"><td>${side('Eins, Anna')}</td><td>${side('Zwei, Bert')}</td></tr>
      <tr class="sectiontableentry2"><td>${side('Eins, Anna')}</td><td>${side('Drei, Carl')}</td></tr>
    </table></body></html>`;

for (const source of [TournamentSource.MTFV, TournamentSource.AUTO]) {
  test(`mtfv.de tournament (${source}): winner/loser rows without nested tables`, () => {
    const t = scrapeTournament(load(mtfvTournament), source);
    assert.notEqual(typeof t, 'string', String(t));
    if (typeof t === 'string') return;
    // read bottom-up like tfvb.de: the last row is the first game
    assert.deepEqual(t.matches.map(m => m.playerIds), [[3, 4, 1, 2], [1, 2, 3, 4]]);
  });
}

test('tfvh.de tournament (auto): plain header table, nested tables per side', () => {
  const t = scrapeTournament(load(nestedTournament), TournamentSource.AUTO);
  assert.notEqual(typeof t, 'string', String(t));
  if (typeof t === 'string') return;
  assert.equal(t.name, 'Landesmeisterschaft 2026: Herren Einzel');
  assert.deepEqual(t.dateTime, { day: 28, month: 11, year: 2026, hour: 0, minute: 0 });
  assert.deepEqual(t.matches.map(m => m.playerIds), [[1, 3], [1, 2]]);
});

test('tournament seasons of a SportsManager site, newest first', () => {
  const html = `<select name="other"><option value="9">x</option></select>
    <select name="filter_saison_id" onchange="this.form.submit()"><option value="28" selected="selected">2026/27</option><option value="27">2025/26</option></select>`;
  assert.deepEqual(seasonOptions(html), ['28', '27']);
});

test('license from a SportsManager profile page', () => {
  assert.equal(parseLicense('<td>Nationale Spielernr.:</td><td> <b>05-3422</b></td>'), '05-3422');
  assert.equal(parseLicense('<td>Nationale Spielernr.:&nbsp;</td><td></td>'), null);
  assert.equal(licenseId('05-3422'), 503422);
  assert.equal(idLicense(503422), '05-3422');
  assert.equal(idLicense(1200081), '12-0081');
});

test('Kickertool export: all games with discipline, names also of players without number', () => {
  const p = (_id: string) => ({ _id, type: 'player', firstName: 'F' + _id, lastName: 'L' });
  const c = compactTournament({
    tournaments: [{ name: 'Cup', startTime: '2026-12-05T23:00:00.000Z' }],
    disciplines: [{ _id: 'd1', name: 'Herreneinzel' }, { _id: 'd2', name: 'Offenes Doppel' }],
    stages: [{ _id: 's1', disciplineIds: ['d1'] }, { _id: 's2', disciplineIds: ['d2'] }],
    entries: [p('02-1'), p('02-2'), { _id: 'hash-x', type: 'player_name', name: 'Karl  Rothörl' },
      { _id: 't1', type: 'team', players: ['02-1', '02-2'] }, { _id: 't2', type: 'team', players: ['12-3', '12-4'] }],
    matches: [
      { state: 'played', stageId: 's1', entries: ['02-1', '02-2'], winner: 1, startTime: '2026-12-06T10:00:00Z' },
      { state: 'played', stageId: 's1', entries: ['02-1', 'hash-x'], winner: 0, startTime: '2026-12-06T10:05:00Z' },
      { state: 'played', stageId: 's2', entries: ['t1', 't2'], draw: true, startTime: '2026-12-06T10:10:00Z' },
      { state: 'open', stageId: 's1', entries: ['02-1', '02-2'] },
    ],
  }, '2026-12-06');
  assert.equal(c!.day, 20261206);
  assert.deepEqual(c!.disciplines, ['Herreneinzel', 'Offenes Doppel']);
  assert.deepEqual(c!.games, [[['02-1'], ['02-2'], 0, 0], [['02-1'], ['hash-x'], 1, 0], [['02-1', '02-2'], ['12-3', '12-4'], 0.5, 1]]);
  assert.equal(c!.names['02-1'], 'F02-1\tL\t');
  assert.equal(c!.names['hash-x'], 'Karl Rothörl');
  assert.deepEqual(splitKtName(c!.names['02-1']), ['F02-1', 'L']);
  assert.deepEqual(splitKtName('Karl Rothörl'), ['Karl', 'Rothörl']);
  assert.equal(disciplineCompetitionName('Cup', 'Herreneinzel', 2), 'Cup: Herreneinzel');
  assert.equal(disciplineCompetitionName('Cup', 'Discipline 1', 1), 'Cup');
});

test('championship names of the ratings', () => {
  const ev = (id: string, name: string) => regionById(id)!.championship!.pattern.exec(name)?.slice(1, 3) ?? null;
  assert.deepEqual(ev('berlin', 'Berliner Meisterschaften 2026: Herren Doppel'), ['Berliner Meisterschaften 2026', 'Herren Doppel']);
  assert.deepEqual(ev('mtfv', 'MTFV Landesmeisterschaft: Landesmeisterschaft Herren Einzel'), ['MTFV Landesmeisterschaft', 'Herren Einzel']);
  assert.deepEqual(ev('saarland', 'Saarlandmeisterschaft: Herreneinzel'), ['Saarlandmeisterschaft', 'Herreneinzel']);
  assert.deepEqual(ev('hessen', 'Landesmeisterschaft Tfvh 2026: Herren Doppel'), ['Landesmeisterschaft Tfvh 2026', 'Herren Doppel']);
  assert.deepEqual(ev('bremen', 'Landesmeisterschaft 2026: Damen Einzel'), ['Landesmeisterschaft 2026', 'Damen Einzel']);
  assert.deepEqual(ev('bayern', 'Bayerische Meisterschaft 2026 (BTFV e.V.): Dameneinzel'), ['Bayerische Meisterschaft 2026', 'Dameneinzel']);
  assert.equal(ev('saarland', 'Saarlandmeisterschaft Hansberg: Mixed'), null, 'other table makes are not the championship');
  assert.equal(ev('niedersachsen', 'Oldenburger Stadtmeisterschaft: Offenes Doppel'), null);
});

test('start day from the tournament season overview', () => {
  assert.deepEqual(parseOverviewDate('22.12.2026'), { year: 2026, month: 12, day: 22 });
  assert.deepEqual(parseOverviewDate('14.-15.11.2010'), { year: 2010, month: 11, day: 14 });
  assert.deepEqual(parseOverviewDate('30.11.-01.12.2019'), { year: 2019, month: 11, day: 30 });
  assert.deepEqual(parseOverviewDate('31.12.-01.01.2020'), { year: 2019, month: 12, day: 31 });
  assert.equal(parseOverviewDate('Ergebnisse'), null);
});
