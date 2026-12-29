import Database from 'better-sqlite3';
import type {
  Player,
  Competition,
  EloRating,
  RankingEntry,
  CompetitionType,
  PlayerVsPlayerStats
} from '@/types/database';

export class KickerEloDatabase {
  private db: Database.Database;

  private hasUnrated: boolean;

  constructor(dbPath: string) {
    this.db = new Database(dbPath, { readonly: true });
    this.hasUnrated = !!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'unrated_matches'").get();
  }

  /**
   * Tournament games with a player without tfvb.de profile (display only, no ELO),
   * in the same row shape as getPlayerMatchesByTournament(); unknown players have id 0.
   */
  getPlayerUnratedMatches(playerId: number, competitionId?: number): any[] {
    if (!this.hasUnrated) return [];
    const rows = this.db.prepare(`
      SELECT u.*, c.name as competition_name, c.type as competition_type, c.unixTimestamp, c.year, c.month, c.day,
        COALESCE(q1.firstName || ' ' || q1.lastName, u.n1) as n1,
        COALESCE(q2.firstName || ' ' || q2.lastName, u.n2) as n2,
        COALESCE(q11.firstName || ' ' || q11.lastName, u.n11) as n11,
        COALESCE(q22.firstName || ' ' || q22.lastName, u.n22) as n22
      FROM unrated_matches u JOIN competitions c ON c.id = u.competition_id
      LEFT JOIN players q1 ON q1.id = u.p1 AND u.p1 > 0
      LEFT JOIN players q2 ON q2.id = u.p2 AND u.p2 > 0
      LEFT JOIN players q11 ON q11.id = u.p11 AND u.p11 > 0
      LEFT JOIN players q22 ON q22.id = u.p22 AND u.p22 > 0
      WHERE (u.p1 = ? OR u.p2 = ? OR u.p11 = ? OR u.p22 = ?) ${competitionId != null ? 'AND u.competition_id = ?' : ''}
      ORDER BY c.unixTimestamp, c.id, u.position
    `).all(...[playerId, playerId, playerId, playerId], ...(competitionId != null ? [competitionId] : [])) as any[];
    const split = (n: string | null) => {
      const t = (n ?? '').trim();
      const i = t.lastIndexOf(' ');
      return i < 0 ? ['', t] : [t.slice(0, i), t.slice(i + 1)];
    };
    return rows.map((u) => {
      const [f1, l1] = split(u.n1), [f2, l2] = split(u.n2), [f11, l11] = split(u.n11), [f22, l22] = split(u.n22);
      return {
        ...u,
        competition_id: u.competition_id,
        p1_firstName: f1, p1_lastName: l1, p2_firstName: f2, p2_lastName: l2,
        p11_firstName: f11, p11_lastName: l11, p22_firstName: f22, p22_lastName: l22,
        played_match_id: null,
        unrated: true,
      };
    });
  }

  // Players
  getAllPlayers(): Player[] {
    const stmt = this.db.prepare('SELECT id, firstName, lastName FROM players ORDER BY lastName, firstName');
    return stmt.all() as Player[];
  }

  getPlayer(id: number): Player | null {
    const stmt = this.db.prepare('SELECT id, firstName, lastName FROM players WHERE id = ?');
    return stmt.get(id) as Player | null;
  }

  // ELO Ratings
  getCurrentRatings(): EloRating[] {
    const stmt = this.db.prepare('SELECT player_id, single, double, combined FROM elo_current ORDER BY combined DESC');
    return stmt.all() as EloRating[];
  }

  getPlayerRating(playerId: number): EloRating | null {
    const stmt = this.db.prepare('SELECT player_id, single, double, combined FROM elo_current WHERE player_id = ?');
    return stmt.get(playerId) as EloRating | null;
  }

  /**
   * Highest ELO reached so far (after a game) for combined, single and double,
   * with the date of the first game that reached it. Null if no game of that kind.
   */
  getPlayerPeaks(playerId: number): Record<'combined' | 'single' | 'double', { value: number; date: string } | null> {
    const peak = (table: string, type: number | null) => {
      const row = this.db.prepare(`
        SELECT e.rating + e.change AS value, c.year, c.month, c.day
        FROM played_matches pm
        JOIN ${table} e ON e.played_match_id = pm.id
        JOIN matches m ON m.id = pm.match_id
        JOIN competitions c ON c.id = m.competition_id
        WHERE pm.player_id = ? ${type == null ? '' : 'AND m.type = ' + type}
        ORDER BY value DESC, pm.id ASC
        LIMIT 1
      `).get(playerId) as { value: number; year: number; month: number; day: number } | undefined;
      if (!row) return null;
      const date = `${row.year}-${String(row.month).padStart(2, '0')}-${String(row.day).padStart(2, '0')}`;
      return { value: row.value, date };
    };
    return { combined: peak('elo_combined', null), single: peak('elo_separate', 1), double: peak('elo_separate', 2) };
  }

