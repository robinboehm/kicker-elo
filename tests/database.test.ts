process.env.TZ = 'Europe/Berlin';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScraperDatabase } from '../src/scraper/database.ts';
import { CompetitionType } from '../src/types/database.ts';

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
