import Database from 'better-sqlite3';
import { CompetitionType, MatchType } from '@/types/database.js';
import { EloRating, type PlayerElo, type PlayerVsPlayerStats, type RatingDomain, addToRatingDomain } from './elo-rating.js';

export class ScraperDatabase {
  private db: Database.Database;
  private kLeague: number;
  private kTournament: number;
  private debugSpam = false;

  // Prepared statements
  private insertPlayerStmt!: Database.Statement;
  private insertCompetitionStmt!: Database.Statement;
  private insertMatchStmt!: Database.Statement;

  constructor(sqlitePath: string, kLeague: number, kTournament: number) {
    this.kLeague = kLeague;
    this.kTournament = kTournament;
    this.db = new Database(sqlitePath);
    
    console.log(`Reading sqlite DB from ${sqlitePath}`);
    
    this.createTables();
    this.createPreparedStatements();
  }

  private createTables() {
    const tables = [
      `CREATE TABLE IF NOT EXISTS competitions (
        id integer NOT NULL,
        tfvbId integer NOT NULL,
        type integer,
        name text,
        year integer,
        month integer,
        day integer,
        unixTimestamp,
        primary key (id)
      )`,
      `CREATE TABLE IF NOT EXISTS played_matches (
        id integer NOT NULL,
        player_id integer NOT NULL,
        match_id integer,
        primary key (id),
        constraint fk_played_matches_player foreign key (player_id) references players (id) deferrable initially deferred,
        constraint fk_played_matches_match foreign key (match_id) references matches (id) deferrable initially deferred
      )`,
      `CREATE TABLE IF NOT EXISTS matches (
        id integer NOT NULL,
        competition_id integer NOT NULL,
        position integer,
        type integer,
        score1 integer,
        score2 integer,
        p1 integer NOT NULL,
        p2 integer NOT NULL,
        p11 integer NOT NULL,
        p22 integer NOT NULL,
        primary key (id),
        constraint fk_matches_competition foreign key (competition_id) references competitions (id) deferrable initially deferred
      )`,
      `CREATE TABLE IF NOT EXISTS players (
        id integer NOT NULL,
        firstName text NOT NULL,
        lastName text NOT NULL,
        primary key (id)
      )`,
      `CREATE TABLE IF NOT EXISTS elo_separate (
        played_match_id integer NOT NULL,
        rating smallint NOT NULL,
        change smallint NOT NULL,
        primary key (played_match_id)
      )`,
      `CREATE TABLE IF NOT EXISTS elo_combined (
        played_match_id integer NOT NULL,
        rating smallint NOT NULL,
        change smallint NOT NULL,
        primary key (played_match_id)
      )`,
      `CREATE TABLE IF NOT EXISTS elo_current (
        player_id integer NOT NULL,
        single real NOT NULL,
        double real NOT NULL,
        combined real NOT NULL,
        primary key (player_id)
      )`,
      `CREATE TABLE IF NOT EXISTS player_vs_player_stats (
        player_id integer NOT NULL,
        other_id integer NOT NULL,
        single_wins smallint NOT NULL,
        single_draws smallint NOT NULL,
        single_losses smallint NOT NULL,
        double_wins smallint NOT NULL,
        double_draws smallint NOT NULL,
        double_losses smallint NOT NULL,
        partner_wins smallint NOT NULL,
        partner_draws smallint NOT NULL,
        partner_losses smallint NOT NULL,
        combined_delta smallint NOT NULL,
        double_delta smallint NOT NULL,
        single_delta smallint NOT NULL,
        partner_combined_delta smallint NOT NULL,
        partner_double_delta smallint NOT NULL
      )`
    ];

    const indexes = [
      'CREATE INDEX IF NOT EXISTS played_matches_player_index ON played_matches(player_id)',
      'CREATE INDEX IF NOT EXISTS played_matches_match_index ON played_matches(match_id)',
      'CREATE INDEX IF NOT EXISTS elo_combined_match_index ON elo_combined(played_match_id)',
      'CREATE INDEX IF NOT EXISTS elo_separate_match_index ON elo_separate(played_match_id)',
      'CREATE INDEX IF NOT EXISTS pvp_index ON player_vs_player_stats(player_id)'
    ];

    tables.forEach(sql => this.db.exec(sql));
    indexes.forEach(sql => this.db.exec(sql));
  }