  // Rankings
  getRanking(type: 'single' | 'double' | 'combined' = 'combined', limit = -1): RankingEntry[] {
    // Berechne Zeitstempel für 12 Monate zurück
    const twelveMonthsAgo = Math.floor(Date.now() / 1000) - (365 * 24 * 60 * 60);
    
    const stmt = this.db.prepare(`
      SELECT 
        p.id, p.firstName, p.lastName,
        ec.single, ec.double, ec.combined,
        COUNT(pm.id) as matchCount,
        SUM(CASE 
          WHEN (m.p1 = p.id OR m.p11 = p.id) AND m.score1 > m.score2 THEN 1
          WHEN (m.p2 = p.id OR m.p22 = p.id) AND m.score2 > m.score1 THEN 1
          ELSE 0
        END) as winCount,
        SUM(CASE 
          WHEN (m.p1 = p.id OR m.p11 = p.id) AND m.score1 < m.score2 THEN 1
          WHEN (m.p2 = p.id OR m.p22 = p.id) AND m.score2 < m.score1 THEN 1
          ELSE 0
        END) as lossCount,
        SUM(CASE WHEN m.score1 = m.score2 THEN 1 ELSE 0 END) as drawCount,
        COUNT(CASE WHEN c.unixTimestamp >= ? THEN 1 END) as matchesLast12Months,
        MAX(c.unixTimestamp) as lastPlayed
      FROM players p
      LEFT JOIN elo_current ec ON p.id = ec.player_id
      LEFT JOIN played_matches pm ON p.id = pm.player_id
      LEFT JOIN matches m ON pm.match_id = m.id
      LEFT JOIN competitions c ON m.competition_id = c.id
      WHERE ec.player_id IS NOT NULL
      GROUP BY p.id, p.firstName, p.lastName, ec.single, ec.double, ec.combined
      ORDER BY ec.${type} DESC
      LIMIT ?
    `);
    
    const results = stmt.all(twelveMonthsAgo, limit) as any[];
    
    return results.map((row, index) => ({
      player: {
        id: row.id,
        firstName: row.firstName,
        lastName: row.lastName
      },
      rating: row[type],
      single: row.single,
      double: row.double,
      combined: row.combined,
      rank: index + 1,
      matchCount: row.matchCount || 0,
      winCount: row.winCount || 0,
      lossCount: row.lossCount || 0,
      drawCount: row.drawCount || 0,
      winRate: row.matchCount > 0 ? (row.winCount / row.matchCount) * 100 : 0,
      matchesLast12Months: row.matchesLast12Months || 0,
      lastPlayed: row.lastPlayed ?? 0
    }));
  }

  // Matches
  getRecentMatches(limit = 50): any[] {
    const stmt = this.db.prepare(`
      SELECT 
        m.*,
        c.name as competition_name,
        c.type as competition_type,
        p1.firstName as p1_firstName, p1.lastName as p1_lastName,
        p2.firstName as p2_firstName, p2.lastName as p2_lastName,
        p11.firstName as p11_firstName, p11.lastName as p11_lastName,
        p22.firstName as p22_firstName, p22.lastName as p22_lastName
      FROM matches m
      JOIN competitions c ON m.competition_id = c.id
      JOIN players p1 ON m.p1 = p1.id
      JOIN players p2 ON m.p2 = p2.id
      LEFT JOIN players p11 ON m.p11 = p11.id
      LEFT JOIN players p22 ON m.p22 = p22.id
      ORDER BY c.unixTimestamp DESC, m.position DESC
      LIMIT ?
    `);
    
    return stmt.all(limit);
  }

