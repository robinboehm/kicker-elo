import { ScraperDatabase } from './src/scraper/database.js';
import { CompetitionType } from './src/types/database.js';

// Erstelle eine kleine Test-Datenbank
const db = new ScraperDatabase('./test-small.sqlite', 18, 24);

console.log('Creating small test database...');

// Füge Test-Spieler hinzu
db.addPlayer(1, 'Alice', 'Test');
db.addPlayer(2, 'Bob', 'Test');
db.addPlayer(3, 'Charlie', 'Test');
db.addPlayer(4, 'David', 'Test');

// Füge Test-Competition hinzu
const competitionId = db.addCompetition(999, CompetitionType.Tournament, 'Test Tournament', new Date());

// Füge ein paar Test-Matches hinzu
console.log('Adding test matches...');
db.addSingleMatch(competitionId, 1, 6, 4, 1, 2); // Alice beats Bob 6:4
db.addSingleMatch(competitionId, 2, 3, 6, 1, 3); // Charlie beats Alice 6:3
db.addDoubleMatch(competitionId, 3, 6, 2, 1, 2, 3, 4); // Alice/Bob beat Charlie/David 6:2

console.log('Starting ELO recomputation...');
db.recompute();

// Überprüfe die Ergebnisse
console.log('\nResults:');
const players = [1, 2, 3, 4];
for (const playerId of players) {
  const elo = db.db.prepare('SELECT * FROM elo_current WHERE player_id = ?').get(playerId) as any;
  const playedMatches = db.db.prepare('SELECT COUNT(*) as count FROM played_matches WHERE player_id = ?').get(playerId) as { count: number };
  
  console.log(`Player ${playerId}: Combined=${Math.round(elo?.combined || 0)}, Single=${Math.round(elo?.single || 0)}, Double=${Math.round(elo?.double || 0)}, Matches=${playedMatches.count}`);
}

db.close();
console.log('Test completed successfully!');




