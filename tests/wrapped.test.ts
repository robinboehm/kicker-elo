process.env.TZ = 'Europe/Berlin';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScraperDatabase } from '../src/scraper/database.ts';
import { CompetitionType } from '../src/types/database.ts';
import { WrappedData, topPercent, rankOf } from '../src/database/wrapped.ts';

const day = (year: number, month: number, d: number) => ({ year, month, day: d, hour: 19, minute: 0 });

function fixture(): string {
  const path = join(mkdtempSync(join(tmpdir(), 'wrapped-')), 'db.sqlite');
  const db = new ScraperDatabase(path, 18, 24);
  for (const [id, f, l] of [
    [1, 'Ada', 'A'], [2, 'Bea', 'B'], [3, 'Cem', 'C'], [4, 'Dan', 'D'], [5, 'Eva', 'E'],
  ] as const) db.addPlayer(id, f, l);

  // 2016: only Ada and Bea
  const old = db.addCompetition(1, CompetitionType.League, 'Alt vs. Neu', day(2016, 3, 2));
  db.addSingleMatch(old, 0, 6, 4, 1, 2);
  db.addSingleMatch(old, 1, 2, 6, 1, 2);

  // 2026, first day: a league match day (Ada loses first, then wins, draws a double)
  const league = db.addCompetition(2, CompetitionType.League, 'Team A vs. Team B', day(2026, 1, 10));
  db.addSingleMatch(league, 0, 3, 6, 1, 3);
  db.addSingleMatch(league, 1, 6, 2, 1, 2);
  db.addDoubleMatch(league, 2, 5, 5, 1, 4, 2, 3);
  // later tournament: only 1:0 scores
  const cup = db.addCompetition(3, CompetitionType.Tournament, 'Pokal: Offenes Doppel', day(2026, 2, 7));
  db.addDoubleMatch(cup, 0, 1, 0, 1, 4, 2, 5);
  db.addDoubleMatch(cup, 1, 1, 0, 1, 4, 3, 5);
  // Eva plays once in 2026 against Bea
  const late = db.addCompetition(4, CompetitionType.League, 'Team C vs. Team D', day(2026, 5, 1));
  db.addSingleMatch(late, 0, 0, 6, 5, 2);
  db.recompute();
  db.close();
  return path;
}

/** The fixture plus an earlier tournament where Ada played against two players without profile. */
function fixtureWithUnrated(): string {
  const path = fixture();
  const db = new ScraperDatabase(path, 18, 24);
  const open = db.addCompetition(5, CompetitionType.Tournament, 'Neujahr: Offenes Doppel', day(2026, 1, 3));
  db.setUnratedMatches(open, [
    { position: -0.5, score1: 1, score2: 0, playerIds: [1, 4, 0, 0], names: ['Ada A', 'Dan D', 'Nils N', 'Paul P'] },
  ]);
  db.close();
  return path;
}

test('topPercent and rankOf', () => {
  assert.equal(rankOf(10, [10, 10, 5]), 1, 'ties share the best rank');
  assert.equal(rankOf(5, [10, 10, 5]), 3);
  assert.equal(topPercent(1, 586), 1, 'at least 1 %');
  assert.equal(topPercent(40, 586), 7, 'rounded up');
  assert.equal(topPercent(293, 586), 50);
  assert.equal(topPercent(294, 586), null, 'lower half: no Top X %');
});

test('wrapped: counts, firsts, most, tournaments without score', () => {
  const data = new WrappedData(fixture(), [2026]);
  assert.deepEqual(data.activePlayers(2026), [1, 2, 3, 4, 5]);

  const w = data.build(1, 2026)!;
  const s = w.summary;
  assert.equal(s.games, 5);
  assert.deepEqual([s.wins, s.losses, s.draws], [3, 1, 1]);
  assert.deepEqual([s.singles, s.doubles, s.days], [2, 3, 2]);

  assert.equal(s.first.game?.date, '2026-01-10');
  assert.equal(s.first.game?.result, 'L');
  assert.deepEqual(s.first.game?.score, [3, 6]);
  assert.equal(s.first.loss?.opponents[0].name, 'Cem C');
  assert.equal(s.first.win?.opponents[0].name, 'Bea B', 'first win = second match of the day');

  // the draw is a double with Dan against Bea & Cem; both opponents count
  assert.equal(s.most.partner?.name, 'Dan D');
  assert.equal(s.most.partner?.count, 3);
  // opponents: Bea 3 games (2 wins), Cem 3 games (1 win, 1 loss), Eva 2 (2 wins)
  assert.equal(s.most.opponent?.count, 3);
  assert.equal(s.most.winsAgainst?.name, 'Bea B', 'tie on 2 wins: more games together wins');
  assert.equal(s.most.lossesAgainst?.name, 'Cem C');

  const cupMatch = data.build(5, 2026)!.summary.first.game!;
  assert.equal(cupMatch.tournament, true);
  assert.equal(cupMatch.score, null, 'tournament results have no score');

  assert.equal(w.top.games.rank, 1);
  assert.equal(w.top.games.topPercent, 20);
  assert.equal(w.top.eloGain, null, 'fewer than MIN_IMPROVED_GAMES rated games: not in the comparison');
  assert.equal(w.improved.of, 0);
  assert.equal(s.ratedGames, 5);
  assert.equal(s.bestDay?.date, '2026-02-07');
  assert.equal(s.bestDay?.wins, 2);
  assert.ok(s.bestDay!.change > 0);
  assert.ok(s.worstDay == null || (s.worstDay.date === '2026-01-10' && s.worstDay.change < 0));
});