  getPlayerMatches(playerId: number, limit = 20): any[] {
    const stmt = this.db.prepare(`
      SELECT 
        m.*,
        c.name as competition_name,
        c.type as competition_type,
        c.unixTimestamp,
        c.year, c.month, c.day,
        p1.firstName as p1_firstName, p1.lastName as p1_lastName,
        p2.firstName as p2_firstName, p2.lastName as p2_lastName,
        p11.firstName as p11_firstName, p11.lastName as p11_lastName,
        p22.firstName as p22_firstName, p22.lastName as p22_lastName,
        pm.id as played_match_id
      FROM matches m
      JOIN competitions c ON m.competition_id = c.id
      JOIN played_matches pm ON m.id = pm.match_id
      JOIN players p1 ON m.p1 = p1.id
      JOIN players p2 ON m.p2 = p2.id
      LEFT JOIN players p11 ON m.p11 = p11.id
      LEFT JOIN players p22 ON m.p22 = p22.id
      WHERE pm.player_id = ?
      ORDER BY c.unixTimestamp DESC, m.position DESC
      LIMIT ?
    `);
    
    return stmt.all(playerId, limit);
  }

  // Neue Methode für gruppierte Turniere mit Pagination
  getPlayerTournaments(playerId: number, offset = 0, limit = 10): any[] {
    const unrated = this.hasUnrated
      ? `UNION ALL SELECT u.competition_id FROM unrated_matches u WHERE u.p1 = @p OR u.p2 = @p OR u.p11 = @p OR u.p22 = @p`
      : '';
    const stmt = this.db.prepare(`
      SELECT
        c.id as competition_id,
        c.name as competition_name,
        c.type as competition_type,
        c.unixTimestamp,
        c.year, c.month, c.day,
        COUNT(*) as match_count
      FROM (
        SELECT m.competition_id FROM played_matches pm JOIN matches m ON m.id = pm.match_id WHERE pm.player_id = @p
        ${unrated}
      ) x
      JOIN competitions c ON c.id = x.competition_id
      GROUP BY c.id, c.name, c.type, c.unixTimestamp, c.year, c.month, c.day
      ORDER BY c.unixTimestamp DESC, c.id DESC
      LIMIT @limit OFFSET @offset
    `);

    return stmt.all({ p: playerId, limit, offset });
  }


  getPlayerMatchesByTournament(playerId: number, competitionId: number): any[] {
    return this.getPlayerMatchesGrouped(playerId, competitionId).get(competitionId) ?? [];
  }

  /**
   * All games of a player per competition id, in playing order. One query for the
   * whole history: asking per competition made up most of the build time.
   */
  getPlayerMatchesGrouped(playerId: number, competitionId?: number): Map<number, any[]> {
    const rated = this.db.prepare(`
      SELECT 
        m.*,
        c.name as competition_name,
        c.type as competition_type,
        c.unixTimestamp,
        c.year, c.month, c.day,
        p1.firstName as p1_firstName, p1.lastName as p1_lastName,
        p2.firstName as p2_firstName, p2.lastName as p2_lastName,
        p11.firstName as p11_firstName, p11.lastName as p11_lastName,
        p22.firstName as p22_firstName, p22.lastName as p22_lastName,
        pm.id as played_match_id,
        ${['p1', 'p2', 'p11', 'p22'].map((c) => `(SELECT ec.rating FROM played_matches x JOIN elo_combined ec ON ec.played_match_id = x.id
          WHERE x.match_id = m.id AND x.player_id = m.${c} LIMIT 1) as ${c}_elo`).join(',\n        ')}
      FROM played_matches pm
      JOIN matches m ON m.id = pm.match_id
      JOIN competitions c ON m.competition_id = c.id
      JOIN players p1 ON m.p1 = p1.id
      JOIN players p2 ON m.p2 = p2.id
      LEFT JOIN players p11 ON m.p11 = p11.id
      LEFT JOIN players p22 ON m.p22 = p22.id
      WHERE pm.player_id = ? ${competitionId != null ? 'AND m.competition_id = ?' : ''}
      ORDER BY m.competition_id, m.position, m.id
    `).all(playerId, ...(competitionId != null ? [competitionId] : [])) as any[];

    const groups = new Map<number, any[]>();
    const add = (row: any) => {
      const list = groups.get(row.competition_id);
      if (list) list.push(row); else groups.set(row.competition_id, [row]);
    };
    rated.forEach(add);
    const unrated = this.getPlayerUnratedMatches(playerId, competitionId);
    unrated.forEach(add);
    for (const id of new Set(unrated.map((u) => u.competition_id))) groups.get(id)!.sort((a, b) => a.position - b.position);
    return groups;
  }

