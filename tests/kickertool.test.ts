import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { ScraperDatabase } from '../src/scraper/database.ts';
import { CompetitionType } from '../src/types/database.ts';
import { matchGames, normName, parseTournament, type StoredGame } from '../src/scraper/kickertool.ts';

const player = (_id: string, firstName: string, lastName: string) => ({ _id, type: 'player', firstName, lastName });

/** A Kickertool export with two singles games (one draw) and a bye. */
const exportJson = {
  tournaments: [{ _id: 'tio:1', name: 'Sonntagseinzel', startTime: '2026-12-05T23:00:00.000Z' }],
  stages: [{ _id: 's1', order: 0 }],
  entries: [player('a', 'Jörg', 'Harms'), player('b', 'Milan', 'Eßer'), player('c', 'Ada', 'Lovelace')],
  matches: [
    { state: 'played', stageId: 's1', roundOrder: 1, order: 0, startTime: '2026-12-06T11:00:00Z', entries: ['b', 'a'], draw: false },
    { state: 'played', stageId: 's1', roundOrder: 0, order: 0, startTime: '2026-12-06T10:00:00Z', entries: ['a', 'b'], draw: true },
    { state: 'bye', stageId: 's1', roundOrder: 0, order: 1, entries: ['c'] },
  ],
};

test('Kickertool: names, Berlin day and playing order', () => {
  assert.equal(normName('Jörg Harms'), 'jorgharms');
  assert.equal(normName('Milan Eßer'), 'milaneßer');
  const t = parseTournament(exportJson)!;
  assert.equal(t.dayKey, 20261206, 'first game 10:00 UTC on 6.12.');
  assert.deepEqual(t.games, [
    { teams: [['jorgharms'], ['milaneßer']], draw: true },
    { teams: [['milaneßer'], ['jorgharms']], draw: false },
  ]);
});

test('Kickertool: games are paired by team names, rematches in order, ±1 day', () => {
  const t = parseTournament(exportJson)!;
  const g = (matchId: number, dayKey: number, position: number, a: string, b: string): StoredGame =>
    ({ matchId, competitionId: dayKey, dayKey, position, teams: [[a], [b]] });
  const stored = [
    g(1, 20261206, 0, 'milaneßer', 'jorgharms'), // first game, tfvb shows Eßer as winner
    g(2, 20261206, 1, 'jorgharms', 'milaneßer'),
    g(3, 20261209, 0, 'jorgharms', 'milaneßer'), // three days later: never
  ];
  assert.deepEqual(matchGames(t, stored).map((m) => m?.matchId ?? null), [1, 2]);
  assert.deepEqual(matchGames(t, [stored[2]]).map((m) => m?.matchId ?? null), [null, null]);
});

test('Kickertool: draws are stored, survive a re-scrape and conflicting claims are no draw', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'kt-')), 'db.sqlite');
  const db = new ScraperDatabase(path, 18, 24);
  db.addPlayer(1, 'Jörg', 'Harms');
  db.addPlayer(2, 'Milan', 'Eßer');
  const cid = db.addCompetition(1852, CompetitionType.Tournament, 'Mini-Challenger - OE', { year: 2026, month: 12, day: 6, hour: 12, minute: 0 });
  db.addSingleMatch(cid, 0, 1, 0, 2, 1);
  db.addSingleMatch(cid, 1, 1, 0, 1, 2);

  const games = db.tournamentGames(20261205, 20261207);
  assert.deepEqual(games.map((x) => [x.n1, x.n2]), [['Milan Eßer', 'Jörg Harms'], ['Jörg Harms', 'Milan Eßer']]);

  db.setKickertoolGames('tio:1', [{ matchId: games[0].matchId, draw: true }, { matchId: games[1].matchId, draw: false }]);
  assert.equal(db.reconcileTournamentDraws(), 1);
  assert.equal(db.reconcileTournamentDraws(), 0, 'nothing left to change');
  const scores = () => (new Database(path, { readonly: true }).prepare('SELECT position, score1, score2 FROM matches ORDER BY position').all());
  assert.deepEqual(scores(), [{ position: 0, score1: 1, score2: 1 }, { position: 1, score1: 1, score2: 0 }]);
  assert.deepEqual([...db.tournamentDraws(cid)], [[0, '2,1,0,0']]);

  // a second tournament (restart) says game 0 was won: no longer a draw
  db.setKickertoolGames('tio:2', [{ matchId: games[0].matchId, draw: false }]);
  assert.equal(db.reconcileTournamentDraws(), 1);
  assert.deepEqual(scores()[0], { position: 0, score1: 1, score2: 0 });
  db.close();
});

test('Duplicate profiles are merged into the kept id', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'merge-')), 'db.sqlite');
  const db = new ScraperDatabase(path, 18, 24);
  db.addPlayer(1, 'Dennis', 'Höning');
  db.addPlayer(2, 'Dennis', 'Höning');
  db.addPlayer(3, 'Ada', 'Lovelace');
  const cid = db.addCompetition(1, CompetitionType.Tournament, 'T', { year: 2019, month: 1, day: 1, hour: 12, minute: 0 });
  db.addSingleMatch(cid, 0, 1, 0, 1, 3);
  db.recompute();
  assert.ok(db.mergePlayers(new Map([[1, 2]])) > 0);
  assert.equal(db.mergePlayers(new Map([[1, 2]])), 0, 'already merged');
  db.recompute();
  const r = new Database(path, { readonly: true });
  assert.deepEqual(r.prepare('SELECT p1, p2 FROM matches').all(), [{ p1: 2, p2: 3 }]);
  assert.deepEqual(r.prepare('SELECT id FROM players ORDER BY id').all(), [{ id: 2 }, { id: 3 }]);
  db.close();
});
