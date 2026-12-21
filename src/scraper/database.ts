import Database from 'better-sqlite3';
import { CompetitionType, MatchType } from '../types/database.js';
import { recomputeElo, type SortableMatch } from './elo-engine.js';
import type { KFactors } from './elo-rating.js';

/** Local wall-clock time as printed on tfvb.de (Europe/Berlin). */
export interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/** Same schema as the original C++ scraper (legacy/scraper/database.cpp). */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS competitions (
    id integer NOT NULL, tfvbId integer NOT NULL, type integer, name text,
    year integer, month integer, day integer, unixTimestamp,
    primary key (id))`,
  `CREATE TABLE IF NOT EXISTS played_matches (
    id integer NOT NULL, player_id integer NOT NULL, match_id integer,
    primary key (id),
    constraint fk_played_matches_player foreign key (player_id) references players (id) deferrable initially deferred,
    constraint fk_played_matches_match foreign key (match_id) references matches (id) deferrable initially deferred)`,
  `CREATE TABLE IF NOT EXISTS matches (
    id integer NOT NULL, competition_id integer NOT NULL, position integer, type integer,
    score1 integer, score2 integer, p1 integer NOT NULL, p2 integer NOT NULL,
    p11 integer NOT NULL, p22 integer NOT NULL,
    primary key (id),
    constraint fk_matches_competition foreign key (competition_id) references competitions (id) deferrable initially deferred)`,
  `CREATE TABLE IF NOT EXISTS players (
    id integer NOT NULL, firstName text NOT NULL, lastName text NOT NULL, primary key (id))`,
  `CREATE TABLE IF NOT EXISTS elo_separate (
    played_match_id integer NOT NULL, rating smallint NOT NULL, change smallint NOT NULL, primary key (played_match_id))`,
  `CREATE TABLE IF NOT EXISTS elo_combined (
    played_match_id integer NOT NULL, rating smallint NOT NULL, change smallint NOT NULL, primary key (played_match_id))`,
  `CREATE TABLE IF NOT EXISTS elo_current (
    player_id integer NOT NULL, single smallint NOT NULL, double smallint NOT NULL, combined smallint NOT NULL,
    primary key (player_id))`,
  `CREATE TABLE IF NOT EXISTS player_vs_player_stats (
    player_id integer NOT NULL, other_id integer NOT NULL,
    single_wins smallint NOT NULL, single_draws smallint NOT NULL, single_losses smallint NOT NULL,
    double_wins smallint NOT NULL, double_draws smallint NOT NULL, double_losses smallint NOT NULL,
    partner_wins smallint NOT NULL, partner_draws smallint NOT NULL, partner_losses smallint NOT NULL,
    combined_delta smallint NOT NULL, double_delta smallint NOT NULL, single_delta smallint NOT NULL,
    partner_combined_delta smallint NOT NULL, partner_double_delta smallint NOT NULL)`,
  // Not in the C++ schema: tournament games with a player without tfvb.de
  // profile. Display only, never part of the ELO computation.
  `CREATE TABLE IF NOT EXISTS unrated_matches (
    competition_id integer NOT NULL, position real NOT NULL, type integer,
    score1 integer, score2 integer, p1 integer NOT NULL, p2 integer NOT NULL,
    p11 integer NOT NULL, p22 integer NOT NULL,
    n1 text NOT NULL, n2 text NOT NULL, n11 text, n22 text)`,
  'CREATE INDEX IF NOT EXISTS unrated_competition_index ON unrated_matches(competition_id)',
  // Not in the C++ schema: final standings of tournament disciplines (display only).
  `CREATE TABLE IF NOT EXISTS placements (
    competition_id integer NOT NULL, place integer NOT NULL, player_id integer NOT NULL,
    primary key (competition_id, player_id))`,
  'CREATE INDEX IF NOT EXISTS placements_player_index ON placements(player_id)',
  'CREATE INDEX IF NOT EXISTS played_matches_player_index ON played_matches(player_id)',
  'CREATE INDEX IF NOT EXISTS played_matches_match_index ON played_matches(match_id)',
  'CREATE INDEX IF NOT EXISTS elo_combined_match_index ON elo_combined(played_match_id)',
  'CREATE INDEX IF NOT EXISTS elo_separate_match_index ON elo_separate(played_match_id)',
  'CREATE INDEX IF NOT EXISTS pvp_index ON player_vs_player_stats(player_id)',
  'CREATE INDEX IF NOT EXISTS competitions_tfvb_index ON competitions(tfvbId, type)',
  'CREATE INDEX IF NOT EXISTS matches_competition_index ON matches(competition_id)'
];

/** Reads everything the ELO computation needs from a database. */
export function loadEloInput(db: Database.Database): { matches: SortableMatch[]; playerIds: number[] } {
  const rows = db.prepare(`
    SELECT m.id, m.competition_id, m.position, m.type, m.score1, m.score2, m.p1, m.p2, m.p11, m.p22,
           c.type AS ctype, c.name AS cname, c.year, c.month, c.day
    FROM matches m JOIN competitions c ON c.id = m.competition_id
  `).all() as any[];

  const matches: SortableMatch[] = rows.map(r => ({
    id: r.id,
    competitionId: r.competition_id,
    position: r.position ?? 0,
    dateKey: r.year * 10000 + r.month * 100 + r.day,
    type: r.type,
    score1: r.score1,
    score2: r.score2,
    p1: r.p1,
    p2: r.p2,
    p11: r.p11,
    p22: r.p22,
    isTournament: r.ctype === CompetitionType.Tournament,
    competitionName: r.cname ?? ''
  }));
  const playerIds = (db.prepare('SELECT id FROM players ORDER BY id').all() as { id: number }[]).map(p => p.id);
  return { matches, playerIds };
}

export class ScraperDatabase {
  private db: Database.Database;
  private k: KFactors;

  constructor(sqlitePath: string, kLeague: number, kTournament: number) {
    this.k = { kLeague, kTournament };
    this.db = new Database(sqlitePath);
    this.db.pragma('journal_mode = DELETE');
    console.log(`Reading sqlite DB from ${sqlitePath}`);
    SCHEMA.forEach(sql => this.db.exec(sql));
  }

  private findCompetition(tfvbId: number, type: CompetitionType): number | undefined {
    const row = this.db.prepare('SELECT id FROM competitions WHERE tfvbId = ? AND type = ?').get(tfvbId, type) as
      | { id: number }
      | undefined;
    return row?.id;
  }

  /** Returns the existing competition with this tfvbId/type or creates it (like C++ addCompetition). */
  addCompetition(tfvbId: number, type: CompetitionType, name: string, dt: LocalDateTime): number {
    const existing = this.findCompetition(tfvbId, type);
    if (existing !== undefined) return existing;

    const { maxId } = this.db.prepare('SELECT MAX(id) AS maxId FROM competitions').get() as { maxId: number | null };
    const id = (maxId ?? 0) + 1;
    const unix = Math.floor(new Date(dt.year, dt.month - 1, dt.day, dt.hour, dt.minute).getTime() / 1000);
    this.db
      .prepare('INSERT INTO competitions (id, tfvbId, type, name, year, month, day, unixTimestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, tfvbId, type, name, dt.year, dt.month, dt.day, unix);
    return id;
  }

  /** Stored competition with its date and matches, for refresh comparisons. */
  getCompetition(tfvbId: number, type: CompetitionType):
    | { id: number; name: string; dateKey: number; matches: { position: number; score1: number; score2: number; playerIds: number[] }[] }
    | undefined {
    const c = this.db.prepare('SELECT id, name, year, month, day FROM competitions WHERE tfvbId = ? AND type = ?').get(tfvbId, type) as any;
    if (!c) return undefined;
    const rows = this.db
      .prepare('SELECT position, type, score1, score2, p1, p2, p11, p22 FROM matches WHERE competition_id = ? ORDER BY position, id')
      .all(c.id) as any[];
    return {
      id: c.id,
      name: c.name,
      dateKey: c.year * 10000 + c.month * 100 + c.day,
      matches: rows.map(r => ({
        position: r.position,
        score1: r.score1,
        score2: r.score2,
        playerIds: r.type === MatchType.Single ? [r.p1, r.p2] : [r.p1, r.p11, r.p2, r.p22]
      }))
    };
  }

  /** Removes all matches of a competition (they are re-added from a fresh scrape). */
  deleteMatches(competitionId: number) {
    // played_matches references matches; it is rebuilt by recompute() anyway
    this.db
      .prepare('DELETE FROM played_matches WHERE match_id IN (SELECT id FROM matches WHERE competition_id = ?)')
      .run(competitionId);
    this.db.prepare('DELETE FROM matches WHERE competition_id = ?').run(competitionId);
  }

  competitionGameCount(tfvbId: number, type: CompetitionType): number {
    const id = this.findCompetition(tfvbId, type);
    if (id === undefined) return 0;
    return (this.db.prepare('SELECT COUNT(*) AS n FROM matches WHERE competition_id = ?').get(id) as { n: number }).n;
  }

  addPlayer(id: number, firstName: string, lastName: string) {
    // tfvb.de always shows the current name (e.g. after a name change), so keep the newest.
    this.db
      .prepare(
        `INSERT INTO players (id, firstName, lastName) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET firstName = excluded.firstName, lastName = excluded.lastName
         WHERE firstName IS NOT excluded.firstName OR lastName IS NOT excluded.lastName`
      )
      .run(id, firstName, lastName);
  }

  private nextMatchId(): number {
    const { maxId } = this.db.prepare('SELECT MAX(id) AS maxId FROM matches').get() as { maxId: number | null };
    return (maxId ?? 0) + 1;
  }

  addSingleMatch(competitionId: number, position: number, score1: number, score2: number, p1: number, p2: number) {
    this.db
      .prepare('INSERT INTO matches (id, competition_id, position, type, score1, score2, p1, p2, p11, p22) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)')
      .run(this.nextMatchId(), competitionId, position, MatchType.Single, score1, score2, p1, p2);
  }

  /** C++ column layout: p1/p11 = team 1, p2/p22 = team 2 */
  addDoubleMatch(competitionId: number, position: number, score1: number, score2: number, p1a: number, p1b: number, p2a: number, p2b: number) {
    this.db
      .prepare('INSERT INTO matches (id, competition_id, position, type, score1, score2, p1, p2, p11, p22) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(this.nextMatchId(), competitionId, position, MatchType.Double, score1, score2, p1a, p2a, p1b, p2b);
  }

  /** Sets fixed names (privacy requests, renames of inactive players). Returns the number of changed players. */
  applyNames(names: { id: number; firstName: string; lastName: string }[]): number {
    const upd = this.db.prepare(
      'UPDATE players SET firstName = ?, lastName = ? WHERE id = ? AND (firstName IS NOT ? OR lastName IS NOT ?)'
    );
    let changed = 0;
    this.transaction(() => {
      for (const n of names) changed += upd.run(n.firstName, n.lastName, n.id, n.firstName, n.lastName).changes;
    });
    return changed;
  }

  /** Replaces the unrated (display only) games of a competition. Returns true if something changed. */
  setUnratedMatches(
    competitionId: number,
    list: { position: number; score1: number; score2: number; playerIds: number[]; names: string[] }[]
  ): boolean {
    const key = (r: any) => JSON.stringify([r.position, r.score1, r.score2, r.p1, r.p2, r.p11, r.p22, r.n1, r.n2, r.n11, r.n22]);
    const rows = list.map(m => {
      const single = m.playerIds.length === 2;
      const [a, b, x, y] = m.playerIds;
      const [na, nb, nx, ny] = m.names;
      return single
        ? { position: m.position, score1: m.score1, score2: m.score2, p1: a, p2: b, p11: 0, p22: 0, n1: na, n2: nb, n11: null, n22: null }
        : { position: m.position, score1: m.score1, score2: m.score2, p1: a, p2: x, p11: b, p22: y, n1: na, n2: nx, n11: nb, n22: ny };
    });
    const stored = this.db
      .prepare('SELECT position, score1, score2, p1, p2, p11, p22, n1, n2, n11, n22 FROM unrated_matches WHERE competition_id = ? ORDER BY position')
      .all(competitionId);
    if (stored.length === rows.length && stored.every((r, i) => key(r) === key(rows[i]))) return false;
    this.db.prepare('DELETE FROM unrated_matches WHERE competition_id = ?').run(competitionId);
    const ins = this.db.prepare(
      `INSERT INTO unrated_matches (competition_id, position, type, score1, score2, p1, p2, p11, p22, n1, n2, n11, n22)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const r of rows) {
      ins.run(competitionId, r.position, r.n11 == null ? MatchType.Single : MatchType.Double, r.score1, r.score2,
        r.p1, r.p2, r.p11, r.p22, r.n1, r.n2, r.n11, r.n22);
    }
    return true;
  }

  /** Replaces the final standings of a competition. Returns true if something changed. */
  setPlacements(competitionId: number, list: { place: number; playerIds: number[] }[]): boolean {
    const seen = new Set<number>();
    const rows: [number, number][] = [];
    for (const p of list) for (const id of p.playerIds) {
      if (seen.has(id)) continue; // a player listed twice keeps the better place
      seen.add(id);
      rows.push([p.place, id]);
    }
    rows.sort((a, b) => a[1] - b[1]);
    const stored = this.db
      .prepare('SELECT place, player_id FROM placements WHERE competition_id = ? ORDER BY player_id')
      .raw()
      .all(competitionId) as [number, number][];
    if (stored.length === rows.length && stored.every((r, i) => r[0] === rows[i][0] && r[1] === rows[i][1])) return false;
    this.db.prepare('DELETE FROM placements WHERE competition_id = ?').run(competitionId);
    const ins = this.db.prepare('INSERT INTO placements (competition_id, place, player_id) VALUES (?, ?, ?)');
    for (const [place, id] of rows) ins.run(competitionId, place, id);
    return true;
  }

  /** Runs `fn` in one transaction (used to store one scraped game atomically). */
  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  /** Recomputes all ELO tables from scratch (C++ Database::recompute). */
  recompute(): void {
    const { matches, playerIds } = loadEloInput(this.db);
    console.log(`Recomputing ${matches.length} matches`);
    const r = recomputeElo(matches, playerIds, this.k);

    this.db.transaction(() => {
      for (const t of ['played_matches', 'elo_separate', 'elo_combined', 'elo_current', 'player_vs_player_stats']) {
        this.db.exec(`DELETE FROM ${t}`);
      }
      const pm = this.db.prepare('INSERT INTO played_matches (id, player_id, match_id) VALUES (?, ?, ?)');
      r.playedMatches.forEach(p => pm.run(p.id, p.playerId, p.matchId));
      const sep = this.db.prepare('INSERT INTO elo_separate (played_match_id, rating, change) VALUES (?, ?, ?)');
      r.eloSeparate.forEach(e => sep.run(e.playedMatchId, e.rating, e.change));
      const comb = this.db.prepare('INSERT INTO elo_combined (played_match_id, rating, change) VALUES (?, ?, ?)');
      r.eloCombined.forEach(e => comb.run(e.playedMatchId, e.rating, e.change));
      const cur = this.db.prepare('INSERT INTO elo_current (player_id, single, double, combined) VALUES (?, ?, ?, ?)');
      r.current.forEach(c => cur.run(c.playerId, c.single, c.double, c.combined));
      const pvp = this.db.prepare(`INSERT INTO player_vs_player_stats (
        player_id, other_id, single_wins, single_draws, single_losses, double_wins, double_draws, double_losses,
        partner_wins, partner_draws, partner_losses, combined_delta, double_delta, single_delta,
        partner_combined_delta, partner_double_delta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      r.pvp.forEach(s =>
        pvp.run(
          s.playerId, s.otherId, s.singleWins, s.singleDraws, s.singleLosses, s.doubleWins, s.doubleDraws, s.doubleLosses,
          s.partnerWins, s.partnerDraws, s.partnerLosses, s.combinedDelta, s.doubleDelta, s.singleDelta,
          s.partnerCombinedDelta, s.partnerDoubleDelta
        )
      );
    })();
    console.log('ELO recomputation completed');
  }

  close() {
    this.db.close();
  }
}
