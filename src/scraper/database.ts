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
  // the player page looks up a player's unrated games (p1 = ? OR p2 = ? OR …): one index per column
  'CREATE INDEX IF NOT EXISTS unrated_p1_index ON unrated_matches(p1)',
  'CREATE INDEX IF NOT EXISTS unrated_p2_index ON unrated_matches(p2)',
  'CREATE INDEX IF NOT EXISTS unrated_p11_index ON unrated_matches(p11)',
  'CREATE INDEX IF NOT EXISTS unrated_p22_index ON unrated_matches(p22)',
  // Not in the C++ schema: final standings of tournament disciplines (display only).
  `CREATE TABLE IF NOT EXISTS placements (
    competition_id integer NOT NULL, place integer NOT NULL, player_id integer NOT NULL,
    primary key (competition_id, player_id))`,
  'CREATE INDEX IF NOT EXISTS placements_player_index ON placements(player_id)',
  // Not in the C++ schema: tournament games that were a draw according to
  // Kickertool (tfvb.de only shows winner / loser). Kept by position and
  // players, so a re-scraped competition gets its draws back.
  `CREATE TABLE IF NOT EXISTS tournament_draws (
    competition_id integer NOT NULL, position integer NOT NULL,
    p1 integer NOT NULL, p2 integer NOT NULL, p11 integer NOT NULL, p22 integer NOT NULL,
    source text, primary key (competition_id, position))`,
  // Which stored game a Kickertool game was matched to (no names)
  `CREATE TABLE IF NOT EXISTS kickertool_games (
    tournament_id text NOT NULL, competition_id integer NOT NULL, position integer NOT NULL,
    p1 integer NOT NULL, p2 integer NOT NULL, p11 integer NOT NULL, p22 integer NOT NULL, draw integer NOT NULL,
    primary key (tournament_id, competition_id, position))`,
  // Kickertool tournaments already read (only ids and counts, no names)
  `CREATE TABLE IF NOT EXISTS kickertool_tournaments (
    id text NOT NULL, updated_at text, day_key integer, played integer, matched integer, draws integer,
    primary key (id))`,
  // DTFB license ("Nationale Spielernr.", e.g. 02-1234) from the player's profile page; null = none shown
  `CREATE TABLE IF NOT EXISTS player_licenses (
    player_id integer NOT NULL, license text, checked_at integer NOT NULL,
    primary key (player_id))`,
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

  /** the underlying database, for queries without a helper here */
  raw(): Database.Database { return this.db; }

  constructor(sqlitePath: string, kLeague: number, kTournament: number) {
    this.k = { kLeague, kTournament };
    this.db = new Database(sqlitePath);
    // reuse prepared statements: the helpers below prepare their SQL on every call, and the
    // native memory of a million unreferenced statements is not seen by the garbage collector
    // (13 GB for the rating of all players)
    const prepare = this.db.prepare.bind(this.db);
    const statements = new Map<string, Database.Statement>();
    this.db.prepare = ((sql: string) => {
      let s = statements.get(sql);
      if (!s) statements.set(sql, (s = prepare(sql)));
      return s;
    }) as typeof this.db.prepare;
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

  /**
   * Sets the day of a stored competition when it is more than `toleranceDays`
   * away from `day` (time of day kept). Returns true if it changed.
   */
  fixCompetitionDate(tfvbId: number, type: CompetitionType, day: { year: number; month: number; day: number }, toleranceDays: number): boolean {
    const c = this.db.prepare('SELECT id, year, month, day, unixTimestamp FROM competitions WHERE tfvbId = ? AND type = ?').get(tfvbId, type) as any;
    if (!c) return false;
    const n = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86400_000;
    if (Math.abs(n(c.year, c.month, c.day) - n(day.year, day.month, day.day)) <= toleranceDays) return false;
    const old = c.unixTimestamp != null ? new Date(c.unixTimestamp * 1000) : null;
    const unix = Math.floor(new Date(day.year, day.month - 1, day.day, old?.getHours() ?? 0, old?.getMinutes() ?? 0).getTime() / 1000);
    this.db.prepare('UPDATE competitions SET year = ?, month = ?, day = ?, unixTimestamp = ? WHERE id = ?').run(day.year, day.month, day.day, unix, c.id);
    return true;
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

  /**
   * Merges duplicate profiles of one person: every game, placement and draw of
   * the old id moves to the kept id and the old profile is removed. Returns the
   * number of rows changed (0 when already merged). ELO needs a recompute.
   */
  mergePlayers(merges: Map<number, number>): number {
    let changed = 0;
    this.transaction(() => {
      for (const [from, to] of merges) {
        const both = this.db.prepare(`SELECT count(*) AS n FROM matches WHERE ? IN (p1, p2, p11, p22) AND ? IN (p1, p2, p11, p22)`).get(from, to) as { n: number };
        if (both.n > 0) throw new Error(`Cannot merge ${from} into ${to}: ${both.n} games with both`);
        for (const t of ['matches', 'unrated_matches', 'tournament_draws', 'kickertool_games']) {
          for (const c of ['p1', 'p2', 'p11', 'p22']) changed += this.db.prepare(`UPDATE ${t} SET ${c} = ? WHERE ${c} = ?`).run(to, from).changes;
        }
        changed += this.db.prepare('UPDATE OR IGNORE placements SET player_id = ? WHERE player_id = ?').run(to, from).changes;
        this.db.prepare('DELETE FROM placements WHERE player_id = ?').run(from);
        if (this.db.prepare('SELECT 1 FROM players WHERE id = ?').get(from)) {
          // derived tables reference the old profile; main() recomputes them
          for (const t of ['elo_separate', 'elo_combined', 'player_vs_player_stats', 'elo_current', 'played_matches']) this.db.exec(`DELETE FROM ${t}`);
          changed += this.db.prepare('DELETE FROM players WHERE id = ?').run(from).changes;
        }
      }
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

  /** Kickertool tournament already read, or undefined. */
/** Players whose license was never looked up, or not found and last checked before `recheckBefore` (unix s). */
  playersWithoutLicense(recheckBefore: number): number[] {
    return (this.db.prepare(
      `SELECT p.id FROM players p LEFT JOIN player_licenses l ON l.player_id = p.id
       WHERE p.id > 0 AND p.id < 90000000 AND (l.player_id IS NULL OR (l.license IS NULL AND l.checked_at < ?)) ORDER BY p.id`
    ).all(recheckBefore) as { id: number }[]).map((r) => r.id);
  }

  setLicense(playerId: number, license: string | null) {
    this.db.prepare('INSERT OR REPLACE INTO player_licenses (player_id, license, checked_at) VALUES (?, ?, ?)')
      .run(playerId, license, Math.floor(Date.now() / 1000));
  }

    getKickertoolTournament(id: string): { updatedAt: string; dayKey: number; played: number; matched: number } | undefined {
    return this.db
      .prepare('SELECT updated_at AS updatedAt, day_key AS dayKey, played, matched FROM kickertool_tournaments WHERE id = ?')
      .get(id) as any;
  }

  saveKickertoolTournament(id: string, updatedAt: string, dayKey: number, played: number, matched: number, draws: number) {
    this.db
      .prepare(`INSERT INTO kickertool_tournaments (id, updated_at, day_key, played, matched, draws) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, day_key = excluded.day_key,
                  played = excluded.played, matched = excluded.matched, draws = excluded.draws`)
      .run(id, updatedAt, dayKey, played, matched, draws);
  }

  /** Stored tournament games between two days (yyyymmdd) with the players' names. */
  tournamentGames(fromDay: number, toDay: number): {
    matchId: number; competitionId: number; dayKey: number; position: number; type: number;
    p1: number; p2: number; p11: number; p22: number;
    n1: string; n2: string; n11: string | null; n22: string | null;
    l1: string | null; l2: string | null; l11: string | null; l22: string | null;
  }[] {
    const name = (col: string, alias: string) =>
      `(SELECT firstName || ' ' || lastName FROM players WHERE id = m.${col}) AS ${alias},
       (SELECT license FROM player_licenses WHERE player_id = m.${col}) AS ${alias.replace('n', 'l')}`;
    return this.db.prepare(`
      SELECT m.id AS matchId, c.id AS competitionId, c.year * 10000 + c.month * 100 + c.day AS dayKey,
             m.position, m.type, m.p1, m.p2, m.p11, m.p22,
             ${name('p1', 'n1')}, ${name('p2', 'n2')}, ${name('p11', 'n11')}, ${name('p22', 'n22')}
      FROM matches m JOIN competitions c ON c.id = m.competition_id
      WHERE c.type = ? AND c.year * 10000 + c.month * 100 + c.day BETWEEN ? AND ?
      ORDER BY c.id, m.position`).all(CompetitionType.Tournament, fromDay, toDay) as any[];
  }

  /**
   * Marks a stored tournament game as draw (1:1) or back as tfvb.de shows it
   * (team 1 won, 1:0). Returns true if the score changed.
   */
  setTournamentDraw(matchId: number, draw: boolean, source: string): boolean {
    const m = this.db.prepare('SELECT competition_id, position, score1, score2, p1, p2, p11, p22 FROM matches WHERE id = ?').get(matchId) as any;
    if (!m) return false;
    if (draw) {
      this.db.prepare(`INSERT INTO tournament_draws (competition_id, position, p1, p2, p11, p22, source) VALUES (?, ?, ?, ?, ?, ?, ?)
                       ON CONFLICT(competition_id, position) DO UPDATE SET p1 = excluded.p1, p2 = excluded.p2,
                         p11 = excluded.p11, p22 = excluded.p22, source = excluded.source`)
        .run(m.competition_id, m.position, m.p1, m.p2, m.p11, m.p22, source);
    } else {
      this.db.prepare('DELETE FROM tournament_draws WHERE competition_id = ? AND position = ?').run(m.competition_id, m.position);
    }
    const [s1, s2] = draw ? [1, 1] : [1, 0];
    if (m.score1 === s1 && m.score2 === s2) return false;
    this.db.prepare('UPDATE matches SET score1 = ?, score2 = ? WHERE id = ?').run(s1, s2, matchId);
    return true;
  }

  /** Replaces the matched games of one Kickertool tournament. */
  setKickertoolGames(tournamentId: string, games: { matchId: number; draw: boolean }[]) {
    this.db.prepare('DELETE FROM kickertool_games WHERE tournament_id = ?').run(tournamentId);
    const ins = this.db.prepare(`INSERT OR REPLACE INTO kickertool_games (tournament_id, competition_id, position, p1, p2, p11, p22, draw)
                                 SELECT ?, competition_id, position, p1, p2, p11, p22, ? FROM matches WHERE id = ?`);
    for (const g of games) ins.run(tournamentId, g.draw ? 1 : 0, g.matchId);
  }

  /**
   * Sets every stored tournament game that Kickertool knows to draw (1:1) or
   * not (1:0): a draw only if all Kickertool games matched to it were draws
   * (two tournaments can claim the same game, e.g. after a restart). Returns
   * the number of changed games.
   */
  reconcileTournamentDraws(): number {
    const claims = this.db.prepare(`
      SELECT m.id AS matchId, MIN(k.draw) AS draw, GROUP_CONCAT(k.tournament_id) AS sources
      FROM kickertool_games k
      JOIN matches m ON m.competition_id = k.competition_id AND m.position = k.position
        AND m.p1 = k.p1 AND m.p2 = k.p2 AND m.p11 = k.p11 AND m.p22 = k.p22
      GROUP BY m.id`).all() as { matchId: number; draw: number; sources: string }[];
    let changed = 0;
    const claimed = new Set<number>();
    for (const c of claims) {
      claimed.add(c.matchId);
      if (this.setTournamentDraw(c.matchId, c.draw === 1, `kickertool:${c.sources}`)) changed++;
    }
    // draws whose Kickertool game is gone
    const orphans = this.db.prepare(`
      SELECT m.id AS matchId FROM tournament_draws d
      JOIN matches m ON m.competition_id = d.competition_id AND m.position = d.position`).all() as { matchId: number }[];
    for (const o of orphans) {
      if (!claimed.has(o.matchId) && this.setTournamentDraw(o.matchId, false, '')) changed++;
    }
    return changed;
  }

  /** Draws of a competition by position, with the players they were recorded for ("p1,p2,p11,p22"). */
  tournamentDraws(competitionId: number): Map<number, string> {
    const rows = this.db
      .prepare('SELECT position, p1, p2, p11, p22 FROM tournament_draws WHERE competition_id = ?')
      .all(competitionId) as any[];
    return new Map(rows.map(r => [r.position, `${r.p1},${r.p2},${r.p11},${r.p22}`]));
  }

  exec(sql: string) {
    this.db.exec(sql);
  }

  run(sql: string, ...params: unknown[]) {
    this.db.prepare(sql).run(...params);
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
