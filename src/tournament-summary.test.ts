import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { TournamentSummaryGenerator, generateTournamentSummary, generateTournamentReport } from './tournament-summary';
import { CompetitionType } from '@/types/database';
import Database from 'better-sqlite3';
import fs from 'fs';

// Test-Datenbank für die Tests
const TEST_DB_PATH = '/tmp/test-tournament-summary.db';

describe('TournamentSummaryGenerator', () => {
  let generator: TournamentSummaryGenerator;
  let testCompetitionId: number;

  beforeAll(() => {
    // Erstelle eine Test-Datenbank mit Beispieldaten
    createTestDatabase();
    generator = new TournamentSummaryGenerator(TEST_DB_PATH);
    testCompetitionId = 1;
  });

  afterAll(() => {
    generator.close();
    // Räume Test-Datenbank auf
    if (fs.existsSync(TEST_DB_PATH)) {
      fs.unlinkSync(TEST_DB_PATH);
    }
  });

  describe('generateTournamentSummary', () => {
    it('sollte eine vollständige Turnier-Zusammenfassung generieren', () => {
      const summary = generator.generateTournamentSummary(testCompetitionId);
      
      expect(summary).not.toBeNull();
      expect(summary!.tournament.name).toBe('Test ITSF 500: Herren Einzel');
      expect(summary!.tournament.type).toBe(CompetitionType.Tournament);
      expect(summary!.totalPlayers).toBeGreaterThan(0);
      expect(summary!.totalMatches).toBeGreaterThan(0);
      expect(summary!.players).toHaveLength(summary!.totalPlayers);
      expect(summary!.dateFormatted).toContain('2024');
    });

    it('sollte Spieler nach ELO-Veränderung sortieren', () => {
      const summary = generator.generateTournamentSummary(testCompetitionId);
      
      expect(summary).not.toBeNull();
      expect(summary!.players.length).toBeGreaterThan(1);
      
      // Überprüfe, dass die Spieler nach ELO-Veränderung sortiert sind (absteigend)
      for (let i = 0; i < summary!.players.length - 1; i++) {
        expect(summary!.players[i].ratingChange).toBeGreaterThanOrEqual(
          summary!.players[i + 1].ratingChange
        );
      }
    });

    it('sollte den größten Gewinner und Verlierer korrekt identifizieren', () => {
      const summary = generator.generateTournamentSummary(testCompetitionId);
      
      expect(summary).not.toBeNull();
      
      if (summary!.biggestGainer) {
        expect(summary!.biggestGainer.ratingChange).toBeGreaterThan(0);
        expect(summary!.biggestGainer).toBe(summary!.players[0]);
      }
      
      if (summary!.biggestLoser) {
        expect(summary!.biggestLoser.ratingChange).toBeLessThan(0);
        expect(summary!.biggestLoser).toBe(summary!.players[summary!.players.length - 1]);
      }
    });

    it('sollte korrekte Spieler-Statistiken berechnen', () => {
      const summary = generator.generateTournamentSummary(testCompetitionId);
      
      expect(summary).not.toBeNull();
      
      summary!.players.forEach(player => {
        expect(player.player.id).toBeGreaterThan(0);
        expect(player.player.firstName).toBeTruthy();
        expect(player.player.lastName).toBeTruthy();
        expect(player.matchesPlayed).toBeGreaterThan(0);
        expect(player.matchesWon + player.matchesLost + player.matchesDrawn).toBe(player.matchesPlayed);
        expect(player.winRate).toBeGreaterThanOrEqual(0);
        expect(player.winRate).toBeLessThanOrEqual(100);
        expect(player.ratingChange).toBe(player.finalRating - player.initialRating);
      });
    });

    it('sollte null für nicht-existierende Turniere zurückgeben', () => {
      const summary = generator.generateTournamentSummary(99999);
      expect(summary).toBeNull();
    });
  });

  describe('generateTournamentReport', () => {
    it('sollte einen formatierten Report generieren', () => {
      const report = generator.generateTournamentReport(testCompetitionId);
      
      expect(report).toContain('TURNIER-ZUSAMMENFASSUNG');
      expect(report).toContain('Test ITSF 500: Herren Einzel');
      expect(report).toContain('TURNIER-STATISTIKEN');
      expect(report).toContain('ALLE TEILNEHMER');
      expect(report).toContain('Teilnehmer:');
      expect(report).toContain('Spiele gespielt:');
      expect(report).toContain('ELO:');
      expect(report).toContain('Bilanz:');
    });

    it('sollte größten Gewinner und Verlierer im Report anzeigen', () => {
      const report = generator.generateTournamentReport(testCompetitionId);
      
      // Prüfe, ob der Report Gewinner/Verlierer-Sektionen enthält (falls vorhanden)
      const hasGainer = report.includes('GRÖßTER GEWINNER');
      const hasLoser = report.includes('GRÖßTER VERLIERER');
      
      if (hasGainer) {
        expect(report).toContain('🚀 GRÖßTER GEWINNER');
      }
      
      if (hasLoser) {
        expect(report).toContain('📉 GRÖßTER VERLIERER');
      }
    });

    it('sollte Emojis für die Top 3 Plätze verwenden', () => {
      const report = generator.generateTournamentReport(testCompetitionId);
      
      expect(report).toContain('🥇'); // Gold
      expect(report).toContain('🥈'); // Silber
      expect(report).toContain('🥉'); // Bronze
    });

    it('sollte Fehlermeldung für nicht-existierende Turniere zurückgeben', () => {
      const report = generator.generateTournamentReport(99999);
      expect(report).toContain('nicht gefunden');
    });
  });

  describe('Hilfsfunktionen', () => {
    it('generateTournamentSummary Hilfsfunktion sollte funktionieren', () => {
      const summary = generateTournamentSummary(TEST_DB_PATH, testCompetitionId);
      expect(summary).not.toBeNull();
      expect(summary!.tournament.name).toBe('Test ITSF 500: Herren Einzel');
    });

    it('generateTournamentReport Hilfsfunktion sollte funktionieren', () => {
      const report = generateTournamentReport(TEST_DB_PATH, testCompetitionId);
      expect(report).toContain('TURNIER-ZUSAMMENFASSUNG');
      expect(report).toContain('Test ITSF 500: Herren Einzel');
    });
  });
});

