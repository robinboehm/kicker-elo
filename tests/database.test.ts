process.env.TZ = 'Europe/Berlin';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScraperDatabase } from '../src/scraper/database.ts';
import { CompetitionType } from '../src/types/database.ts';
import { KickerEloDatabase } from '../src/database/sqlite.ts';
import { buildPlayerHistory } from '../src/database/player-history.ts';

const dt = { year: 2025, month: 3, day: 1, hour: 18, minute: 0 };

test('matches of a competition can be replaced after a recompute (foreign keys)', () => {
  const db = new ScraperDatabase(join(mkdtempSync(join(tmpdir(), 'elo-')), 'db.sqlite'), 18, 24);
  db.addPlayer(1, 'A', 'A');
  db.addPlayer(2, 'B', 'B');
  const c = db.addCompetition(42, CompetitionType.League, 'X vs. Y', dt);
  db.addSingleMatch(c, 0, 2, 0, 1, 2);
  db.recompute(); // creates played_matches referencing the match

  db.transaction(() => {
    db.deleteMatches(c);
    db.addSingleMatch(c, 0, 0, 2, 1, 2);
    db.addSingleMatch(c, 1, 2, 1, 1, 2);
  });
  db.recompute();

  const stored = db.getCompetition(42, CompetitionType.League);
  assert.equal(stored?.matches.length, 2);
  assert.equal(db.addCompetition(42, CompetitionType.League, 'other', dt), c, 'existing competition is reused');
  db.close();
});

test('player names follow the newest scrape (name changes on tfvb.de)', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'elo-')), 'db.sqlite');
  const db = new ScraperDatabase(path, 18, 24);
  db.addPlayer(7817, 'Pascal', 'Frank');
  db.addPlayer(7817, 'Mila', 'Frank');
  db.close();
  const site = new KickerEloDatabase(path);
  assert.equal(site.getPlayer(7817)?.firstName, 'Mila');
  site.close();
});

test('unrated games are shown with the competition, between the rated ones', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'elo-')), 'db.sqlite');
  const db = new ScraperDatabase(path, 18, 24);
  db.addPlayer(1, 'Ada', 'A');
  db.addPlayer(2, 'Bea', 'B');
  const c = db.addCompetition(7, CompetitionType.Tournament, 'Cup: Einzel', dt);
  db.addSingleMatch(c, 0, 1, 0, 1, 2);
  db.addSingleMatch(c, 1, 1, 0, 2, 1);
  assert.equal(db.setUnratedMatches(c, [{ position: 0.5, score1: 1, score2: 0, playerIds: [0, 1], names: ['Nils N', 'Ada A'] }]), true);
  assert.equal(db.setUnratedMatches(c, [{ position: 0.5, score1: 1, score2: 0, playerIds: [0, 1], names: ['Nils N', 'Ada A'] }]), false, 'unchanged');
  db.recompute();
  db.close();

  const site = new KickerEloDatabase(path);
  assert.equal(site.getPlayerTournaments(1, 0, 10)[0].match_count, 3);
  const rows = site.getPlayerMatchesByTournament(1, c);
  assert.deepEqual(rows.map((r: any) => !!r.unrated), [false, true, false]);
  assert.equal(`${rows[1].p1_firstName} ${rows[1].p1_lastName}`, 'Nils N');
  const history = buildPlayerHistory(site, 1);
  const unrated = history.groups[0][3][1];
  assert.equal(unrated[7], 1);
  assert.ok(unrated[4][0] < 0 && history.names[unrated[4][0]] === 'Nils N');
  site.close();
});

test('fixed names (privacy requests) overwrite stored names', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'elo-')), 'db.sqlite');
  const db = new ScraperDatabase(path, 18, 24);
  db.addPlayer(8054, 'Real', 'Name');
  assert.equal(db.applyNames([{ id: 8054, firstName: 'Te', lastName: 'Lo' }]), 1);
  assert.equal(db.applyNames([{ id: 8054, firstName: 'Te', lastName: 'Lo' }]), 0, 'unchanged');
  db.close();
  const site = new KickerEloDatabase(path);
  assert.equal(`${site.getPlayer(8054)?.firstName} ${site.getPlayer(8054)?.lastName}`, 'Te Lo');
  site.close();
});
