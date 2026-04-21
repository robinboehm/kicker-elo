#!/usr/bin/env node

/**
 * Beispiel-Script zur Verwendung der Turnier-Zusammenfassungsfunktion
 * 
 * Dieses Script zeigt, wie die TournamentSummaryGenerator Klasse verwendet wird,
 * um eine vollständige Zusammenfassung eines Turniers mit ELO-Veränderungen
 * aller Teilnehmer zu erstellen.
 */

import { TournamentSummaryGenerator, generateTournamentReport } from './src/tournament-summary.js';

async function beispielVerwendung() {
  console.log('🏆 BEISPIEL: TURNIER-ZUSAMMENFASSUNG GENERIEREN');
  console.log('═══════════════════════════════════════════════════════════════\n');

  // Pfad zur Datenbank
  const dbPath = './db-tfvb.sqlite';
  
  // Berlin Open ITSF 500: Herren Einzel (ID: 9761) als Beispiel
  const turnierID = 9761;

  console.log('📋 METHODE 1: Verwendung der TournamentSummaryGenerator Klasse\n');

  // Erstelle Generator-Instanz
  const generator = new TournamentSummaryGenerator(dbPath);

  try {
    // Generiere strukturierte Zusammenfassung
    const summary = generator.generateTournamentSummary(turnierID);
    
    if (summary) {
      console.log('✅ Turnier-Zusammenfassung erfolgreich generiert!');
      console.log(`📊 Turnier: ${summary.tournament.name}`);
      console.log(`📅 Datum: ${summary.dateFormatted}`);
      console.log(`👥 Teilnehmer: ${summary.totalPlayers}`);
      console.log(`🎯 Matches: ${summary.totalMatches}`);
      console.log(`📈 Durchschnittliche ELO-Änderung: ${summary.averageRatingChange.toFixed(1)}\n`);
      
      // Zeige Top 5 Gewinner
      console.log('🏆 TOP 5 GEWINNER:');
      summary.players
        .filter(p => p.ratingChange > 0)
        .slice(0, 5)
        .forEach((player, index) => {
          console.log(`${index + 1}. ${player.player.firstName} ${player.player.lastName}: +${player.ratingChange} ELO`);
        });
      
      console.log('\n📉 TOP 5 VERLIERER:');
      summary.players
        .filter(p => p.ratingChange < 0)
        .slice(-5)
        .reverse()
        .forEach((player, index) => {
          console.log(`${index + 1}. ${player.player.firstName} ${player.player.lastName}: ${player.ratingChange} ELO`);
        });
    } else {
      console.log('❌ Turnier nicht gefunden!');
    }
  } finally {
    generator.close();
  }

  console.log('\n' + '═'.repeat(80) + '\n');
  console.log('📋 METHODE 2: Verwendung der Hilfsfunktion für vollständigen Report\n');

  // Einfachere Verwendung mit Hilfsfunktion
  const vollständigerReport = generateTournamentReport(dbPath, turnierID);
  console.log(vollständigerReport);
}

// Zusätzliche Funktion zum Vergleichen mehrerer Turniere
async function vergleicheMehrereITSFTurniere() {
  console.log('\n🔍 VERGLEICH: ALLE BERLIN OPEN ITSF 500 TURNIERE (2024)');
  console.log('═══════════════════════════════════════════════════════════════\n');

  const dbPath = './db-tfvb.sqlite';
  const generator = new TournamentSummaryGenerator(dbPath);
  
  // Alle Berlin Open ITSF 500 Turnier-IDs
  const turniere = [
    { id: 9760, name: "Damen Einzel" },
    { id: 9761, name: "Herren Einzel" },
    { id: 9763, name: "Senioren Einzel" },
    { id: 9758, name: "Damen Doppel" },
    { id: 9759, name: "Senioren Doppel" },
    { id: 9762, name: "Offenes Doppel" }
  ];

  const vergleichsTabelle: any[] = [];

  try {
    for (const turnier of turniere) {
      const summary = generator.generateTournamentSummary(turnier.id);
      
      if (summary && summary.totalPlayers > 0) {
        vergleichsTabelle.push({
          name: turnier.name,
          teilnehmer: summary.totalPlayers,
          matches: summary.totalMatches,
          avgEloChange: summary.averageRatingChange.toFixed(1),
          biggestGain: summary.biggestGainer ? summary.biggestGainer.ratingChange : 0,
          biggestLoss: summary.biggestLoser ? summary.biggestLoser.ratingChange : 0
        });
      }
    }
  } finally {
    generator.close();
  }

  // Zeige Vergleichstabelle
  console.log('📊 TURNIER-VERGLEICH:');
  console.log('┌─────────────────────┬────────────┬─────────┬──────────┬──────────┬──────────┐');
  console.log('│ Turnier             │ Teilnehmer │ Matches │ Ø ELO Δ  │ Max Gain │ Max Loss │');
  console.log('├─────────────────────┼────────────┼─────────┼──────────┼──────────┼──────────┤');
  
  vergleichsTabelle.forEach(turnier => {
    const name = turnier.name.padEnd(19);
    const teilnehmer = turnier.teilnehmer.toString().padStart(10);
    const matches = turnier.matches.toString().padStart(7);
    const avgChange = turnier.avgEloChange.padStart(8);
    const maxGain = `+${turnier.biggestGain}`.padStart(8);
    const maxLoss = turnier.biggestLoss.toString().padStart(8);
    
    console.log(`│ ${name} │ ${teilnehmer} │ ${matches} │ ${avgChange} │ ${maxGain} │ ${maxLoss} │`);
  });
  
  console.log('└─────────────────────┴────────────┴─────────┴──────────┴──────────┴──────────┘');
}

// Hauptfunktion
async function main() {
  await beispielVerwendung();
  await vergleicheMehrereITSFTurniere();
  
  console.log('\n💡 HINWEISE ZUR VERWENDUNG:');
  console.log('• Verwenden Sie TournamentSummaryGenerator für strukturierte Daten');
  console.log('• Verwenden Sie generateTournamentReport() für formatierte Textausgabe');
  console.log('• Vergessen Sie nicht, generator.close() aufzurufen');
  console.log('• Die Hilfsfunktionen schließen die Datenbankverbindung automatisch');
}

// Führe Beispiel aus
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(console.error);
}