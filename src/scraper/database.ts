import Database from 'better-sqlite3';
import { CompetitionType, MatchType } from '@/types/database.js';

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

  // TODO: Implement recompute() method - this is complex and would need the rating algorithm
  recompute() {
    console.log('ELO recomputation not yet implemented in TypeScript version');
  }

  close() {
    this.db.close();
  }
}
