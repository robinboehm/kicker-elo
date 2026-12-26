import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { ScraperDatabase } from '../src/scraper/database.ts';
import { upgradeCache, CACHE_VERSION } from '../src/scraper/national.ts';
import {
  competitionKey, isChallenger, isLvChampionship, isMiniChallenger, isPlaceholder, isRanked, kickertoolTournaments, FIRST_NEW_PLAYER_ID,
} from '../src/scraper/kickertool-tournaments.ts';

test('which Kickertool tournaments count for a Landesverband', () => {
  for (const n of ['Herbstchallenger Augsburg', 'Minichallenger_MDYP_19', 'DTFB Challenger OD KICKS Minden', 'Mini-Challenger (Doppel) - Krökelbar',
    'Bayerische Meisterschaft 2026', 'NRW Landesmeisterschaft 2026 Doppel', 'Bonzini Saarlandmeisterschaft', 'TFVHH Landesmeisterschaft Einzel']) {
    assert.ok(isRanked(n), n);
  }
  for (const n of ['Montags Monster Mania Master DYP', 'DoDo BYP (kein Challenger)', 'DoDo Byp (kein Mini Challenger!)', 'Oldenburger Stadtmeisterschaft',
    'Vereinsmeisterschaft Doppel 2026', 'Berliner Hochschulmeisterschaft', 'Deutsche Meisterschaft 2026', '4. Stelinger Vereinsmeisterschaft',
    'Offene Stadtmeisterschaft 2025', 'Leipzig Liga November 2026']) {
    assert.ok(!isRanked(n), n);
  }
  assert.ok(isChallenger('Euregio Challenger') && !isMiniChallenger('Euregio Challenger'));
  assert.ok(isMiniChallenger('Minichallenger Oldenburg') && isMiniChallenger('KCB Monthly Open OE-Mini-Challenger'));
  assert.ok(isLvChampionship('MTFV-Landesmeisterschaft HE, DE, JD, JE'));
});

test('placeholder names are no person', () => {
  for (const n of ['Teilnehmer X', 'Gast 3', 'Spieler 12', 'Freilos', 'N.N.', '42']) assert.ok(isPlaceholder(n), n);
  for (const n of ['Karl Rothörl', 'Xaver Huber', 'Gastón Pérez']) assert.ok(!isPlaceholder(n), n);
});

test('stable negative competition ids', () => {
  const a = competitionKey('tio:FoMusvRyK3VoG', 0);
  assert.ok(a < 0);
  assert.equal(a, competitionKey('tio:FoMusvRyK3VoG', 0));
  assert.notEqual(a, competitionKey('tio:FoMusvRyK3VoG', 1));
});