// Hilfsfunktion zum Erstellen einer Test-Datenbank
function createTestDatabase() {
  const db = new Database(TEST_DB_PATH);
  
  // Erstelle Tabellen
  db.exec(`
    CREATE TABLE competitions (
      id INTEGER PRIMARY KEY,
      tfvbId INTEGER NOT NULL,
      type INTEGER,
      name TEXT,
      year INTEGER,
      month INTEGER,
      day INTEGER,
      unixTimestamp INTEGER
    );
    
    CREATE TABLE players (
      id INTEGER PRIMARY KEY,
      firstName TEXT NOT NULL,
      lastName TEXT NOT NULL
    );
    
    CREATE TABLE matches (
      id INTEGER PRIMARY KEY,
      competition_id INTEGER NOT NULL,
      position INTEGER,
      type INTEGER,
      score1 INTEGER,
      score2 INTEGER,
      p1 INTEGER NOT NULL,
      p2 INTEGER NOT NULL,
      p11 INTEGER NOT NULL,
      p22 INTEGER NOT NULL
    );
    
    CREATE TABLE played_matches (
      id INTEGER PRIMARY KEY,
      player_id INTEGER NOT NULL,
      match_id INTEGER
    );
    
    CREATE TABLE elo_combined (
      played_match_id INTEGER PRIMARY KEY,
      rating INTEGER NOT NULL,
      change INTEGER NOT NULL
    );
    
    CREATE TABLE elo_separate (
      played_match_id INTEGER PRIMARY KEY,
      rating INTEGER NOT NULL,
      change INTEGER NOT NULL
    );
  `);
  
  // Füge Test-Daten ein
  
  // Turnier
  db.prepare(`
    INSERT INTO competitions (id, tfvbId, type, name, year, month, day, unixTimestamp)
    VALUES (1, 1000, 3, 'Test ITSF 500: Herren Einzel', 2024, 5, 19, 1716069600)
  `).run();
  
  // Spieler
  const players = [
    [1, 'Max', 'Mustermann'],
    [2, 'Anna', 'Schmidt'],
    [3, 'Tom', 'Weber'],
    [4, 'Lisa', 'Müller']
  ];
  
  players.forEach(player => {
    db.prepare('INSERT INTO players (id, firstName, lastName) VALUES (?, ?, ?)').run(...player);
  });
  
  // Matches und ELO-Daten
  const matches = [
    { id: 1, p1: 1, p2: 2, score1: 2, score2: 0, position: 1 },
    { id: 2, p1: 3, p2: 4, score1: 2, score2: 1, position: 2 },
    { id: 3, p1: 1, p2: 3, score1: 1, score2: 2, position: 3 },
    { id: 4, p1: 2, p2: 4, score1: 2, score2: 0, position: 4 }
  ];
  
  matches.forEach(match => {
    db.prepare(`
      INSERT INTO matches (id, competition_id, position, type, score1, score2, p1, p2, p11, p22)
      VALUES (?, 1, ?, 1, ?, ?, ?, ?, 0, 0)
    `).run(match.id, match.position, match.score1, match.score2, match.p1, match.p2);
    
    // Played matches für beide Spieler
    db.prepare('INSERT INTO played_matches (id, player_id, match_id) VALUES (?, ?, ?)').run(match.id * 2 - 1, match.p1, match.id);
    db.prepare('INSERT INTO played_matches (id, player_id, match_id) VALUES (?, ?, ?)').run(match.id * 2, match.p2, match.id);
    
    // ELO-Daten (simuliert)
    const baseRating = 1500;
    const ratingChange1 = match.score1 > match.score2 ? 25 : -25;
    const ratingChange2 = match.score2 > match.score1 ? 25 : -25;
    
    db.prepare('INSERT INTO elo_combined (played_match_id, rating, change) VALUES (?, ?, ?)').run(
      match.id * 2 - 1, baseRating + ratingChange1, ratingChange1
    );
    db.prepare('INSERT INTO elo_combined (played_match_id, rating, change) VALUES (?, ?, ?)').run(
      match.id * 2, baseRating + ratingChange2, ratingChange2
    );
  });
  
  db.close();
}