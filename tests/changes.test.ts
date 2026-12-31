process.env.TZ = 'Europe/Berlin';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { ScraperDatabase } from '../src/scraper/database.ts';
import { CompetitionType } from '../src/types/database.ts';
import { computeChanges } from '../src/scraper/changes.ts';

const at = (year: number, month: number, day: number) => ({ year, month, day, hour: 18, minute: 0 });

function build(withNew: boolean) {
  const path = join(mkdtempSync(join(tmpdir(), 'elo-')), 'db.sqlite');
  const db = new ScraperDatabase(path, 18, 24);
  db.addPlayer(1, 'Ada', 'A');
  db.addPlayer(2, 'Bea', 'B');
  const c = db.addCompetition(1, CompetitionType.Tournament, 'Cup', at(2026, 12, 1));
  db.addSingleMatch(c, 0, 1, 0, 1, 2);
  if (withNew) {
    // a season read again later: old, not listed as new
    const old = db.addCompetition(2, CompetitionType.League, 'Alt vs. Neu', at(2015, 6, 25));
    db.addSingleMatch(old, 0, 1, 0, 2, 1);
    // yesterday's tournament: listed
    const fresh = db.addCompetition(3, CompetitionType.Tournament, 'Mittwochs BYP', at(2026, 12, 30));
    db.addSingleMatch(fresh, 0, 0, 1, 1, 2);
  }
  db.recompute();
  db.close();
  return new Database(path, { readonly: true });
}

test('only games of the last 30 days are listed as new; older ones only change the ELO', () => {
  const changes = computeChanges(build(false), build(true), new Date('2026-12-31T08:00:00Z'));
  const ada = changes.find((p) => p.id === 1)!;
  assert.deepEqual(ada.newMatches.map((m) => m.competition), ['Mittwochs BYP']);
  assert.notDeepEqual(ada.before, ada.after);
  assert.equal(ada.events.length, 1);
  assert.equal(ada.events[0].competition, 'Mittwochs BYP');
  assert.equal(ada.events[0].games, 1);
});
