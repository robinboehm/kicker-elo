#!/usr/bin/env node
/**
 * Compares the database before and after a scrape and writes, per player
 * whose ELO changed, the old and new ratings and the matches that are new.
 * The result is published as https://elo.tfcb.de/changes.json and picked up
 * by the Telegram notification workflow (n8n).
 *
 *   npm run changes -- db-tfvb.previous.sqlite db-tfvb.sqlite public/changes.json
 *
 * Matches are identified by competition (type + tfvb id) and position, since
 * the internal ids change when a competition is re-scraped.
 */
import Database from 'better-sqlite3';
import { writeFileSync } from 'node:fs';

export interface PlayerChange {
  id: number;
  name: string;
  url: string;
  before: Ratings | null;
  after: Ratings;
  newMatches: NewMatch[];
  /** the new games per tournament, with the final place where known */
  events: PlayerEvent[];
}
export interface PlayerEvent {
  date: string;
  competition: string;
  games: number; wins: number; losses: number; draws: number;
  change: number;
  place: number | null;
  /** bracket of the place (Kickertool "Profi" / "Amateur"), null if the whole tournament */
  bracket: string | null;
}
interface Ratings { combined: number; single: number; double: number }
export interface NewMatch {
  date: string;          // YYYY-MM-DD
  competition: string;
  type: 'Einzel' | 'Doppel';
  score: string;         // own:opponent
  result: 'Sieg' | 'Niederlage' | 'Unentschieden';
  partner: string | null;
  opponents: string[];
  rating: number;        // combined rating before the match
  change: number;
}

const SITE = 'https://elo.tfcb.de';

function ratings(db: Database.Database): Map<number, Ratings> {
  const rows = db.prepare('SELECT player_id, combined, single, double FROM elo_current').all() as any[];
  return new Map(rows.map(r => [r.player_id, {
    combined: Math.round(r.combined), single: Math.round(r.single), double: Math.round(r.double),
  }]));
}

const MATCHES = `
  SELECT pm.player_id AS pid, c.id AS cid, c.type AS ctype, c.tfvbId AS tfvb, m.position AS pos,
         c.name AS cname, c.year, c.month, c.day,
         m.type AS mtype, m.score1, m.score2, m.p1, m.p2, m.p11, m.p22,
         ec.rating, ec.change
  FROM played_matches pm
  JOIN matches m ON m.id = pm.match_id
  JOIN competitions c ON c.id = m.competition_id
  JOIN elo_combined ec ON ec.played_match_id = pm.id`;

const key = (r: any) => `${r.pid}:${r.ctype}:${r.tfvb}:${r.pos}:${r.score1}:${r.score2}`;
/**
 * The one rating (db-gesamt) is rebuilt every run and numbers its competitions anew: a match is
 * identified there by day, players and score (counted, the same pairing can play twice in a day);
 * not by the competition name, which can change between runs (tournament found in Kickertool or not).
 */
const gesamtKey = (r: any) =>
  `${r.pid}:${r.year}-${r.month}-${r.day}:${[r.p1, r.p11].sort().join(',')}-${[r.p2, r.p22].sort().join(',')}:${r.score1}:${r.score2}`;
const isGesamt = (db: Database.Database) =>
  !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'regional_players'").get();

/** older games added late (re-read seasons, late results) change the ELO but are not listed as new */
export const RECENT_DAYS = 30;

