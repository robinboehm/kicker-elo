import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recomputeElo, type SortableMatch } from '../src/scraper/elo-engine.ts';
import { adjustSingle, eloProb, kFactor, qRound } from '../src/scraper/elo-rating.ts';

const K = { kLeague: 18, kTournament: 24 };
let nextId = 1;
const match = (m: Partial<SortableMatch>): SortableMatch => ({
  id: nextId++, competitionId: 1, position: 0, dateKey: 20240101, type: 1,
  score1: 2, score2: 0, p1: 1, p2: 2, p11: 0, p22: 0, isTournament: false, competitionName: '', ...m
});

test('equal players: winner gains exactly what the loser loses', () => {
  const r = recomputeElo([match({})], [1, 2], K);
  assert.deepEqual(r.current.map(c => c.single), [1009, 991]);
  assert.deepEqual(r.current.map(c => c.combined), [1009, 991]);
});

test('all players are rated against ratings from before the match (snapshot)', () => {
  // player 1 beats player 2: both deltas must be computed from 1000 vs 1000,
  // i.e. symmetric. The old TS port rated player 2 against the updated 1009.
  const r = recomputeElo([match({})], [1, 2], K);
  const [a, b] = r.eloSeparate;
  assert.equal(a.change, -b.change);

  // double: all four changes have the same magnitude
  const d = recomputeElo([match({ type: 2, p1: 1, p11: 2, p2: 3, p22: 4 })], [1, 2, 3, 4], K);
  assert.deepEqual(d.eloSeparate.map(e => e.change), [9, 9, -9, -9]);
});

test('k-factor: 1-set games and mini-challengers count half', () => {
  assert.equal(kFactor({ score1: 2, score2: 1, isTournament: false, competitionName: '' }, K), 18);
  assert.equal(kFactor({ score1: 6, score2: 4, isTournament: false, competitionName: '' }, K), 9);
  assert.equal(kFactor({ score1: 1, score2: 0, isTournament: true, competitionName: 'Challenger' }, K), 24);
  assert.equal(kFactor({ score1: 1, score2: 0, isTournament: true, competitionName: 'Mini-Challenger - OE' }, K), 12);
});

test('matches are ordered by day, then competition id, then position (time of day ignored)', () => {
  const late = match({ competitionId: 1, dateKey: 20240102, p1: 1, p2: 2 });
  const early = match({ competitionId: 2, dateKey: 20240101, p1: 2, p2: 1, position: 1 });
  const early0 = match({ competitionId: 2, dateKey: 20240101, p1: 3, p2: 4, position: 0 });
  const r = recomputeElo([late, early, early0], [1, 2, 3, 4], K);
  assert.deepEqual(r.playedMatches.map(p => p.matchId), [early0.id, early0.id, early.id, early.id, late.id, late.id]);
});

test('float32 arithmetic and Qt rounding', () => {
  assert.equal(eloProb(1000, 1000), 0.5);
  assert.equal(adjustSingle(1000, 18, 1, 1000), 1009);
  assert.equal(qRound(2.5), 3);
  assert.equal(qRound(-2.5), -2);
});
