#!/usr/bin/env node
/**
 * Recomputes ELO from the matches in a database (read-only) and compares the
 * result with the ELO tables stored in that database.
 *
 * Use it against a database written by the original C++ scraper to prove
 * that the TypeScript port produces identical numbers:
 *
 *   npm run verify:elo -- ./db-tfvb.sqlite
 */
import Database from 'better-sqlite3';
import { loadEloInput } from './database.js';
import { recomputeElo } from './elo-engine.js';

const path = process.argv[2] ?? './db-tfvb.sqlite';
const db = new Database(path, { readonly: true, fileMustExist: true });
const { matches, playerIds } = loadEloInput(db);
const result = recomputeElo(matches, playerIds, { kLeague: 18, kTournament: 24 });

let failures = 0;
const report = (label: string, total: number, diffs: string[]) => {
  console.log(`${diffs.length === 0 ? 'OK  ' : 'FAIL'} ${label}: ${total - diffs.length}/${total} identical`);
  diffs.slice(0, 5).forEach(d => console.log(`       ${d}`));
  failures += diffs.length;
};

// elo_current
{
  const stored = new Map(
    (db.prepare('SELECT player_id, single, double, combined FROM elo_current').all() as any[])
      .map(r => [r.player_id, r])
  );
  const diffs: string[] = [];
  for (const c of result.current) {
    const s = stored.get(c.playerId);
    if (!s || Math.round(s.single) !== c.single || Math.round(s.double) !== c.double || Math.round(s.combined) !== c.combined) {
      diffs.push(`player ${c.playerId}: stored ${s ? `${s.single}/${s.double}/${s.combined}` : '-'} computed ${c.single}/${c.double}/${c.combined}`);
    }
  }
  report('elo_current', result.current.length, diffs);
}

// played_matches + history tables
{
  const pm = db.prepare('SELECT id, player_id, match_id FROM played_matches').all() as any[];
  const pmById = new Map(pm.map(r => [r.id, r]));
  const diffs = result.playedMatches
    .filter(p => { const s = pmById.get(p.id); return !s || s.player_id !== p.playerId || s.match_id !== p.matchId; })
    .map(p => `played_match ${p.id}`);
  report('played_matches', result.playedMatches.length, diffs);
}
for (const table of ['elo_separate', 'elo_combined'] as const) {
  const stored = new Map(
    (db.prepare(`SELECT played_match_id, rating, change FROM ${table}`).all() as any[]).map(r => [r.played_match_id, r])
  );
  const rows = table === 'elo_separate' ? result.eloSeparate : result.eloCombined;
  const diffs = rows
    .filter(r => { const s = stored.get(r.playedMatchId); return !s || s.rating !== r.rating || s.change !== r.change; })
    .map(r => { const s = stored.get(r.playedMatchId); return `pm ${r.playedMatchId}: stored ${s?.rating}/${s?.change} computed ${r.rating}/${r.change}`; });
  report(table, rows.length, diffs);
}

// player_vs_player_stats
{
  const key = (a: number, b: number) => `${a}:${b}`;
  const stored = new Map(
    (db.prepare('SELECT * FROM player_vs_player_stats').all() as any[]).map(r => [key(r.player_id, r.other_id), r])
  );
  const diffs: string[] = [];
  for (const r of result.pvp) {
    const s = stored.get(key(r.playerId, r.otherId));
    const same = s &&
      s.single_wins === r.singleWins && s.single_draws === r.singleDraws && s.single_losses === r.singleLosses &&
      s.double_wins === r.doubleWins && s.double_draws === r.doubleDraws && s.double_losses === r.doubleLosses &&
      s.partner_wins === r.partnerWins && s.partner_draws === r.partnerDraws && s.partner_losses === r.partnerLosses &&
      s.combined_delta === r.combinedDelta && s.double_delta === r.doubleDelta && s.single_delta === r.singleDelta &&
      s.partner_combined_delta === r.partnerCombinedDelta && s.partner_double_delta === r.partnerDoubleDelta;
    if (!same) diffs.push(`${key(r.playerId, r.otherId)}: stored ${JSON.stringify(s)} computed ${JSON.stringify(r)}`);
  }
  report('player_vs_player_stats', result.pvp.length, diffs);
}

db.close();
process.exit(failures === 0 ? 0 : 1);
