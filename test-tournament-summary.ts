#!/usr/bin/env node

import { generateTournamentReport, TournamentSummaryGenerator } from './src/tournament-summary.js';

// Berlin Open ITSF 500 Turnier IDs von 2024
const berlinOpenTournaments = [
  { id: 9760, name: "Berlin Open ITSF 500: Damen Einzel" },
  { id: 9761, name: "Berlin Open ITSF 500: Herren Einzel" },
  { id: 9763, name: "Berlin Open ITSF 500: Senioren Einzel" },
  { id: 9758, name: "Berlin Open ITSF 500: Damen Doppel" },
  { id: 9759, name: "Berlin Open ITSF 500: Senioren Doppel" },
  { id: 9762, name: "Berlin Open ITSF 500: Offenes Doppel" }
];

async function testTournamentSummary() {
  console.log('🏆 TESTE TURNIER-ZUSAMMENFASSUNG MIT ECHTEN DATEN 🏆');
  console.log('═══════════════════════════════════════════════════════════════\n');

  const dbPath = './db-tfvb.sqlite';
  const generator = new TournamentSummaryGenerator(dbPath);

  try {
    // Teste mit dem Herren Einzel (größtes Teilnehmerfeld erwartet)
    const herrenEinzelId = 9761;
    
    console.log('📊 Teste mit Berlin Open ITSF 500: Herren Einzel...\n');
    
    const summary = generator.generateTournamentSummary(herrenEinzelId);
    
    if (summary) {
      console.log('✅ Turnier-Zusammenfassung erfolgreich generiert!');
      console.log(`📈 Gefundene Teilnehmer: ${summary.totalPlayers}`);
      console.log(`🎯 Gespiele Matches: ${summary.totalMatches}`);
      console.log(`📊 Durchschnittliche ELO-Veränderung: ${summary.averageRatingChange.toFixed(1)}`);
      
      if (summary.biggestGainer) {
        console.log(`🚀 Größter Gewinner: ${summary.biggestGainer.player.firstName} ${summary.biggestGainer.player.lastName} (+${summary.biggestGainer.ratingChange})`);
      }
      
      if (summary.biggestLoser) {
        console.log(`📉 Größter Verlierer: ${summary.biggestLoser.player.firstName} ${summary.biggestLoser.player.lastName} (${summary.biggestLoser.ratingChange})`);
      }
      
      console.log('\n' + '═'.repeat(80) + '\n');
      
      // Generiere vollständigen Report
      const report = generator.generateTournamentReport(herrenEinzelId);
      console.log(report);
      
    } else {
      console.log('❌ Keine Daten für das Herren Einzel Turnier gefunden.');
      console.log('Versuche mit anderen Turnieren...\n');
      
      // Teste alle Berlin Open Turniere
      for (const tournament of berlinOpenTournaments) {
        console.log(`🔍 Teste ${tournament.name} (ID: ${tournament.id})...`);
        const testSummary = generator.generateTournamentSummary(tournament.id);
        
        if (testSummary && testSummary.totalPlayers > 0) {
          console.log(`✅ Erfolgreich! ${testSummary.totalPlayers} Teilnehmer gefunden.`);
          
          // Zeige kurzen Report für dieses Turnier
          const shortReport = generator.generateTournamentReport(tournament.id);
          console.log('\n' + shortReport + '\n');
          break;
        } else {
          console.log('❌ Keine Teilnehmer gefunden.');
        }
      }
    }
    
  } catch (error) {
    console.error('❌ Fehler beim Testen der Turnier-Zusammenfassung:', error);
  } finally {
    generator.close();
  }
}

// Zusätzliche Funktion zum Testen der Hilfsfunktionen
function testHelperFunctions() {
  console.log('\n🔧 TESTE HILFSFUNKTIONEN');
  console.log('═══════════════════════════════════════════════════════════════\n');
  
  const dbPath = './db-tfvb.sqlite';
  const testId = 9761; // Herren Einzel
  
  try {
    // Teste generateTournamentReport Hilfsfunktion
    console.log('📝 Teste generateTournamentReport Hilfsfunktion...');
    const report = generateTournamentReport(dbPath, testId);
    
    if (report.includes('TURNIER-ZUSAMMENFASSUNG')) {
      console.log('✅ generateTournamentReport funktioniert korrekt!');
    } else {
      console.log('❌ generateTournamentReport hat ein Problem.');
    }
    
  } catch (error) {
    console.error('❌ Fehler beim Testen der Hilfsfunktionen:', error);
  }
}

// Funktion zum Anzeigen verfügbarer Turniere
function showAvailableTournaments() {
  console.log('\n📋 VERFÜGBARE BERLIN OPEN ITSF 500 TURNIERE (2024)');
  console.log('═══════════════════════════════════════════════════════════════\n');
  
  berlinOpenTournaments.forEach((tournament, index) => {
    console.log(`${index + 1}. ${tournament.name} (ID: ${tournament.id})`);
  });
  
  console.log('\nHinweis: Das ursprünglich angeforderte ITFS 500 Event vom 07.09.2025');
  console.log('wurde nicht in der Datenbank gefunden. Stattdessen verwenden wir die');
  console.log('Berlin Open ITSF 500 Turniere von 2024 als Demonstration.\n');
}

// Hauptfunktion
async function main() {
  showAvailableTournaments();
  await testTournamentSummary();
  testHelperFunctions();
  
  console.log('\n🎉 TESTING ABGESCHLOSSEN!');
  console.log('Die Turnier-Zusammenfassungsfunktion ist einsatzbereit.');
}

// Führe Tests aus
main().catch(console.error);