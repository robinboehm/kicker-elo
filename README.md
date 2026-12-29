# Kicker ELO

ELO-Ranglisten für Tischfußball in Deutschland, berechnet aus den öffentlichen Liga- und
Turnierergebnissen der Landesverbände und den Turnieren des DTFB-Kalenders: https://elo.tfcb.de.
Nachfolger von [wheeland.de/elo](https://wheeland.de/elo) (Original: [wheeland/kicker-elo](https://github.com/wheeland/kicker-elo),
C++/Qt, liegt unverändert unter `legacy/`).

**Für Mitwirkende und Agenten:** Einstieg ist [AGENTS.md](AGENTS.md), Details stehen in [docs/](docs/).

- **Scraper** (Node/TypeScript, `src/scraper/`) lädt neue Spiele in eine SQLite-Datenbank und berechnet die ELO-Werte neu.
- **Website** (Astro, statisch, `src/pages/`) wird aus dieser Datenbank gebaut.
- **GitHub Action** (`.github/workflows/update.yml`) macht das jede Nacht und deployt auf GitHub Pages.
- **Nur die Seite geändert?** Ein Push auf `master` baut und deployt sie über `.github/workflows/site.yml`
  mit der gespeicherten Datenbank, ohne tfvb.de abzufragen. `update.yml` von Hand starten ist nur nötig,
  wenn neue Ergebnisse sofort geholt werden sollen oder sich der Scraper geändert hat.

## Spielernummern

Welche Präfixe der Spielernummern zu welchem Verband gehören (und welche noch
unklar sind), steht in [docs/lizenznummern.md](docs/lizenznummern.md).

## Nachvollziehbarkeit der ELO-Werte

Die Berechnung ist ein bitgenauer Port von `legacy/scraper/database.cpp`:

- Reihenfolge: Spieltag (ohne Uhrzeit), dann Wettbewerbs-ID, dann Position im Spielbericht.
- Alle Spieler eines Spiels werden gegen die Werte **vor** dem Spiel gerechnet.
- Arithmetik in 32-Bit-Float wie im C++-Original, Rundung wie Qt `qRound`.
- k = 18 (Liga, 2 Sätze), k = 24 (Turnier); halber k-Faktor für 1-Satz-Spiele und Mini-Challenger.

`npm run verify:elo -- <db>` rechnet alle Werte aus den gespeicherten Spielen neu und vergleicht sie
mit den gespeicherten Tabellen. Gegen die Datenbank des C++-Scrapers (Stand 09.08.2025, 201.908 Spiele)
sind `elo_current`, `elo_separate`, `elo_combined`, `played_matches` und `player_vs_player_stats`
zu 100 % identisch. Die CI prüft das bei jedem Push gegen `baseline/db-tfvb-cpp.sqlite`.

Die Parser (`src/scraper/scrape-utils.ts`) folgen `league.cpp`/`tournament.cpp` Zeile für Zeile,
inklusive der gumbo-Eigenheiten (`src/scraper/html.ts`). `npm run validate:scrape -- <db>` lädt eine
Stichprobe bereits gespeicherter Spiele neu und vergleicht sie mit der Datenbank.

## Entwicklung

```bash
npm ci
npm test                 # Parser- und ELO-Tests
npm run dev              # Website lokal (liest ./db-tfvb.sqlite)
npm run build            # statischer Build nach dist/
```

Die aktuelle Datenbank liegt als Asset am GitHub-Release `database`:

```bash
gh release download database --pattern db-tfvb.sqlite.gz && gunzip db-tfvb.sqlite.gz
```

### Scraper

```bash
# Ligen/Pokale aus der Source-Datei, Turniere der Saisons 23 (2025/26) und 24 (2026/27)
npm run scrape -- ./db-tfvb.sqlite -l sources/tfvb-league.sources -t 23 24

# zusätzlich Spiele der letzten 45 Tage neu laden (nachgetragene Ergebnisse, Korrekturen)
npm run scrape -- ./db-tfvb.sqlite -l sources/tfvb-league.sources -t 24 --refresh-days 45

# neue Saisons/Wettbewerbe von tfvb.de in die Source-Datei übernehmen
npm run sources:discover -- sources/tfvb-league.sources
```

Turnier-Saison-IDs (`-t`) entsprechen dem Saisonfilter auf tfvb.de/index.php/turniere
(24 = 2026/27, 23 = 2025/26, 21 = 2024/25, 20 = 2023/24, …).

Es werden nur Berliner Wettbewerbe gezählt (TFVB): Ligen, Pokal/B-Pokal, Relegation,
Regionalliga-Qualifikation und TFVB-Ranglistenturniere. DTFB-Quellen (`sources/dtfb-league.sources`)
gehören nicht in die Berliner Liste.

### Unterschiede zum C++-Scraper

- Spiele, die bereits gespeichert sind, können mit `--refresh-days` neu geladen werden; geänderte Spielberichte
  ersetzen dann die alten Matches. Der C++-Scraper hat ein Spiel nie wieder angefasst, sobald es Matches hatte.
- Downloads laufen sequenziell mit Pause und Retries; dieselbe Begegnung in mehreren Quellen wird nur einmal gespeichert.
- Turniere werden nur geladen, wenn `-t` angegeben ist (wie im Original).

## Deployment

Live unter **https://elo.tfcb.de** (GitHub Pages, Repository `robinboehm/kicker-elo`, Branch `master`).

1. GitHub Pages für das Repository aktivieren (Source: GitHub Actions), Custom Domain `elo.tfcb.de`
   (steht auch in `public/CNAME`). DNS: `elo.tfcb.de CNAME robinboehm.github.io.`
2. Release `database` mit `db-tfvb.sqlite.gz` anlegen (Startpunkt: die erste vollständig gecrawlte Datenbank).
3. Optional die Repository-Variable `CONTACT_EMAIL` setzen (Kontakt für Löschanfragen auf der Info-Seite).

## JSON-API (statisch, wird mit der Seite gebaut)

| Pfad | Inhalt |
|---|---|
| `/de/api/ranking.json` | alle aktiven Spieler nach Kombi-ELO: Rang, ELO (Kombi/Einzel/Doppel), Spiele |
| `/de/api/players/<id>.json` | ELO, Statistik, letzte 10 Wettbewerbe, alle Gegner und Partner mit Bilanz und ELO-Saldo |
| `/de/players/<id>/history.json` | komplette Match-Historie (kompakt) |
| `/de/players.json` | Index `[id, name, elo, spiele]` für die Namenssuche |
| `/de/changes.json` | Änderungen des letzten nächtlichen Laufs (für Telegram-Benachrichtigungen) |

Dieselben Pfade ohne `/de` gibt es weiter, nur mit Berliner Daten und alten Ids.

Nach dem Deploy ruft die Action optional den n8n-Webhook aus dem Secret `N8N_WEBHOOK_URL` auf.
Die Abos der Telegram-Benachrichtigungen liegen nur in n8n, nicht in diesem Repository.
