# Architektur

## Überblick

```
Quellen                          Scraper (Node/TS)               Speicher                  Seite (Astro, statisch)
────────                          ─────────────────               ────────                  ──────────────────────
tfvb.de (SportsManager)  ──┐
LV-Seiten (SportsManager)──┼──►  src/scraper/main.ts      ──►  db-<wertung>.sqlite  ──┐
btfv.de (Sport-Director) ──┼──►  src/scraper/sportdirector.ts                         ├─►  src/pages/** ─► dist/ ─► GitHub Pages
Kickertool (DTFB-Kalender)─┴──►  src/scraper/national.ts  ──►  db-gesamt.sqlite      ─┘                         (elo.tfcb.de)
                                                              de-cache.sqlite (Kickertool)
```

- **Eine Wertung** (seit 12/2026, `/de/`): `national.ts --all-players` baut aus allen
  Landesverbands-Datenbanken und Kickertool `db-gesamt.sqlite`; die Landesverbände sind
  ihr Filter. Jede Landesverbands-Datenbank hat dasselbe Schema (docs/daten.md), wird
  aber nicht mehr als eigene Seite gebaut; ihre alten Adressen leiten weiter.
- Der **Scraper** lädt neue Spiele, speichert sie und rechnet die ELO-Tabellen neu
  (`ScraperDatabase.recompute`, Engine in `src/scraper/elo-engine.ts`).
- Die **Seite** ist rein statisch. Astro liest beim Build alle vorhandenen Datenbanken
  (`db-gesamt.sqlite`, für den Telegram-Bot `db-tfvb.sqlite`) und erzeugt Rangliste,
  Spielerliste, Spielerseiten, Wrapped, JSON und die Weiterleitungen der alten Adressen.
- **GitHub Actions** machen das mehrmals täglich (docs/betrieb.md). Datenbanken liegen
  als Release-Assets im privaten Repo `robinboehm/kicker-elo-data`.
- **Telegram**: ein n8n-Workflow (außerhalb des Repos) liest `/changes.json`,
  `/players.json` und `/api/...` und schickt Benachrichtigungen. Bisher nur Berlin.

## Verzeichnisse

| Pfad | Inhalt |
|---|---|
| `src/regions.ts` | **Zentrale Konfiguration der Wertungen**: id, Name, URL-Basis, Datenbank, `hidden`, Texte, Meisterschafts-Muster fürs Wrapped; Präfixe der Spielernummern (`LANDESVERBAENDE`) |
| `src/scraper/` | Alles, was Daten holt und rechnet (eigene `tsconfig.json`, läuft mit `tsx`) |
| `src/scraper/main.ts` | CLI für SportsManager-Seiten (Berlin und Landesverbände) |
| `src/scraper/sites.ts` | Die SportsManager-Seiten: URLs, Layout, Ligamenüs |
| `src/scraper/scrape-utils.ts` | Parser für Ligen, Turniere, Saisonübersicht, Lizenzen (Port der C++-Parser) |
| `src/scraper/html.ts` | HTML-Parsing mit den Eigenheiten von gumbo (wie im C++-Original) |
| `src/scraper/database.ts` | `ScraperDatabase`: Schreiben in SQLite, Neuberechnung |
| `src/scraper/elo-engine.ts`, `elo-rating.ts` | ELO-Berechnung (bitgenauer Port) |
| `src/scraper/sportdirector.ts` | Crawler für Bayern (btfv.de/sportdirector) |
| `src/scraper/kickertool.ts` | Kickertool-API (Unentschieden, DTFB-Kalender) |
| `src/scraper/national.ts` | Baut die Deutschland-Wertung aus Kickertool + allen LV-Datenbanken |
| `src/scraper/changes.ts` | Vergleicht zwei Berliner DBs → `changes.json` für Telegram |
| `src/scraper/discover-sources.ts` | Findet neue Liga-Übersichten und ergänzt `sources/*.sources` |
| `src/scraper/verify-elo.ts` | Rechnet ELO neu und vergleicht mit den gespeicherten Tabellen |
| `src/scraper/validate-scrape.ts` | Lädt Stichproben neu und vergleicht mit der DB |
| `src/database/` | Lesezugriff für die Seite: `sqlite.ts` (Abfragen), `ranks.ts`, `wrapped.ts`, `player-history.ts`, `api.ts`, `downsample.ts` |
| `src/views/` | Seiten-Bausteine, je Seite eine View; die Dateien in `src/pages/` rufen sie pro Wertung auf |
| `src/pages/` | Routen (siehe docs/website.md) |
| `src/layouts/Layout.astro` | Rahmen: Navigation, Footer, Analytics |
| `src/telegram.ts` | Bot-Name und Links |
| `sources/` | Eingabedateien: Liga-Übersichten je Seite, Kickertool-Orte, Namen, Zusammenführungen, `kategorien/` (Korrekturen für Damen/Junioren/Senioren) |
| `tests/` | Unit-Tests (`node --test`) |
| `baseline/db-tfvb-cpp.sqlite` | Datenbank des C++-Scrapers (09.08.2025) für den Paritätstest |
| `legacy/` | Original-C++/Qt-Code, nur zum Nachschlagen |
| `.github/workflows/` | `ci.yml`, `site.yml`, `update.yml` (docs/betrieb.md) |
| `.github/scripts/` | `data.sh` (Datenbanken holen/ablegen), `scrape-landesverband.sh` |
| `docs/` | Diese Dokumentation; `docs/superpowers/specs/` enthält Entwurfsnotizen (Wrapped) |

## Landesverbände (Regionen)

Ein Landesverband ist ein Eintrag in `REGIONS` (`src/regions.ts`); der Eintrag `de`
(`unified: true`) ist die eine Wertung. Neuen Landesverband anlegen:

1. Datenquelle anbinden (docs/scraper.md): Eintrag in `src/scraper/sites.ts` und
   `sources/<id>-league.sources`, oder eigener Crawler wie `sportdirector.ts`.
2. Eintrag in `REGIONS` mit `hidden: true`, `db: './db-<id>.sqlite'`, Texten
   (`genitive`, `locative`, …) und ggf. `championship` fürs Wrapped.
3. Id in `LANDESVERBAENDE` in `.github/workflows/update.yml` aufnehmen; Lizenzpräfix in
   `REGION_PREFIXES` (`src/scraper/national.ts`) und `LANDESVERBAENDE` (`src/regions.ts`).
4. Erstabzug lokal (alle Saisons), `verify:elo`, als `db-<id>.sqlite.gz` in den Branch
   `seed` des privaten Daten-Repos (docs/daten.md), dann `update.yml` mit `notify=false`.

Freischalten: `hidden: false` setzen. Erst dann taucht der Verband als Filter, auf der
Startseite und mit Weiterleitungen auf. Seine Spiele fließen in die eine Wertung, sobald
seine Datenbank in `update.yml` an `national.ts` geht (auch versteckt: vorher abstimmen).