  private createPreparedStatements() {
    this.insertPlayerStmt = this.db.prepare(
      'INSERT INTO players (id, firstName, lastName) VALUES (?, ?, ?)'
    );
    this.insertCompetitionStmt = this.db.prepare(
      'INSERT INTO competitions (id, tfvbId, type, name, year, month, day, unixTimestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    this.insertMatchStmt = this.db.prepare(
      'INSERT INTO matches (id, competition_id, position, type, score1, score2, p1, p2, p11, p22) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
  }

  addCompetition(tfvbId: number, type: CompetitionType, name: string, dateTime: Date): number {
    // Check if competition already exists
    const existing = this.db.prepare(
      'SELECT id FROM competitions WHERE tfvbId = ? AND type = ?'
    ).get(tfvbId, type) as { id: number } | undefined;

    if (existing) {
      return existing.id;
    }

    // Get next ID
    const maxId = this.db.prepare(
      'SELECT MAX(id) as maxId FROM competitions'
    ).get() as { maxId: number | null };
    
    const newId = (maxId?.maxId || 0) + 1;

    this.insertCompetitionStmt.run(
      newId,
      tfvbId,
      type,
      name,
      dateTime.getFullYear(),
      dateTime.getMonth() + 1,
      dateTime.getDate(),
      Math.floor(dateTime.getTime() / 1000)
    );

    if (this.debugSpam) {
      console.log(`[DB] Add Competition id=${tfvbId}: ${name} (${dateTime.toISOString().slice(0, 10)})`);
    }

    return newId;
  }

  competitionGameCount(tfvbId: number, type: CompetitionType): number {
    const competition = this.db.prepare(
      'SELECT id FROM competitions WHERE tfvbId = ? AND type = ?'
    ).get(tfvbId, type) as { id: number } | undefined;

    if (!competition) {
      return 0;
    }

    const result = this.db.prepare(
      'SELECT COUNT(*) as count FROM matches WHERE competition_id = ?'
    ).get(competition.id) as { count: number };

    return result.count;
  }

  addPlayer(id: number, firstName: string, lastName: string) {
    const existing = this.db.prepare(
      'SELECT id FROM players WHERE id = ?'
    ).get(id);

    if (existing) {
      return;
    }

    this.insertPlayerStmt.run(id, firstName, lastName);

    if (this.debugSpam) {
      console.log(`[DB] Add Player id=${id}: ${firstName} ${lastName}`);
    }
  }

  addSingleMatch(competitionId: number, position: number, score1: number, score2: number, p1: number, p2: number): number {
    const maxId = this.db.prepare(
      'SELECT MAX(id) as maxId FROM matches'
    ).get() as { maxId: number | null };
    
    const newId = (maxId?.maxId || 0) + 1;

    this.insertMatchStmt.run(
      newId,
      competitionId,
      position,
      MatchType.Single,
      score1,
      score2,
      p1,
      p2,
      0,
      0
    );

    // Add played_matches entries for both players
    this.addPlayedMatch(p1, newId);
    this.addPlayedMatch(p2, newId);

    if (this.debugSpam) {
      console.log(`[DB] Add Single Match comp=${competitionId}: Player ${p1} ${score1} : ${score2} Player ${p2}`);
    }

    return newId;
  }

  addDoubleMatch(competitionId: number, position: number, score1: number, score2: number, p1a: number, p1b: number, p2a: number, p2b: number): number {
    const maxId = this.db.prepare(
      'SELECT MAX(id) as maxId FROM matches'
    ).get() as { maxId: number | null };
    
    const newId = (maxId?.maxId || 0) + 1;

    this.insertMatchStmt.run(
      newId,
      competitionId,
      position,
      MatchType.Double,
      score1,
      score2,
      p1a,
      p2a,
      p1b,
      p2b
    );

    // Add played_matches entries for all four players
    this.addPlayedMatch(p1a, newId);
    this.addPlayedMatch(p1b, newId);
    this.addPlayedMatch(p2a, newId);
    this.addPlayedMatch(p2b, newId);

    if (this.debugSpam) {
      console.log(`[DB] Add Double Match comp=${competitionId}: Players ${p1a}/${p1b} ${score1} : ${score2} Players ${p2a}/${p2b}`);
    }

    return newId;
  }

  private addPlayedMatch(playerId: number, matchId: number): void {
    // Check if this played_match already exists to avoid duplicates
    const existing = this.db.prepare(
      'SELECT id FROM played_matches WHERE player_id = ? AND match_id = ?'
    ).get(playerId, matchId);
    
    if (existing) {
      return; // Already exists
    }

    const maxId = this.db.prepare(
      'SELECT MAX(id) as maxId FROM played_matches'
    ).get() as { maxId: number | null };
    
    const newId = (maxId?.maxId || 0) + 1;

    const insertPlayedMatchStmt = this.db.prepare(
      'INSERT INTO played_matches (id, player_id, match_id) VALUES (?, ?, ?)'
    );
    
    try {
      insertPlayedMatchStmt.run(newId, playerId, matchId);
      
      if (this.debugSpam) {
        console.log(`[DB] Add Played Match: Player ${playerId} in Match ${matchId}`);
      }
    } catch (error) {
      console.error(`Failed to add played_match for player ${playerId}, match ${matchId}:`, error);
    }
  }

  // Recompute ELO ratings - based on C++ Database::recompute()
  recompute(): void {
    console.log('Starting ELO recomputation...');

    // Build a list of all matches, sorted by time/position
    const sortedMatches = this.db.prepare(`
      SELECT 
        m.id, m.competition_id, m.position, m.type, m.score1, m.score2,
        m.p1, m.p2, m.p11, m.p22,
        c.unixTimestamp, c.name as competition_name, c.type as competition_type
      FROM matches m
      JOIN competitions c ON m.competition_id = c.id
      ORDER BY c.unixTimestamp ASC, m.competition_id ASC, m.position ASC
    `).all() as any[];

    console.log(`Recomputing ${sortedMatches.length} matches`);

    // Clear existing data
    this.db.exec('DELETE FROM played_matches');
    this.db.exec('DELETE FROM elo_separate');
    this.db.exec('DELETE FROM elo_combined');
    this.db.exec('DELETE FROM elo_current');
    this.db.exec('DELETE FROM player_vs_player_stats');

    // Initialize player ratings
    const playersSingle = new Map<number, EloRating>();
    const playersDouble = new Map<number, EloRating>();
    const playersCombined = new Map<number, EloRating>();
    
    // Initialize all players with default rating
    const allPlayers = this.db.prepare('SELECT id FROM players').all() as { id: number }[];
    for (const player of allPlayers) {
      playersSingle.set(player.id, new EloRating(1000));
      playersDouble.set(player.id, new EloRating(1000));
      playersCombined.set(player.id, new EloRating(1000));
    }

    // Rating domains for storing ELO history
    const eloSeparate: RatingDomain = { pmIds: [], ratings: [], changes: [] };
    const eloCombined: RatingDomain = { pmIds: [], ratings: [], changes: [] };

    // Player vs Player statistics
    const playerVsPlayer = new Map<number, Map<number, PlayerVsPlayerStats>>();

    let playedMatchId = 1;

    // Helper function to add played match
    const addPlayedMatch = (playerId: number, matchId: number): number => {
      const pmId = playedMatchId++;
      this.db.prepare('INSERT INTO played_matches (id, player_id, match_id) VALUES (?, ?, ?)')
        .run(pmId, playerId, matchId);
      return pmId;
    };

    // Helper function to get player ELO
    const getPlayerElo = (players: Map<number, EloRating>, id: number): PlayerElo => {
      if (!players.has(id)) {
        players.set(id, new EloRating(1000));
      }
      return { id, rating: players.get(id)! };
    };

    // Helper function to ensure PvP stats exist
    const ensurePvpStats = (playerId: number, otherId: number): PlayerVsPlayerStats => {
      if (!playerVsPlayer.has(playerId)) {
        playerVsPlayer.set(playerId, new Map());
      }
      if (!playerVsPlayer.get(playerId)!.has(otherId)) {
        playerVsPlayer.get(playerId)!.set(otherId, {
          singleWins: 0, singleDraws: 0, singleLosses: 0,
          doubleWins: 0, doubleDraws: 0, doubleLosses: 0,
          partnerWins: 0, partnerDraws: 0, partnerLosses: 0,
          singleDiff: 0, doubleDiff: 0, combinedDiff: 0,
          partnerCombinedDiff: 0, partnerDoubleDiff: 0
        });
      }
      return playerVsPlayer.get(playerId)!.get(otherId)!;
    };

    // Helper function to update PvP stats
    const updatePvpStats = (stats: PlayerVsPlayerStats, result: number, category: 'single' | 'double' | 'partner'): void => {
      if (result === 1.0) {
        if (category === 'single') stats.singleWins++;
        else if (category === 'double') stats.doubleWins++;
        else stats.partnerWins++;
      } else if (result === 0.5) {
        if (category === 'single') stats.singleDraws++;
        else if (category === 'double') stats.doubleDraws++;
        else stats.partnerDraws++;
      } else {
        if (category === 'single') stats.singleLosses++;
        else if (category === 'double') stats.doubleLosses++;
        else stats.partnerLosses++;
      }
    };

    // Rate single match
    const rateSingle = (pid: number, pmid: number, separate: boolean, result: number, k: number, other: PlayerElo): void => {
      const players = separate ? playersSingle : playersCombined;
      const domain = separate ? eloSeparate : eloCombined;

      const oldRating = players.get(pid)!.abs();
      players.get(pid)!.adjust(k, result, other.rating);
      const newRating = players.get(pid)!.abs();
      addToRatingDomain(domain, pmid, oldRating, newRating - oldRating);

      // Update PvP stats
      const stats = ensurePvpStats(pid, other.id);
      if (separate) {
        stats.singleDiff += newRating - oldRating;
        updatePvpStats(stats, result, 'single');
      } else {
        stats.combinedDiff += newRating - oldRating;
      }
    };

    // Rate double match
    const rateDouble = (pid: number, pmid: number, separate: boolean, result: number, k: number, 
                       partner: PlayerElo, o1: PlayerElo, o2: PlayerElo): void => {
      const players = separate ? playersDouble : playersCombined;
      const domain = separate ? eloSeparate : eloCombined;

      const oldRating = players.get(pid)!.abs();
      players.get(pid)!.adjustDouble(k, partner.rating, result, o1.rating, o2.rating);
      const newRating = players.get(pid)!.abs();
      addToRatingDomain(domain, pmid, oldRating, newRating - oldRating);

      // Update PvP stats
      if (separate) {
        const partnerStats = ensurePvpStats(pid, partner.id);
        partnerStats.partnerDoubleDiff += newRating - oldRating;
        updatePvpStats(partnerStats, result, 'partner');

        const o1Stats = ensurePvpStats(pid, o1.id);
        o1Stats.doubleDiff += newRating - oldRating;
        updatePvpStats(o1Stats, result, 'double');

        const o2Stats = ensurePvpStats(pid, o2.id);
        o2Stats.doubleDiff += newRating - oldRating;
        updatePvpStats(o2Stats, result, 'double');
      } else {
        const partnerStats = ensurePvpStats(pid, partner.id);
        partnerStats.partnerCombinedDiff += newRating - oldRating;

        const o1Stats = ensurePvpStats(pid, o1.id);
        o1Stats.combinedDiff += newRating - oldRating;

        const o2Stats = ensurePvpStats(pid, o2.id);
        o2Stats.combinedDiff += newRating - oldRating;
      }
    };

    // Process all matches
    for (const match of sortedMatches) {
      const result = (match.score1 > match.score2) ? 0.0 :
                     (match.score1 < match.score2) ? 1.0 : 0.5;
      
      const isTournament = (match.competition_type === CompetitionType.Tournament);
      const isMiniTournament = isTournament && (match.competition_name?.includes('Mini') || false);
      const isSingleSetGame = Math.max(match.score1, match.score2) >= 5;
      const ratingFactor = (isMiniTournament || isSingleSetGame) ? 0.5 : 1.0;
      const k = ratingFactor * (isTournament ? this.kTournament : this.kLeague);

      if (match.type === MatchType.Single) {
        const pm1id = addPlayedMatch(match.p1, match.id);
        const pm2id = addPlayedMatch(match.p2, match.id);

        const s1 = getPlayerElo(playersSingle, match.p1);
        const s2 = getPlayerElo(playersSingle, match.p2);
        rateSingle(match.p1, pm1id, true, 1.0 - result, k, s2);
        rateSingle(match.p2, pm2id, true, result, k, s1);

        const c1 = getPlayerElo(playersCombined, match.p1);
        const c2 = getPlayerElo(playersCombined, match.p2);
        rateSingle(match.p1, pm1id, false, 1.0 - result, k, c2);
        rateSingle(match.p2, pm2id, false, result, k, c1);
      } else if (match.type === MatchType.Double) {
        const pm1id = addPlayedMatch(match.p1, match.id);
        const pm11id = addPlayedMatch(match.p11, match.id);
        const pm2id = addPlayedMatch(match.p2, match.id);
        const pm22id = addPlayedMatch(match.p22, match.id);

        const d1 = getPlayerElo(playersDouble, match.p1);
        const d11 = getPlayerElo(playersDouble, match.p11);
        const d2 = getPlayerElo(playersDouble, match.p2);
        const d22 = getPlayerElo(playersDouble, match.p22);
        rateDouble(match.p1, pm1id, true, 1.0 - result, k, d11, d2, d22);
        rateDouble(match.p11, pm11id, true, 1.0 - result, k, d1, d2, d22);
        rateDouble(match.p2, pm2id, true, result, k, d22, d1, d11);
        rateDouble(match.p22, pm22id, true, result, k, d2, d1, d11);

        const c1 = getPlayerElo(playersCombined, match.p1);
        const c11 = getPlayerElo(playersCombined, match.p11);
        const c2 = getPlayerElo(playersCombined, match.p2);
        const c22 = getPlayerElo(playersCombined, match.p22);
        rateDouble(match.p1, pm1id, false, 1.0 - result, k, c11, c2, c22);
        rateDouble(match.p11, pm11id, false, 1.0 - result, k, c1, c2, c22);
        rateDouble(match.p2, pm2id, false, result, k, c22, c1, c11);
        rateDouble(match.p22, pm22id, false, result, k, c2, c1, c11);
      }
    }

    console.log('Storing ELO ratings...');

    // Store ELO separate ratings
    const insertEloSeparateStmt = this.db.prepare(
      'INSERT INTO elo_separate (played_match_id, rating, change) VALUES (?, ?, ?)'
    );
    for (let i = 0; i < eloSeparate.pmIds.length; i++) {
      insertEloSeparateStmt.run(eloSeparate.pmIds[i], eloSeparate.ratings[i], eloSeparate.changes[i]);
    }

    // Store ELO combined ratings
    const insertEloCombinedStmt = this.db.prepare(
      'INSERT INTO elo_combined (played_match_id, rating, change) VALUES (?, ?, ?)'
    );
    for (let i = 0; i < eloCombined.pmIds.length; i++) {
      insertEloCombinedStmt.run(eloCombined.pmIds[i], eloCombined.ratings[i], eloCombined.changes[i]);
    }

    // Store current ELO ratings
    const insertEloCurrentStmt = this.db.prepare(
      'INSERT INTO elo_current (player_id, single, double, combined) VALUES (?, ?, ?, ?)'
    );
    for (const player of allPlayers) {
      const singleRating = playersSingle.get(player.id)?.abs() || 1000;
      const doubleRating = playersDouble.get(player.id)?.abs() || 1000;
      const combinedRating = playersCombined.get(player.id)?.abs() || 1000;
      insertEloCurrentStmt.run(player.id, singleRating, doubleRating, combinedRating);
    }

    // Store player vs player stats
    const insertPvpStmt = this.db.prepare(`
      INSERT INTO player_vs_player_stats (
        player_id, other_id, single_wins, single_draws, single_losses,
        double_wins, double_draws, double_losses, partner_wins, partner_draws, partner_losses,
        combined_delta, double_delta, single_delta, partner_combined_delta, partner_double_delta
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const [playerId, opponents] of playerVsPlayer) {
      for (const [otherId, stats] of opponents) {
        insertPvpStmt.run(
          playerId, otherId,
          stats.singleWins, stats.singleDraws, stats.singleLosses,
          stats.doubleWins, stats.doubleDraws, stats.doubleLosses,
          stats.partnerWins, stats.partnerDraws, stats.partnerLosses,
          Math.round(stats.combinedDiff), Math.round(stats.doubleDiff), Math.round(stats.singleDiff),
          Math.round(stats.partnerCombinedDiff), Math.round(stats.partnerDoubleDiff)
        );
      }
    }

    console.log('ELO recomputation completed successfully');
  }

  close() {
    this.db.close();
  }
}
