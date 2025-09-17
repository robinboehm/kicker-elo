# Turnier-Zusammenfassung Generator

Eine TypeScript-Funktion zur Generierung detaillierter Turnier-Zusammenfassungen mit ELO-Veränderungen aller Teilnehmer.

## 📋 Funktionen

- **Vollständige Turnier-Analyse**: Alle Teilnehmer mit ELO-Veränderungen
- **Detaillierte Statistiken**: Siege, Niederlagen, Unentschieden, Siegrate
- **Formatierte Ausgabe**: Schöne, lesbare Reports mit Emojis und Tabellen
- **Ranking-System**: Sortierung nach ELO-Veränderung mit Medaillen-Emojis
- **Flexible API**: Sowohl Klassen- als auch Funktions-basierte Verwendung

## 🚀 Verwendung

### Methode 1: TournamentSummaryGenerator Klasse

```typescript
import { TournamentSummaryGenerator } from './src/tournament-summary.js';

const generator = new TournamentSummaryGenerator('./db-tfvb.sqlite');

try {
  // Strukturierte Daten erhalten
  const summary = generator.generateTournamentSummary(turnierID);
  
  if (summary) {
    console.log(`Turnier: ${summary.tournament.name}`);
    console.log(`Teilnehmer: ${summary.totalPlayers}`);
    console.log(`Größter Gewinner: ${summary.biggestGainer?.player.firstName} ${summary.biggestGainer?.player.lastName} (+${summary.biggestGainer?.ratingChange})`);
    
    // Alle Spieler durchgehen
    summary.players.forEach(player => {
      console.log(`${player.player.firstName} ${player.player.lastName}: ${player.ratingChange > 0 ? '+' : ''}${player.ratingChange}`);
    });
  }
} finally {
  generator.close(); // Wichtig: Datenbankverbindung schließen
}
```

### Methode 2: Einfache Hilfsfunktionen

```typescript
import { generateTournamentReport } from './src/tournament-summary.js';

// Vollständigen formatierten Report generieren
const report = generateTournamentReport('./db-tfvb.sqlite', turnierID);
console.log(report);
```

## 📊 Ausgabe-Beispiel

```
🏆 TURNIER-ZUSAMMENFASSUNG 🏆
═══════════════════════════════════════════════════════════════

Turnier: Berlin Open ITSF 500: Herren Einzel
Datum: Sonntag, 19. Mai 2024
Typ: Turnier

📊 TURNIER-STATISTIKEN:
• Teilnehmer: 42 Spieler
• Spiele gespielt: 59
• Durchschnittliche ELO-Veränderung: -1.2 Punkte

🚀 GRÖßTER GEWINNER:
Heinrich Dependahl
ELO: 1243 → 1277 (+34)
Bilanz: 3W/0L/0D (100.0% Siegrate)

📉 GRÖßTER VERLIERER:
Pascal Frank
ELO: 1347 → 1301 (-46)
Bilanz: 1W/3L/0D (25.0% Siegrate)

📋 ALLE TEILNEHMER (sortiert nach ELO-Veränderung):
═══════════════════════════════════════════════════════════════
🥇  1. Heinrich Dependahl
    ELO: 1243 → 1277 (+34)
    Spiele: 3 | Bilanz: 3W/0L/0D | Siegrate: 100.0%

🥈  2. Moritz Haass
    ELO: 1043 → 1077 (+34)
    Spiele: 4 | Bilanz: 1W/3L/0D | Siegrate: 25.0%

🥉  3. Francois Reimer
    ELO: 1173 → 1204 (+31)
    Spiele: 3 | Bilanz: 3W/0L/0D | Siegrate: 100.0%
    
    ... (weitere Spieler)
```

## 🧪 Tests

Umfassende Test-Suite mit Jest:

```bash
# Tests ausführen
npm test

# Oder mit tsx
npx tsx src/tournament-summary.test.ts
```

## 📁 Dateien

- **`src/tournament-summary.ts`**: Hauptimplementierung
- **`src/tournament-summary.test.ts`**: Test-Suite
- **`test-tournament-summary.ts`**: Test mit echten Daten
- **`beispiel-turnier-zusammenfassung.ts`**: Verwendungsbeispiele

## 🎯 Getestete Turniere

Die Funktion wurde erfolgreich mit den **Berlin Open ITSF 500** Turnieren von 2024 getestet:

| Turnier | Teilnehmer | Matches | Ø ELO Δ | Max Gewinn | Max Verlust |
|---------|------------|---------|---------|------------|-------------|
| Damen Einzel | 10 | 10 | +3.8 | +27 | -11 |
| Herren Einzel | 42 | 59 | -1.2 | +34 | -46 |
| Senioren Einzel | 6 | 5 | -0.7 | +25 | -22 |
| Damen Doppel | 6 | 2 | -6.5 | +7 | -15 |
| Senioren Doppel | 4 | 1 | 0.0 | +13 | -13 |
| Offenes Doppel | 64 | 41 | +0.8 | +41 | -38 |

## 🔧 API-Referenz

### TournamentSummary Interface

```typescript
interface TournamentSummary {
  tournament: Competition;           // Turnier-Informationen
  players: TournamentPlayer[];       // Alle Teilnehmer mit Stats
  totalMatches: number;              // Gesamtanzahl Matches
  totalPlayers: number;              // Gesamtanzahl Teilnehmer
  averageRatingChange: number;       // Durchschnittliche ELO-Veränderung
  biggestGainer: TournamentPlayer | null;  // Größter Gewinner
  biggestLoser: TournamentPlayer | null;   // Größter Verlierer
  dateFormatted: string;             // Formatiertes Datum
}
```

### TournamentPlayer Interface

```typescript
interface TournamentPlayer {
  player: Player;                    // Spieler-Informationen
  initialRating: number;             // ELO vor dem Turnier
  finalRating: number;               // ELO nach dem Turnier
  ratingChange: number;              // ELO-Veränderung
  matchesPlayed: number;             // Anzahl gespielter Matches
  matchesWon: number;                // Anzahl Siege
  matchesLost: number;               // Anzahl Niederlagen
  matchesDrawn: number;              // Anzahl Unentschieden
  winRate: number;                   // Siegrate in Prozent
}
```

## 💡 Hinweise

- **Datenbankverbindung**: Vergessen Sie nicht, `generator.close()` aufzurufen
- **Hilfsfunktionen**: Schließen die Datenbankverbindung automatisch
- **ELO-Berechnung**: Verwendet Combined ELO, fallback auf Separate ELO
- **Sortierung**: Spieler werden nach ELO-Veränderung sortiert (absteigend)
- **Emojis**: 🥇🥈🥉 für die Top 3 Plätze

## 🎉 Beispiel ausführen

```bash
# Vollständiges Beispiel mit allen Berlin Open ITSF 500 Turnieren
npx tsx beispiel-turnier-zusammenfassung.ts

# Test mit echten Daten
npx tsx test-tournament-summary.ts
```

Die Funktion ist vollständig getestet und einsatzbereit für die Analyse von Kicker-Turnieren!