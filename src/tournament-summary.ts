import Database from 'better-sqlite3';
import type { Player, Competition, CompetitionType } from '@/types/database';

export interface TournamentPlayer {
  player: Player;
  initialRating: number;
  finalRating: number;
  ratingChange: number;
  matchesPlayed: number;
  matchesWon: number;
  matchesLost: number;
  matchesDrawn: number;
  winRate: number;
}

export interface TournamentSummary {
  tournament: Competition;
  players: TournamentPlayer[];
  totalMatches: number;
  totalPlayers: number;
  averageRatingChange: number;
  biggestGainer: TournamentPlayer | null;
  biggestLoser: TournamentPlayer | null;
  dateFormatted: string;
}

export class TournamentSummaryGenerator {
  private db: Database.Database;

  constructor(dbPath: string) {
    this.db = new Database(dbPath, { readonly: true });
  }

  /**
   * Generiert eine vollständige Turnier-Zusammenfassung mit ELO-Veränderungen aller Spieler
   * @param competitionId Die ID des Turniers
   * @returns TournamentSummary mit allen Spielern und deren ELO-Veränderungen
   */
  generateTournamentSummary(competitionId: number): TournamentSummary | null {
    // Lade Turnier-Informationen
    const tournament = this.getTournament(competitionId);
    if (!tournament) {
      return null;
    }

    // Lade alle Spieler, die am Turnier teilgenommen haben
    const players = this.getTournamentPlayers(competitionId);
    
    // Berechne Statistiken für jeden Spieler
    const tournamentPlayers = players.map(player => 
      this.calculatePlayerStats(player.id, competitionId)
    ).filter(p => p !== null) as TournamentPlayer[];

    // Sortiere Spieler nach ELO-Veränderung (größte Gewinner zuerst)
    tournamentPlayers.sort((a, b) => b.ratingChange - a.ratingChange);

    // Berechne Turnier-Statistiken
    const totalMatches = this.getTotalMatches(competitionId);
    const totalPlayers = tournamentPlayers.length;
    const averageRatingChange = totalPlayers > 0 
      ? tournamentPlayers.reduce((sum, p) => sum + p.ratingChange, 0) / totalPlayers 
      : 0;

    const biggestGainer = tournamentPlayers.length > 0 && tournamentPlayers[0].ratingChange > 0 
      ? tournamentPlayers[0] 
      : null;
    
    const biggestLoser = tournamentPlayers.length > 0 && tournamentPlayers[tournamentPlayers.length - 1].ratingChange < 0
      ? tournamentPlayers[tournamentPlayers.length - 1]
      : null;

    return {
      tournament,
      players: tournamentPlayers,
      totalMatches,
      totalPlayers,
      averageRatingChange,
      biggestGainer,
      biggestLoser,
      dateFormatted: this.formatTournamentDate(tournament)
    };
  }