  getPlayerEloHistory(playerId: number): any[] {
    const stmt = this.db.prepare(`
      SELECT 
        pm.match_id,
        pm.id as played_match_id,
        ec.rating as combined_rating,
        ec.change as combined_change,
        es.rating as separate_rating,
        es.change as separate_change
      FROM played_matches pm
      LEFT JOIN elo_combined ec ON pm.id = ec.played_match_id
      LEFT JOIN elo_separate es ON pm.id = es.played_match_id
      WHERE pm.player_id = ?
      ORDER BY pm.id
    `);
    
    return stmt.all(playerId);
  }

  // Statistics
  getPlayerVsPlayerStats(playerId: number): PlayerVsPlayerStats[] {
    const stmt = this.db.prepare(`
      SELECT 
        pvp.*,
        p.firstName as other_firstName,
        p.lastName as other_lastName
      FROM player_vs_player_stats pvp
      JOIN players p ON pvp.other_id = p.id
      WHERE pvp.player_id = ?
      ORDER BY pvp.combined_delta DESC
    `);
    
    return stmt.all(playerId) as PlayerVsPlayerStats[];
  }

  // Erweiterte PvP-Statistiken für verschiedene Kategorien
  getTopPvpStats(playerId: number, category: 'points_givers' | 'nightmare_opponents' | 'dream_partners' | 'nightmare_partners', limit = 5): any[] {
    let orderBy = '';
    let filter = '';
    
    switch (category) {
      case 'points_givers':
        orderBy = 'pvp.combined_delta DESC';
        filter = 'AND pvp.combined_delta > 0';
        break;
      case 'nightmare_opponents':
        orderBy = 'pvp.combined_delta ASC';
        filter = 'AND pvp.combined_delta < 0 AND (pvp.single_wins + pvp.double_wins + pvp.single_losses + pvp.double_losses) >= 3';
        break;
      case 'dream_partners':
        orderBy = 'pvp.partner_combined_delta DESC';
        filter = 'AND pvp.partner_combined_delta > 0 AND (pvp.partner_wins + pvp.partner_losses) >= 3';
        break;
      case 'nightmare_partners':
        orderBy = 'pvp.partner_combined_delta ASC';
        filter = 'AND pvp.partner_combined_delta < 0 AND (pvp.partner_wins + pvp.partner_losses) >= 3';
        break;
    }

    const stmt = this.db.prepare(`
      SELECT 
        pvp.*,
        p.firstName as other_firstName,
        p.lastName as other_lastName,
        (pvp.single_wins + pvp.double_wins + pvp.partner_wins) as total_wins,
        (pvp.single_losses + pvp.double_losses + pvp.partner_losses) as total_losses,
        (pvp.single_wins + pvp.double_wins + pvp.single_losses + pvp.double_losses) as opponent_games,
        (pvp.partner_wins + pvp.partner_losses) as partner_games
      FROM player_vs_player_stats pvp
      JOIN players p ON pvp.other_id = p.id
      WHERE pvp.player_id = ? ${filter}
      ORDER BY ${orderBy}
      LIMIT ?
    `);
    
    return stmt.all(playerId, limit);
  }

  // ELO-Progression für Charts
  getPlayerEloProgression(playerId: number): any[] {
    const stmt = this.db.prepare(`
      SELECT 
        m.id as match_id,
        c.year, c.month, c.day, c.unixTimestamp,
        c.name as competition_name,
        ec.rating as combined_rating,
        ec.change as combined_change,
        es.rating as separate_rating,
        pm.id as played_match_id
      FROM played_matches pm
      JOIN matches m ON pm.match_id = m.id
      JOIN competitions c ON m.competition_id = c.id
      LEFT JOIN elo_combined ec ON pm.id = ec.played_match_id
      LEFT JOIN elo_separate es ON pm.id = es.played_match_id
      WHERE pm.player_id = ?
      ORDER BY c.unixTimestamp ASC, m.position ASC
    `);
    
    return stmt.all(playerId);
  }

  // Competitions
  getCompetitions(type?: CompetitionType): Competition[] {
    let sql = 'SELECT * FROM competitions';
    const params: any[] = [];
    
    if (type !== undefined) {
      sql += ' WHERE type = ?';
      params.push(type);
    }
    
    sql += ' ORDER BY unixTimestamp DESC';
    
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as Competition[];
  }

