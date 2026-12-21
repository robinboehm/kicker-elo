# Kicker Wrapped – Design

Stand: 20.12.2026 · Status: freigegeben und umgesetzt

## Warum

Wie Spotify Wrapped soll jede Berliner Kickerspielerin und jeder Kickerspieler einen persönlichen Jahresrückblick bekommen, den man teilen kann. Das macht elo.tfcb.de bekannter (Ablösung von wheeland.de/elo) und gibt der Szene etwas zum Zeigen und Vergleichen.

## Ziele

- Pro Person, die im Wrapped-Jahr mindestens ein Spiel hat, eine eigene Seite unter dem dauerhaften Link
  `https://elo.tfcb.de/players/<id>/wrapped/<jahr>`, z. B. `/players/7726/wrapped/2026` (für 2026: 586 Personen) – entschieden.
- `https://elo.tfcb.de/players/<id>/wrapped` leitet auf das aktuelle Wrapped-Jahr weiter (statische Weiterleitung per `<meta http-equiv="refresh">` plus `<link rel="canonical">`, da GitHub Pages keine Server-Weiterleitungen kann).
- Darstellung als **Story-Folien** (entschieden): bildschirmfüllende Karten, Tippen/Wischen zum Weiterblättern, gemacht fürs Handy, funktioniert auch am Desktop.
- Eine URL, die man teilen kann (Telegram, WhatsApp, Instagram-Story-Link).
- Wird im bestehenden nächtlichen Build mit erzeugt, ohne Server und ohne Datenbankänderung.

## Nicht-Ziele (jetzt)

- Keine Uhrzeiten (Tag ist wichtig, Uhrzeit nicht).
- Keine generierten Teil-Bilder (Open-Graph-Bild pro Person), kein Video.
- Keine Anbindung an den Telegram-Bot (kann später einen Link auf die Seite schicken).
- Keine Wrapped-Seiten für Jahre vor 2026. Spätere Jahre kommen dazu, bestehende Jahres-Links bleiben erhalten.

## Anti-Ziele

- Falsche oder widersprüchliche Zahlen gegenüber der Spielerseite. Alle Werte kommen aus denselben Tabellen (`competitions`, `matches`, `played_matches`).
- Bloßstellende Darstellung: Wer in einer Top-Statistik in der unteren Hälfte liegt, sieht keine "Top 87 %"-Aussage (siehe unten).
- Eine Seite, die auf dem Handy ruckelt oder lange lädt: Daten stehen fertig im HTML, keine Nachlade-Requests, kein großes Framework.

## Inhalt (Folien in dieser Reihenfolge)

Jahre = `WRAPPED_YEARS` (Liste, jetzt `[2026]`), das aktuelle Jahr = das letzte Element; die Umstellung auf 2027 erfolgt von Hand im Januar, wenn genug Spiele da sind. Die Zahlen eines Jahres aktualisieren sich mit jedem nächtlichen Build (auch durch spätere Nachträge); es gibt keinen eingefrorenen Stand. Gezählt werden alle Spiele (Liga und Turniere, Einzel und Doppel) mit Wettbewerbsdatum im Jahr. Ergebnis aus Sicht der Person: Sieg / Niederlage / Unentschieden nach `score1`/`score2` und Seite (Unentschieden gibt es, z. B. bei Doppeln).

1. **Intro** – "Dein Kicker-Jahr 2026, <Vorname>".
2. **Erste Male des Jahres** (je eine Folie oder eine Folie mit drei Karten, Builder entscheidet):
   - Erstes Spiel des Jahres
   - Erster Sieg des Jahres
   - Erste Niederlage des Jahres
   Ist ein Spiel zugleich erstes Spiel und erster Sieg (oder erste Niederlage), wird es nur einmal gezeigt. Liegen alle am selben Tag, steht das Datum einmal in der Überschrift.
   Je: Datum (Wochentag + Datum), Wettbewerb, Partner (bei Doppel), Gegner, Ergebnis. Bei Turnieren nur Sieg/Niederlage ohne Spielstand (gespeichert ist dort nur 1:0). "Erstes" = frühestes Wettbewerbsdatum, bei gleichem Tag die Reihenfolge der ELO-Berechnung (Wettbewerbs-id, dann Spielposition). Fehlt z. B. ein Sieg, entfällt die Karte.
3. **Meiste …** (2026):
   - Meiste Siege gegen (Person)
   - Meiste Niederlagen gegen (Person)
   - Am meisten gedoppelt mit (Person, Anzahl Doppel)
   - Am meisten gespielt gegen (Person, Anzahl Spiele)
   Gegner zählen pro Person: im Doppel zählen beide Gegner. Gleichstand: mehr gemeinsame Spiele, dann höhere ELO, dann Name. Namen verlinken auf die Spielerseite.
4. **Top-Statistiken** – "Damit bist du unter den Top X % Berlins", Vergleichsgruppe = alle im Jahr aktiven Personen:
   - ELO-Zuwachs im Jahr (ersetzt "Spiele insgesamt", Feedback 21.12.): nur Personen mit mind. 20 gewerteten Spielen im Jahr und mind. 20 davor
   - Spiele im Jahr
   - Gewonnene Spiele im Jahr
   Top X % = Rang / Anzahl aktiver Personen, wobei Rang = 1 + Anzahl Personen mit **strikt mehr** (bei Gleichstand bekommen alle den besten gemeinsamen Rang), auf ganze Prozent aufgerundet, mindestens 1 %. Ab schlechter als 50 % wird statt "Top X %" nur die Zahl mit einem freundlichen Satz gezeigt.