  /**
   * Generiert eine formatierte Textausgabe der Turnier-Zusammenfassung
   */
  generateTournamentReport(competitionId: number): string {
    const summary = this.generateTournamentSummary(competitionId);
    if (!summary) {
      return `Turnier mit ID ${competitionId} nicht gefunden.`;
    }

    let report = `
🏆 TURNIER-ZUSAMMENFASSUNG 🏆
═══════════════════════════════════════════════════════════════

Turnier: ${summary.tournament.name}
Datum: ${summary.dateFormatted}
Typ: ${this.getCompetitionTypeString(summary.tournament.type)}

📊 TURNIER-STATISTIKEN:
• Teilnehmer: ${summary.totalPlayers} Spieler
• Spiele gespielt: ${summary.totalMatches}
• Durchschnittliche ELO-Veränderung: ${summary.averageRatingChange.toFixed(1)} Punkte

`;

    if (summary.biggestGainer) {
      report += `🚀 GRÖßTER GEWINNER:
${summary.biggestGainer.player.firstName} ${summary.biggestGainer.player.lastName}
ELO: ${summary.biggestGainer.initialRating} → ${summary.biggestGainer.finalRating} (+${summary.biggestGainer.ratingChange})
Bilanz: ${summary.biggestGainer.matchesWon}W/${summary.biggestGainer.matchesLost}L/${summary.biggestGainer.matchesDrawn}D (${summary.biggestGainer.winRate.toFixed(1)}% Siegrate)

`;
    }

    if (summary.biggestLoser) {
      report += `📉 GRÖßTER VERLIERER:
${summary.biggestLoser.player.firstName} ${summary.biggestLoser.player.lastName}
ELO: ${summary.biggestLoser.initialRating} → ${summary.biggestLoser.finalRating} (${summary.biggestLoser.ratingChange})
Bilanz: ${summary.biggestLoser.matchesWon}W/${summary.biggestLoser.matchesLost}L/${summary.biggestLoser.matchesDrawn}D (${summary.biggestLoser.winRate.toFixed(1)}% Siegrate)

`;
    }

    report += `📋 ALLE TEILNEHMER (sortiert nach ELO-Veränderung):
═══════════════════════════════════════════════════════════════
`;

    summary.players.forEach((player, index) => {
      const changeSymbol = player.ratingChange > 0 ? '+' : '';
      const rankEmoji = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : '  ';
      
      report += `${rankEmoji} ${(index + 1).toString().padStart(2)}. ${player.player.firstName} ${player.player.lastName}
    ELO: ${player.initialRating} → ${player.finalRating} (${changeSymbol}${player.ratingChange})
    Spiele: ${player.matchesPlayed} | Bilanz: ${player.matchesWon}W/${player.matchesLost}L/${player.matchesDrawn}D | Siegrate: ${player.winRate.toFixed(1)}%

`;
    });

    report += `═══════════════════════════════════════════════════════════════
Generiert am: ${new Date().toLocaleString('de-DE')}
`;

    return report;
  }

  private getTournament(competitionId: number): Competition | null {
    const stmt = this.db.prepare('SELECT * FROM competitions WHERE id = ?');
    return stmt.get(competitionId) as Competition | null;
  }

  private getTournamentPlayers(competitionId: number): Player[] {
    const stmt = this.db.prepare(`
      SELECT DISTINCT p.id, p.firstName, p.lastName
      FROM players p
      JOIN played_matches pm ON p.id = pm.player_id
      JOIN matches m ON pm.match_id = m.id
      WHERE m.competition_id = ?
      ORDER BY p.lastName, p.firstName
    `);
    return stmt.all(competitionId) as Player[];
  }

