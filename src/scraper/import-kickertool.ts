#!/usr/bin/env node
/**
 * Writes the Challenger and Mini-Challenger tournaments of the DTFB calendar that
 * belong to a Landesverband into its rating database (see kickertool-tournaments.ts)
 * and recomputes the ELO if anything changed.
 *
 *   tsx src/scraper/import-kickertool.ts db-bayern.sqlite --cache de-cache.sqlite --region bayern
 */
import { Command } from 'commander';
import { ScraperDatabase } from './database.js';
import { CompetitionType } from '../types/database.js';
import { kickertoolTournaments } from './kickertool-tournaments.js';
import { REGION_PREFIXES } from './kickertool-tournaments.js';

const program = new Command()
  .argument('<sqlite>', 'rating database of the Landesverband')
  .requiredOption('--cache <path>', 'Kickertool cache of the Germany-wide rating (de-cache.sqlite)')
  .requiredOption('--region <id>', 'region id (src/regions.ts): its license prefixes decide which tournaments belong to it')
  .option('--tournaments <path>', 'tournaments to add (+) or leave out (-) by hand', 'sources/kickertool-turniere.tsv')
  .option('--organizers <path>', 'Landesverband of organizers (Kickertool result pages) by hand', 'sources/kickertool-veranstalter.tsv')
  .option('--kleague <k>', 'k-factor league', '18')
  .option('--ktournament <k>', 'k-factor tournament', '24')
  .option('-r, --recompute', 'force recomputation of ELO')
  .parse();
const opts = program.opts();

const prefixes = REGION_PREFIXES[opts.region];
if (!prefixes) { console.log(`${opts.region}: no Kickertool tournaments (not in REGION_PREFIXES of kickertool-tournaments.ts)`); process.exit(0); }

const db = new ScraperDatabase(program.args[0], parseFloat(opts.kleague), parseFloat(opts.ktournament));
const raw = db.raw();
const imports = kickertoolTournaments(db, opts.cache, prefixes, { tournaments: opts.tournaments, organizers: opts.organizers }, line => console.log(`  ${line}`));

const key = (ms: { position: number; score1: number; score2: number; playerIds: number[] }[]) =>
  ms.map(m => `${m.position}|${m.score1}|${m.score2}|${m.playerIds.join(',')}`).join(';');
let added = 0, replaced = 0, removed = 0;
db.transaction(() => {
  const wanted = new Set(imports.map(i => i.tfvbId));
  // imported before but no longer wanted (left out by hand, now on the site itself, …)
  for (const c of raw.prepare('SELECT id, tfvbId FROM competitions WHERE tfvbId < 0 AND type = ?').all(CompetitionType.Tournament) as any[]) {
    if (wanted.has(c.tfvbId)) continue;
    db.deleteMatches(c.id);
    for (const t of ['unrated_matches', 'placements', 'tournament_draws', 'kickertool_games']) {
      if (raw.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t)) raw.prepare(`DELETE FROM ${t} WHERE competition_id = ?`).run(c.id);
    }
    raw.prepare('DELETE FROM competitions WHERE id = ?').run(c.id);
    removed++;
  }
  for (const { tfvbId, competition: c, licenses } of imports) {
    for (const p of c.players) db.addPlayer(p.id, p.firstName, p.lastName);
    for (const [id, l] of licenses) db.setLicense(id, l);
    const existing = db.getCompetition(tfvbId, CompetitionType.Tournament);
    if (existing && key(existing.matches) === key(c.matches)) continue;
    if (existing) { db.deleteMatches(existing.id); replaced++; console.log(`  changed: ${c.name} (${existing.matches.length} -> ${c.matches.length} games)`); } else added++;
    const competitionId = existing?.id ?? db.addCompetition(tfvbId, CompetitionType.Tournament, c.name, c.dateTime);
    if (existing) raw.prepare('UPDATE competitions SET name = ? WHERE id = ?').run(c.name, competitionId);
    for (const m of c.matches) {
      const [a, b, x, y] = m.playerIds;
      if (m.playerIds.length === 2) db.addSingleMatch(competitionId, m.position, m.score1, m.score2, a, b);
      else db.addDoubleMatch(competitionId, m.position, m.score1, m.score2, a, b, x, y);
    }
  }
});
console.log(`Kickertool tournaments: ${added} disciplines added, ${replaced} changed, ${removed} removed`);
if (added || replaced || removed || opts.recompute) db.recompute();
else console.log('Not recomputing, since nothing changed');
db.close();
