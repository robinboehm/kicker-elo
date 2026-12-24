# ELO-Berechnung

Die Berechnung (`src/scraper/elo-engine.ts`, `elo-rating.ts`) ist ein **bitgenauer Port**
von `legacy/scraper/database.cpp`. Die Werte sollen exakt denen von wheeland.de entsprechen.

- Startwert 1000, getrennt für Einzel, Doppel und kombiniert (Kombi).
- Reihenfolge: Spieltag (ohne Uhrzeit), dann Wettbewerbs-Id, dann Position im Spielbericht.
- Alle Spieler:innen eines Spiels werden mit den Werten **vor** dem Spiel gerechnet.
  Gespeichert wird je Spiel der Wert vor dem Spiel und die Änderung.
- Erwartung: 1 / (1 + 10^((Gegenseite − eigene) / 400)); im Doppel der Mittelwert des Teams.
- k = 18 (Liga), k = 24 (Turnier). Halber k-Faktor für Spiele auf Tore (Ergebnis ≥ 5,
  also ein Satz) und für Mini-Challenger.
- Ergebnis aus `score1`/`score2`: Sieg, Niederlage, gleich = Unentschieden (0,5).
- Arithmetik in 32-Bit-Float (`Math.fround`) wie in C++, Rundung wie Qt `qRound`.

## Prüfungen

- `npm run verify:elo -- <db>`: rechnet alles aus `matches` neu und vergleicht mit den
  gespeicherten Tabellen. Läuft in jedem Workflow nach dem Scrapen.
- CI: dieselbe Prüfung gegen `baseline/db-tfvb-cpp.sqlite` (Datenbank des C++-Scrapers,
  09.08.2025, 201.908 Spiele): `elo_current`, `elo_separate`, `elo_combined`,
  `played_matches`, `player_vs_player_stats` 100 % identisch.

Wer an der Berechnung etwas ändert, bricht die Parität mit dem Original. Das geht nur
nach Absprache und mit angepasster Baseline.