test('import: Landesverband by organizer, players by license and name, disciplines, no duplicates', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kt-import-'));
  const cache = new Database(join(dir, 'cache.sqlite'));
  upgradeCache(cache);
  const put = cache.prepare('INSERT INTO kickertool (id, updated_at, day, name, page, games, names, disciplines, v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const names = { '00-0001': 'Anna\tA', '00-0002': 'Bert\tB', '00-0003': 'Carla\tC', 'h1': 'Dora D', 'h2': 'Teilnehmer X', '05-0009': 'Hans\tH' };
  // Bavarian organizer: Challenger with two disciplines
  put.run('t1', 'u', 20261121, 'Herbstchallenger Augsburg', 'Augsburger Kickerkiste',
    JSON.stringify([[['00-0001'], ['00-0002'], 1, 0], [['00-0003'], ['h1'], 0.5, 0], [['00-0001', '00-0003'], ['00-0002', 'h1'], 0, 1], [['00-0001'], ['h2'], 1, 0]]),
    JSON.stringify(names), JSON.stringify(['Herreneinzel', 'Offenes Doppel']), CACHE_VERSION);
  // same organizer, but a DYP: not counted
  put.run('t2', 'u', 20261122, 'Monster DYP', 'Augsburger Kickerkiste', JSON.stringify([[['00-0001'], ['00-0002'], 1, 0]]), JSON.stringify(names), '[""]', CACHE_VERSION);
  // Hamburg organizer
  put.run('t3', 'u', 20261123, 'HSV Challenger', 'HSV', JSON.stringify([[['05-0009'], ['00-0002'], 1, 0], [['05-0009'], ['05-0009'], 1, 0]]), JSON.stringify(names), '[""]', CACHE_VERSION);
  cache.close();

  const db = new ScraperDatabase(join(dir, 'db.sqlite'), 18, 24);
  db.exec(`CREATE TABLE IF NOT EXISTS player_licenses (player_id integer NOT NULL, license text, checked_at integer NOT NULL, primary key (player_id))`);
  db.addPlayer(7, 'Anna', 'A'); db.setLicense(7, '00-0001');
  db.addPlayer(8, 'Bert', 'B'); // no license on the site: found by name
  const out = kickertoolTournaments(db, join(dir, 'cache.sqlite'), ['00']);
  assert.deepEqual(out.map(o => o.competition.name), ['Herbstchallenger Augsburg (Augsburger Kickerkiste): Herreneinzel', 'Herbstchallenger Augsburg (Augsburger Kickerkiste): Offenes Doppel']);
  const [einzel, doppel] = out.map(o => o.competition);
  const carla = einzel.players.find(p => p.firstName === 'Carla')!.id;
  const dora = einzel.players.find(p => p.firstName === 'Dora')!.id;
  assert.ok(carla >= FIRST_NEW_PLAYER_ID && dora >= FIRST_NEW_PLAYER_ID);
  // the game against "Teilnehmer X" is left out
  assert.deepEqual(einzel.matches.map(m => [m.playerIds, m.score1, m.score2]), [[[7, 8], 1, 0], [[carla, dora], 1, 1]]);
  assert.deepEqual(doppel.matches[0].playerIds, [7, carla, 8, dora]);
  assert.ok(out[0].licenses.some(([id, l]) => id === carla && l === '00-0003'));

  // a tournament the site already has is not imported
  const site = new ScraperDatabase(join(dir, 'site.sqlite'), 18, 24);
  site.exec(`CREATE TABLE IF NOT EXISTS player_licenses (player_id integer NOT NULL, license text, checked_at integer NOT NULL, primary key (player_id))`);
  site.addPlayer(1, 'Anna', 'A'); site.addPlayer(2, 'Bert', 'B'); site.addPlayer(3, 'Carla', 'C'); site.addPlayer(4, 'Dora', 'D');
  const cid = site.addCompetition(5, 3, 'Herbstchallenger: Herreneinzel', { year: 2026, month: 11, day: 21, hour: 10, minute: 0 });
  site.addSingleMatch(cid, 0, 2, 0, 1, 2);
  site.addSingleMatch(cid, 1, 2, 1, 3, 4);
  assert.equal(kickertoolTournaments(site, join(dir, 'cache.sqlite'), ['00']).length, 0);
});

test('import: a name twice on the site gets one own profile, the same in every run', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kt-import2-'));
  const cache = new Database(join(dir, 'cache.sqlite'));
  upgradeCache(cache);
  cache.prepare('INSERT INTO kickertool (id, updated_at, day, name, page, games, names, disciplines, v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('t1', 'u', 20261121, 'Mini Challenger', 'Kiste', JSON.stringify([[['00-0001'], ['h1'], 1, 0]]),
      JSON.stringify({ '00-0001': 'Anna\tA', h1: 'Jan Schneider' }), '[""]', CACHE_VERSION);
  cache.close();
  const db = new ScraperDatabase(join(dir, 'db.sqlite'), 18, 24);
  db.exec(`CREATE TABLE IF NOT EXISTS player_licenses (player_id integer NOT NULL, license text, checked_at integer NOT NULL, primary key (player_id))`);
  db.addPlayer(1, 'Jan', 'Schneider'); db.addPlayer(2, 'Jan', 'Schneider');
  const first = kickertoolTournaments(db, join(dir, 'cache.sqlite'), ['00'])[0].competition;
  for (const p of first.players) db.addPlayer(p.id, p.firstName, p.lastName);
  const second = kickertoolTournaments(db, join(dir, 'cache.sqlite'), ['00'])[0].competition;
  assert.deepEqual(second.matches[0].playerIds, first.matches[0].playerIds);
  assert.ok(first.matches[0].playerIds[1] >= FIRST_NEW_PLAYER_ID);
});