  private calculatePlayerStats(playerId: number, competitionId: number): TournamentPlayer | null {
    // Lade Spieler-Informationen
    const player = this.db.prepare('SELECT * FROM players WHERE id = ?').get(playerId) as Player | null;
    if (!player) return null;

    // Lade alle gespielten Matches des Spielers in diesem Turnier
    const matches = this.db.prepare(`
      SELECT 
        m.*,
        pm.id as played_match_id
      FROM matches m
      JOIN played_matches pm ON m.id = pm.match_id
      WHERE pm.player_id = ? AND m.competition_id = ?
      ORDER BY m.position ASC
    `).all(playerId, competitionId);

    if (matches.length === 0) return null;

    // Berechne Match-Statistiken
    let matchesWon = 0;
    let matchesLost = 0;
    let matchesDrawn = 0;

    matches.forEach((match: any) => {
      const isPlayer1Side = match.p1 === playerId || match.p11 === playerId;
      const isPlayer2Side = match.p2 === playerId || match.p22 === playerId;
      
      if (match.score1 > match.score2) {
        if (isPlayer1Side) matchesWon++;
        else if (isPlayer2Side) matchesLost++;
      } else if (match.score2 > match.score1) {
        if (isPlayer2Side) matchesWon++;
        else if (isPlayer1Side) matchesLost++;
      } else {
        matchesDrawn++;
      }
    });

    // Lade ELO-Veränderungen
    const firstMatch = matches[0];
    const lastMatch = matches[matches.length - 1];

    // Versuche Combined ELO zu laden, falls nicht verfügbar dann Separate ELO
    let initialRating = 1500; // Fallback-Wert
    let finalRating = 1500;   // Fallback-Wert

    // Lade initiale ELO (vor dem ersten Match)
    const initialElo = this.db.prepare(`
      SELECT rating FROM elo_combined WHERE played_match_id = ?
    `).get(firstMatch.played_match_id) as { rating: number } | undefined;

    if (initialElo) {
      const firstChange = this.db.prepare(`
        SELECT change FROM elo_combined WHERE played_match_id = ?
      `).get(firstMatch.played_match_id) as { change: number } | undefined;
      
      initialRating = initialElo.rating - (firstChange?.change || 0);
      finalRating = initialElo.rating;
    } else {
      // Fallback zu Separate ELO
      const initialEloSep = this.db.prepare(`
        SELECT rating FROM elo_separate WHERE played_match_id = ?
      `).get(firstMatch.played_match_id) as { rating: number } | undefined;
      
      if (initialEloSep) {
        const firstChangeSep = this.db.prepare(`
          SELECT change FROM elo_separate WHERE played_match_id = ?
        `).get(firstMatch.played_match_id) as { change: number } | undefined;
        
        initialRating = initialEloSep.rating - (firstChangeSep?.change || 0);
        finalRating = initialEloSep.rating;
      }
    }

    // Lade finale ELO (nach dem letzten Match)
    if (lastMatch.played_match_id !== firstMatch.played_match_id) {
      const finalElo = this.db.prepare(`
        SELECT rating FROM elo_combined WHERE played_match_id = ?
      `).get(lastMatch.played_match_id) as { rating: number } | undefined;

      if (finalElo) {
        finalRating = finalElo.rating;
      } else {
        const finalEloSep = this.db.prepare(`
          SELECT rating FROM elo_separate WHERE played_match_id = ?
        `).get(lastMatch.played_match_id) as { rating: number } | undefined;
        
        if (finalEloSep) {
          finalRating = finalEloSep.rating;
        }
      }
    }

    const ratingChange = finalRating - initialRating;
    const winRate = matches.length > 0 ? (matchesWon / matches.length) * 100 : 0;

    return {
      player,
      initialRating: Math.round(initialRating),
      finalRating: Math.round(finalRating),
      ratingChange: Math.round(ratingChange),
      matchesPlayed: matches.length,
      matchesWon,
      matchesLost,
      matchesDrawn,
      winRate
    };
  }

  private getTotalMatches(competitionId: number): number {
    const stmt = this.db.prepare('SELECT COUNT(*) as count FROM matches WHERE competition_id = ?');
    const result = stmt.get(competitionId) as { count: number };
    return result.count;
  }

  private formatTournamentDate(tournament: Competition): string {
    if (!tournament.year || !tournament.month || !tournament.day) {
      return 'Datum unbekannt';
    }
    
    const date = new Date(tournament.year, tournament.month - 1, tournament.day);
    return date.toLocaleDateString('de-DE', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  }

  private getCompetitionTypeString(type: number): string {
    switch (type) {
      case 1: // CompetitionType.League
        return 'Liga';
      case 2: // CompetitionType.Cup
        return 'Pokal';
      case 3: // CompetitionType.Tournament
        return 'Turnier';
      default:
        return 'Unbekannt';
    }
  }

  close() {
    this.db.close();
  }
}

/**
 * Hilfsfunktion zum schnellen Generieren einer Turnier-Zusammenfassung
 */
export function generateTournamentSummary(dbPath: string, competitionId: number): TournamentSummary | null {
  const generator = new TournamentSummaryGenerator(dbPath);
  try {
    return generator.generateTournamentSummary(competitionId);
  } finally {
    generator.close();
  }
}

/**
 * Hilfsfunktion zum schnellen Generieren eines Turnier-Reports
 */
export function generateTournamentReport(dbPath: string, competitionId: number): string {
  const generator = new TournamentSummaryGenerator(dbPath);
  try {
    return generator.generateTournamentReport(competitionId);
  } finally {
    generator.close();
  }
}