  // Player-specific stats
  getPlayerMatchesLast12Months(playerId: number): number {
    const twelveMonthsAgo = Math.floor(Date.now() / 1000) - (365 * 24 * 60 * 60);
    const stmt = this.db.prepare(`
      SELECT COUNT(pm.id) as count
      FROM played_matches pm
      JOIN matches m ON pm.match_id = m.id
      JOIN competitions c ON m.competition_id = c.id
      WHERE pm.player_id = ? AND c.unixTimestamp >= ?
    `);
    
    const result = stmt.get(playerId, twelveMonthsAgo) as { count: number };
    return result.count;
  }

  // Database stats
  getStats() {
    const playerCount = this.db.prepare('SELECT COUNT(*) as count FROM players').get() as { count: number };
    const matchCount = this.db.prepare('SELECT COUNT(*) as count FROM matches').get() as { count: number };
    const competitionCount = this.db.prepare('SELECT COUNT(*) as count FROM competitions').get() as { count: number };
    
    return {
      players: playerCount.count,
      matches: matchCount.count,
      competitions: competitionCount.count
    };
  }

  /**
   * Players with a rated game, rated games, league encounters and tournament
   * disciplines (competitions with games) since a unix time.
   */
  getStatsSince(since: number) {
    return this.db.prepare(`
      SELECT
        (SELECT COUNT(DISTINCT pm.player_id) FROM played_matches pm JOIN matches m ON m.id = pm.match_id
           JOIN competitions c ON c.id = m.competition_id WHERE c.unixTimestamp >= @since) as players,
        (SELECT COUNT(*) FROM matches m JOIN competitions c ON c.id = m.competition_id WHERE c.unixTimestamp >= @since) as matches,
        (SELECT COUNT(DISTINCT m.competition_id) FROM matches m JOIN competitions c ON c.id = m.competition_id
           WHERE c.unixTimestamp >= @since AND c.type = @league) as leagues,
        (SELECT COUNT(DISTINCT m.competition_id) FROM matches m JOIN competitions c ON c.id = m.competition_id
           WHERE c.unixTimestamp >= @since AND c.type = @tournament) as tournaments
    `).get({ since, league: 1, tournament: 3 }) as { // CompetitionType.League / .Tournament
      players: number; matches: number; leagues: number; tournaments: number;
    };
  }

  /** First year with a competition (for "seit …"). */
  firstYear(): number {
    return (this.db.prepare('SELECT MIN(year) AS y FROM competitions WHERE year > 0').get() as { y: number | null }).y ?? new Date().getFullYear();
  }

  /** Day of the last competition with rated games (unix seconds), 0 if none. */
  lastPlayed(): number {
    return (this.db.prepare('SELECT MAX(c.unixTimestamp) AS t FROM competitions c WHERE EXISTS (SELECT 1 FROM matches m WHERE m.competition_id = c.id)').get() as { t: number | null }).t ?? 0;
  }

  /** DTFB license of a player, if known (Deutschland-ELO: every player; Landesverbände: once read). */
  getLicense(playerId: number): string | null {
    const t = this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'player_licenses'").get();
    if (!t) return null;
    return (this.db.prepare('SELECT license FROM player_licenses WHERE player_id = ?').get(playerId) as { license: string | null } | undefined)?.license ?? null;
  }

  /** One rating for everyone: player id -> Landesverbände (region ids) the player is listed in. */
  getPlayerRegions(): Map<number, string[]> {
    const out = new Map<number, string[]>();
    if (!this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'player_regions'").get()) return out;
    for (const r of this.db.prepare('SELECT player_id AS id, region FROM player_regions').all() as { id: number; region: string }[]) {
      out.set(r.id, [...(out.get(r.id) ?? []), r.region]);
    }
    return out;
  }

  /** The Landesverbände one player is listed in (the one rating), [] elsewhere. */
  getRegionsOf(playerId: number): string[] {
    if (!this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'player_regions'").get()) return [];
    return (this.db.prepare('SELECT region FROM player_regions WHERE player_id = ? ORDER BY region').all(playerId) as { region: string }[]).map((r) => r.region);
  }

  /** Deutschland-ELO: the player's profile in a Landesverband rating, if linked. */
  getNationalSource(playerId: number): { region: string; regionalId: number } | null {
    const t = this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'national_sources'").get();
    if (!t) return null;
    const r = this.db.prepare('SELECT region, regional_id FROM national_sources WHERE player_id = ?').get(playerId) as any;
    return r ? { region: r.region, regionalId: r.regional_id } : null;
  }

  close() {
    this.db.close();
  }
}