4a. **Dein ELO-Jahr** (Feedback 21.12.) – ELO am Jahresanfang → jetzt, Veränderung, bester und schlimmster Tag (Summe der ELO-Änderungen eines Tages, mit Wettbewerben und Tagesbilanz). Spiele ohne Wertung zählen hier nicht.
4b. **Most Improved** (Feedback 21.12.) – Top 5 der ELO-Zuwächse Berlins im Jahr (gleiche Mindestspielzahl) und der eigene Platz.
5. **Zeitmaschine** – ein Blick auf das Jahr **genau 10 Jahre vorher** (für 2026: das Jahr 2016), nicht auf die ganze Karriere (entschieden). Wird nur gezeigt, wenn die Person in diesem Jahr mindestens ein Spiel hatte (für 2026: 232 der 586). Inhalt: Anzahl Spiele und Bilanz im damaligen Jahr, das erste Spiel damals, und dieselben vier Werte wie bei "Meiste …", berechnet nur über das damalige Jahr.
6. **2016 vs. 2026** (entschieden, nur wenn es die Zeitmaschine gibt) – Rang nach ELO am Jahresende unter allen in dem Jahr Aktiven, damals und heute (z. B. "Platz 210 von 644 → Platz 15 von 586"), Plätze gewonnen/verloren, ELO-Sprung (z. B. "+421"), Spiele im Jahr und Siegquote im Vergleich. Für das laufende Jahr gilt "Stand heute".
7. **Abschluss** – Zusammenfassung der wichtigsten Werte auf einer Karte, Teilen-Knopf (`navigator.share`, sonst Link kopieren), Link zur Spielerseite und zur Rangliste.

## Verhalten der Story

- Fortschrittsbalken oben, ein Segment pro Folie.
- Rechts tippen / nach links wischen / Pfeil rechts / Leertaste = weiter; links tippen / Pfeil links = zurück.
- Kein automatisches Weiterblättern (Lesen soll in Ruhe gehen) – Builder darf eine dezente Animation beim Folienwechsel einbauen.
- Knopf "Alles auf einer Seite" zeigt alle Folien untereinander (auch für Screenreader und Desktop).
- Ohne JavaScript sind alle Folien untereinander lesbar.
- `prefers-reduced-motion` schaltet Animationen ab.

## Einbindung

- Spielerseite: auffälliger Knopf "Dein Wrapped 2026" (verlinkt auf den Jahres-Link) für Personen mit Spielen im Jahr.
- Info-Seite: kurzer Absatz.
- Link-Vorschau: pro Seite eigener `<title>`, `og:title` ("Kicker Wrapped 2026 – <Name>") und `og:description` (z. B. "123 Spiele, 70 Siege, Top 5 % Berlins").
- Seiten ohne Aktivität im Jahr werden nicht erzeugt (404).

## Ansätze, die betrachtet wurden

| Ansatz | Bewertung |
|---|---|
| **A. Statische Seite pro Person, Daten fertig im HTML (gewählt)** | Passt zur bestehenden statischen Seite und zum nächtlichen Build, schnell auf dem Handy, keine Requests. 586 kleine Seiten fallen beim Build kaum ins Gewicht. |
| B. Eine Seite + JSON pro Person, Anzeige per JavaScript | Bei GitHub Pages braucht `/players/<id>/wrapped` trotzdem eine Datei pro Person; spart nichts, kostet einen Request und Link-Vorschau. |
| C. Vorgerenderte Bilder pro Folie | Gut zum Teilen in Stories, aber viel Build-Aufwand (Bildrendering). Später als Ergänzung möglich. |

Darstellung: Story-Folien statt Scroll-Seite (entschieden vom Auftraggeber).

## Technik (Rahmen)

- Berechnung in `src/database/wrapped.ts`: `buildWrapped(db, playerId, year)` liefert ein reines Datenobjekt. Jahresweite Kennzahlen aller Personen (für Top X %) werden einmal pro Build berechnet und wiederverwendet, nicht pro Seite neu.
- Seite `src/pages/players/[id]/wrapped/[year].astro`, `getStaticPaths` über alle (Person, Jahr)-Paare mit Spielen im Jahr; Weiterleitung `src/pages/players/[id]/wrapped/index.astro` nur für Personen mit Spielen im aktuellen Jahr; eigenes schlankes Layout ohne Navigation (Vollbild).
- Werte werden als Markup gerendert (Astro escaped Namen); falls Daten für Client-JS eingebettet werden, nur über das bestehende escapte JSON-Muster (wie bei der Rangliste), nie `define:vars` mit Texten.
- Tests: `buildWrapped` gegen eine kleine Fixture-Datenbank (Muster aus `tests/database.test.ts`): erste Male, Gleichstände, Unentschieden, Doppel-Gegner, Zeitmaschinen-Schwelle, Top-X-%-Rundung.

## Dem Builder überlassen

- Gestaltung: Farben, Typografie, Animationen, Illustrationen/Emoji – auffällig und eigenständig, nicht wie die Statistikseite.
- Ob "Erste Male" und "Meiste …" je eine oder mehrere Folien sind.
- Formulierungen der Folientexte (Deutsch, locker, du-Form).
- Genaue freundliche Texte für "untere Hälfte" und für fehlende Werte.
