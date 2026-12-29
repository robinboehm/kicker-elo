# AGENTS.md – Einstieg für Agenten und Mitwirkende

Kicker ELO berechnet ELO-Ranglisten für Tischfußball aus öffentlichen Liga- und
Turnierergebnissen und zeigt sie als statische Seite unter **https://elo.tfcb.de**.
Betreiber ist der 1. TFC Berlin (siehe `src/pages/impressum.astro`). Nachfolger von
wheeland.de/elo; das C++-Original liegt unverändert unter `legacy/`.

Diese Datei ist der Einstieg. Details stehen in `docs/`:

| Datei | Inhalt |
|---|---|
| [docs/architektur.md](docs/architektur.md) | Bausteine, Datenfluss, Verzeichnisse |
| [docs/scraper.md](docs/scraper.md) | Quellen (SportsManager, Sport-Director, Kickertool), Parser, Lizenzen, Deutschland-Wertung |
| [docs/daten.md](docs/daten.md) | Datenbanken, Schema, wo die Daten liegen (privates Repo, Release, `seed`) |
| [docs/website.md](docs/website.md) | Astro-Seite: Wertungen, Routen, Weiterleitungen, Wrapped, JSON-API, Texte |
| [docs/betrieb.md](docs/betrieb.md) | GitHub-Workflows, manuelle Läufe, Fehlerbilder, Telegram/n8n |
| [docs/elo.md](docs/elo.md) | ELO-Berechnung und ihre Prüfung gegen das C++-Original |
| [docs/lizenznummern.md](docs/lizenznummern.md) | Präfixe der Spielernummern mit Belegen |

## Befehle

```bash
npm ci
npm test                                   # Unit-Tests (node:test, tests/*.test.ts)
npm run typecheck                          # TypeScript des Scrapers
npx astro check                            # TypeScript/Astro der Seite
npm run verify:elo -- <db>                 # gespeicherte ELO == Neuberechnung?
npm run build                              # Seite nach dist/ (liest ./db-*.sqlite)
```

Lokale Node-Version: ≥ 22 reicht zum Entwickeln, die Workflows nutzen Node 26.
Datenbanken liegen nicht im Git (siehe docs/daten.md). Die Seite zeigt seit 12/2026 **eine**
Wertung (`/de/`, aus `db-gesamt.sqlite`); die Landesverbände sind ihr Filter, ihre alten
Adressen (`/berlin/…`, `/players/<id>/`) leiten weiter und müssen das weiter tun.

## Regeln, die immer gelten

**Datenschutz und Namen**
- Spieler 8054 heißt überall nur **„Te Lo“** (`sources/player-names.tsv`). Namen dort
  gehen immer vor; Löschwünsche kommen dorthin.
- Datenbanken mit Namen außerhalb Berlins (Landesverbände, Deutschland, Kickertool-Cache)
  **nie** in dieses öffentliche Repo committen und nie ins öffentliche Release hochladen.
  Sie gehören nur ins private Repo `robinboehm/kicker-elo-data` (Release `database`,
  Startdaten im Branch `seed`).
- Keine Kickertool-Namen in die Berliner Datenbank schreiben.
- Keine persönlichen Daten in Anfragen an fremde Dienste; der Scraper meldet sich als
  `kicker-elo-scraper (+https://github.com/robinboehm/kicker-elo)`.
- Analytics: Simple Analytics, ohne Cookies. Änderungen am Simple-Analytics-Konto nur
  nach Rückfrage beim Betreiber.

**Versteckte Landesverbände**
- Verbände mit `hidden: true` in `src/regions.ts` tauchen nicht als Filter, auf der Startseite
  oder mit Weiterleitungen auf, bis der Betreiber sie freigibt (Absprache mit den Verbänden).
- Stand 12/2026 haben alle angebundenen Verbände der Nutzung zugestimmt und sind öffentlich;
  `hidden` gilt nur für neu angebundene Verbände.

**Änderungen**
- Neue Funktionen und sichtbare Änderungen kommen als Eintrag des Tages in
  `src/data/changelog.ts` (Seite `/aenderungen/`), für Besucher:innen formuliert.

**ELO-Daten**
- Nach jeder Änderung an Scraper oder Berechnung: `npm run verify:elo` auf den
  betroffenen Datenbanken; die CI prüft zusätzlich die Parität mit dem C++-Original.
- Läufe, die viele alte Spiele ändern, mit `notify=false` starten (sonst bekommt jede:r
  Abonnent:in eine Telegram-Nachricht).

**Texte**
- Sprache der Seite und der Doku: Deutsch. Personenbezeichnungen gendern mit Doppelpunkt
  („Spieler:innen“, „Gegner:in“, „Partner:innen“); „Name suchen“ statt „Spieler suchen“.
- Die Seite muss auf 320 px Breite ohne waagerechtes Scrollen funktionieren
  (Navigation, Rangliste, Spielerliste).

**Git**
- Commits auf Deutsch, kurz und sachlich. `master` deployt sofort (site.yml); Änderungen,
  die die Seite brechen können, vorher lokal bauen.