test('wrapped: time machine only with games ten years earlier', () => {
  const data = new WrappedData(fixture(), [2026]);
  const ada = data.build(1, 2026)!;
  assert.equal(ada.timeMachine?.year, 2016);
  assert.equal(ada.timeMachine?.games, 2);
  assert.equal(ada.timeMachine?.activePlayers, 2);
  assert.ok(ada.timeMachine?.rank === 1 || ada.timeMachine?.rank === 2);
  assert.equal(data.build(3, 2026)!.timeMachine, null);
  assert.equal(data.build(1, 2025), null, 'no page without games in the year');
});

test('wrapped: games with players without profile count as games, not for ELO', () => {
  const data = new WrappedData(fixtureWithUnrated(), [2026]);
  const s = data.build(1, 2026)!.summary;
  assert.equal(s.games, 6);
  assert.equal(s.wins, 4);
  const first = s.first.game!;
  assert.equal(first.date, '2026-01-03');
  assert.equal(first.rated, false);
  assert.deepEqual(first.opponents.map((o) => o.name), ['Nils N', 'Paul P']);
  assert.ok(first.opponents.every((o) => o.id < 0), 'no player page for players without profile');
  assert.deepEqual(s.first.win, first);
  assert.equal(s.most.partner?.name, 'Dan D');
  assert.equal(s.most.partner?.count, 4);
  // ELO at the end of the year only comes from rated games
  const rated = new WrappedData(fixture(), [2026]).build(1, 2026)!.summary;
  assert.equal(s.eloEnd, rated.eloEnd);
  assert.equal(s.eloStart, rated.eloStart);
});

test('wrapped: Berlin championship with final standings', () => {
  const path = fixture();
  const db = new ScraperDatabase(path, 18, 24);
  const prelim = db.addCompetition(10, CompetitionType.Tournament, 'Berliner Meisterschaften 2026: Gemeinsame Vorrunde Doppel', day(2026, 11, 28));
  db.addDoubleMatch(prelim, 0, 1, 0, 1, 4, 2, 3);
  const final = db.addCompetition(11, CompetitionType.Tournament, 'Berliner Meisterschaften 2026: Herren Doppel', day(2026, 11, 28));
  db.addDoubleMatch(final, 0, 1, 0, 2, 3, 1, 4);
  db.addDoubleMatch(final, 1, 1, 0, 1, 4, 2, 5);
  db.setPlacements(final, [{ place: 1, playerIds: [1, 4] }, { place: 2, playerIds: [2, 5] }, { place: 3, playerIds: [2, 3] }]);
  db.recompute();
  db.close();

  const data = new WrappedData(path, [2026]);
  const bm = data.build(1, 2026)!.bm!;
  assert.equal(bm.title, 'Berliner Meisterschaften 2026');
  assert.deepEqual(bm.days, ['2026-11-28']);
  assert.deepEqual(bm.disciplines.map((d) => [d.name, d.place, d.of, d.partner?.name, d.wins, d.losses]), [
    ['Gemeinsame Vorrunde Doppel', null, null, 'Dan D', 1, 0],
    ['Herren Doppel', 1, 3, 'Dan D', 1, 1],
  ]);
  assert.deepEqual([bm.games, bm.wins, bm.losses], [3, 2, 1]);
  assert.ok(bm.eloBefore != null && bm.eloAfter != null);
  assert.ok(bm.bestWin && bm.bestWin.match.result === 'W');
  assert.equal(data.build(3, 2026)!.bm!.disciplines.length, 2);
  assert.equal(data.build(5, 2026)!.bm!.disciplines[0].place, 2);
  assert.equal(new WrappedData(fixture(), [2026]).build(1, 2026)!.bm, null, 'no championship: no slide');
});