export function computeChanges(oldDb: Database.Database, newDb: Database.Database, now = new Date()): PlayerChange[] {
  const since = new Date(now.getTime() - RECENT_DAYS * 86_400_000).toISOString().slice(0, 10);
  const gesamt = isGesamt(newDb);
  const keyOf = gesamt ? gesamtKey : key;
  const base = gesamt ? `${SITE}/de` : `${SITE}/berlin`;
  /** key -> how often in the old database */
  const oldKeys = new Map<string, number>();
  for (const r of oldDb.prepare(MATCHES).iterate() as Iterable<any>) {
    const k = keyOf(r);
    oldKeys.set(k, (oldKeys.get(k) ?? 0) + 1);
  }

  const names = new Map(
    (newDb.prepare("SELECT id, trim(firstName || ' ' || lastName) AS name FROM players").all() as any[])
      .map(r => [r.id, r.name])
  );
  const nm = (id: number | null) => (id == null ? null : names.get(id) ?? `#${id}`);

  const added = new Map<number, NewMatch[]>();
  const events = new Map<number, Map<string, PlayerEvent>>();
  const hasPlacements = !!newDb.prepare("SELECT 1 FROM sqlite_master WHERE name = 'placements'").get();
  const hasBracket = hasPlacements && (newDb.prepare('PRAGMA table_info(placements)').all() as any[]).some((c) => c.name === 'bracket');
  const placeOf = hasPlacements
    ? newDb.prepare(`SELECT place${hasBracket ? ', bracket' : ', NULL AS bracket'} FROM placements WHERE competition_id = ? AND player_id = ?`)
    : null;
  for (const r of newDb.prepare(MATCHES).iterate() as Iterable<any>) {
    const k = keyOf(r);
    const left = oldKeys.get(k) ?? 0;
    if (left > 0) { oldKeys.set(k, left - 1); continue; }
    const team1 = r.p1 === r.pid || r.p11 === r.pid;
    const own = team1 ? r.score1 : r.score2;
    const opp = team1 ? r.score2 : r.score1;
    const double = r.mtype === 2;
    const partner = !double ? null : team1 ? (r.p1 === r.pid ? r.p11 : r.p1) : (r.p2 === r.pid ? r.p22 : r.p2);
    const opponents = (team1 ? [r.p2, r.p22] : [r.p1, r.p11]).slice(0, double ? 2 : 1);
    const date = `${r.year}-${String(r.month).padStart(2, '0')}-${String(r.day).padStart(2, '0')}`;
    if (date < since) continue;
    const list = added.get(r.pid) ?? [];
    list.push({
      date,
      competition: r.cname,
      type: double ? 'Doppel' : 'Einzel',
      score: `${own}:${opp}`,
      result: own > opp ? 'Sieg' : own < opp ? 'Niederlage' : 'Unentschieden',
      partner: nm(partner),
      opponents: opponents.map(nm) as string[],
      rating: Math.round(r.rating),
      change: Math.round(r.change),
    });
    added.set(r.pid, list);
    const evs = events.get(r.pid) ?? events.set(r.pid, new Map()).get(r.pid)!;
    let ev = evs.get(`${date}|${r.cid}`);
    if (!ev) {
      const pl = placeOf?.get(r.cid, r.pid) as { place: number; bracket: string | null } | undefined;
      ev = { date, competition: r.cname, games: 0, wins: 0, losses: 0, draws: 0, change: 0, place: pl?.place ?? null, bracket: pl?.bracket ?? null };
      evs.set(`${date}|${r.cid}`, ev);
    }
    ev.games++;
    if (own > opp) ev.wins++; else if (own < opp) ev.losses++; else ev.draws++;
    ev.change += Math.round(r.change);
  }

  const before = ratings(oldDb);
  const changes: PlayerChange[] = [];
  for (const [id, after] of ratings(newDb)) {
    const b = before.get(id) ?? null;
    const newMatches = added.get(id) ?? [];
    const changed = !b || b.combined !== after.combined || b.single !== after.single || b.double !== after.double;
    if (!changed && newMatches.length === 0) continue;
    changes.push({ id, name: names.get(id) ?? `#${id}`, url: `${base}/players/${id}/`, before: b, after, newMatches,
      events: [...(events.get(id)?.values() ?? [])] });
  }
  return changes.sort((a, b) => a.id - b.id);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [oldPath, newPath, out = 'public/changes.json'] = process.argv.slice(2);
  if (!oldPath || !newPath) {
    console.error('usage: changes <old.sqlite> <new.sqlite> [out.json]');
    process.exit(1);
  }
  const oldDb = new Database(oldPath, { readonly: true, fileMustExist: true });
  const newDb = new Database(newPath, { readonly: true, fileMustExist: true });
  const players = computeChanges(oldDb, newDb);
  writeFileSync(out, JSON.stringify({ generatedAt: new Date().toISOString(), run: process.env.GITHUB_RUN_ID ?? null, players }));
  console.log(`${players.length} players with changes, ${players.reduce((n, p) => n + p.newMatches.length, 0)} new matches -> ${out}`);
}
