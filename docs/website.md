# Website

Astro 5, rein statisch (`output: 'static'`), Tailwind. Gebaut wird aus allen
`db-*.sqlite` im Projektordner; eine fehlende Datenbank lässt die Wertung weg
(`builtRegions()` in `src/regions.ts`). Ein voller Build erzeugt rund 40.000 Seiten
und dauert in der CI etwa 15 Minuten.

## Routen

| Route | Datei | Inhalt |
|---|---|---|
| `/` | `pages/index.astro` → `views/HomePage.astro` | Startseite: „Die Besten in Deutschland“ (Top 5 Gesamt/Herren/Damen/Senioren/Junioren), Karte der Landesverbände, Liste, Deutschland-Kachel, Namenssuche über alle Wertungen, „Weiter zu …“ (zuletzt besuchte Wertung, `localStorage`) |
| `/<wertung>/` | `pages/[region]/index.astro` → `views/RankingPage.astro` | Rangliste (Top 100, Filter aktiv 1/2/3 Jahre/alle, Deutschland: Filter nach Landesverband) |
| `/<wertung>/players/` | `views/PlayersPage.astro` | Alle Spieler:innen mit Suche |
| `/<wertung>/players/<id>/` | `views/PlayerPage.astro` | Spielerseite: Verlauf, Gegner:innen/Partner:innen, Wettbewerbe, Links in andere Wertungen |
| `/<wertung>/players/<id>/history.json` | `views/history-json.ts` | Komplette Historie (kompakt, für das Diagramm) |
| `/<wertung>/players/<id>/wrapped/<jahr>/` | `views/WrappedPage.astro` | Kicker Wrapped (Jahresrückblick); `wrapped/` leitet aufs neueste Jahr |
| `/search.json` | `pages/search.json.ts` | Suchindex der Startseite (alle öffentlichen Wertungen) |
| `/info/`, `/impressum/` | `pages/info.astro`, `pages/impressum.astro` | Erklärungen, Impressum & Datenschutz |
| `/api/ranking.json`, `/api/players/<id>.json`, `/players.json` | `pages/api/…`, `pages/players.json.ts` | JSON für den Telegram-Bot, **nur Berlin**, Pfade bleiben fest |
| `/changes.json` | aus `public/` (vom Workflow geschrieben) | Änderungen des letzten Laufs (Berlin) |

`<wertung>` ist die `id` aus `REGIONS` (`berlin`, `mtfv`, `hamburg`, …, `de`).

### Alte Adressen

Bis 12/2026 lag Berlin direkt unter `/`. GitHub Pages kann keine Server-Weiterleitungen,
deshalb gibt es statische Weiterleitungsseiten (`views/MovedRedirect.astro`: meta refresh,
`location.replace` mit Query und Hash, `canonical`, `noindex`):

- `/players/` → `/berlin/players/`, `/players/<id>/` → `/berlin/players/<id>/`,
  `/players/<id>/wrapped/…` → `/berlin/players/<id>/wrapped/…`
- `/players/<id>/history.json` wird weiter ausgeliefert.
- `/?aktiv=…` oder `/?lv=…` (alte Ranglisten-Links mit Filter) → `/berlin/?…` (Skript auf der Startseite).
- Zusammengeführte Profile (`sources/player-merges.tsv`): die alte Id leitet auf die behaltene.

Diese Seiten nicht entfernen: Telegram-Nachrichten und geteilte Wrapped-Links zeigen
auf die alten Adressen.

## Wertungen anzeigen und verstecken

- `hidden: true`: wird gebaut, ist per URL erreichbar, aber nicht verlinkt (kein Reiter,
  nicht auf der Startseite, nicht in der Suche, keine Links von Spielerseiten) und hat
  `noindex`. Für neue Verbände, bis der Betreiber sie freigibt.
- `verband`, `states`, `area`, `color`: Darstellung auf der Startseite. `states` sind
  ISO-3166-2-Kürzel ohne `DE-` (TFVB: `BE`, `BB`; MTFV: `SN`, `ST`, `TH`).
- Die Karte (`src/data/germany-map.json`) baut `scripts/build-map.mjs` aus Natural Earth
  (gemeinfrei). Nur neu bauen, wenn sich etwas an den Grenzen ändern soll.

## Vorschau: eine Wertung für alle (`/gesamt/`)

`gesamt` in `src/regions.ts` (`unified: true`, `hidden: true`): Deutschland-Rechnung mit allen
Spieler:innen, auch ohne Spielernummer (docs/scraper.md). Der Filter „Landesverband“ nutzt
dort die Tabelle `player_regions` und Wertungs-Ids (`/gesamt/?lv=berlin&gruppe=damen`). Die
bisherigen Wertungen bleiben unverändert, bis der Betreiber entscheidet.

## Nicht gewertete Spiele

Spiele aus `unrated_matches` stehen auf der Spielerseite grau hinterlegt mit „nicht gewertet“
und einem Info-i (Hover, Tippen auf dem Handy, Enter). Der Text erklärt den Grund je Wertung:
Landesverband ohne Spielerprofil auf der Quelle, Deutschland ohne DTFB-Spielernummer, Vorschau `/gesamt/` beides (dort stehen alle Spiele aus
Kickertool und den Landesverbänden).

## Kategorien: Damen, Junioren, Senioren

Filter „Alle Kategorien / Herren / Damen / Junioren / Senioren“ über der Rangliste (Herren = alle, die nicht als Damen erkannt sind)
(URL-Parameter `?gruppe=damen`). Es gibt keine eigene ELO: gefiltert wird die normale
Rangliste, Plätze zählen innerhalb des Filters. Kein Mindestspiel-Filter.

- **Erkennung** (`src/database/categories.ts`): wer in einem **Turnier** eine Disziplin
  der Kategorie gespielt hat. Es zählt nur der Name der Disziplin (nach dem letzten `:`),
  nie der Veranstaltungsname, und keine Liga (Mannschaftsnamen wie „… Damen“).
  Gemischte Disziplinen (Herren, offen, Mixed, Vorrunde, „Damen und Senioren“) zählen
  nicht. „Juniorinnen“ zählt für Damen und Junioren.
- **Junioren** nur, wenn das letzte Juniorenspiel höchstens zwei Jahre her ist.
- **Über Wertungen hinweg**: über die Spielernummer gilt eine Erkennung in einer Wertung
  auch in allen anderen und in Deutschland (Kickertool-Turniere sind je Disziplin
  gespeichert, siehe docs/scraper.md).
- **DTFB-Kategorien gehen vor:** Für Personen mit Spielernummer entscheidet, was die
  DTFB-Spielerdatenbank sagt (über Kickertool, Tabelle `dtfb_categories`): `women`/`men`
  für Damen, `senior`, `junior`. Wichtig bei gemeinsamen Vorrunden wie im „Damen und
  Senioren Challenger“, die unter einer Disziplin laufen. Nur ohne diese Angabe zählt die
  gespielte Disziplin.
- **Korrekturen** von Hand in `sources/kategorien/<damen|junioren|senioren>.tsv`:
  `<wertung>:<id>` oder Spielernummer, dann `+` oder `-`. Auch für Menschen, die nicht im
  Filter auftauchen möchten. Spielerseiten zeigen die Kategorie nirgends an.

## Kicker Wrapped

`src/database/wrapped.ts` berechnet alles für ein Jahr; `views/WrappedPage.astro` zeigt
es als Folien. Meisterschaften erkennt `championship.pattern` der Wertung
(Gruppe 1 = Veranstaltung, Gruppe 2 = Disziplin). Entwurf: `docs/superpowers/specs/`.

## Texte und Darstellung

- Deutsch, gendern mit Doppelpunkt (siehe AGENTS.md).
- 320 px Breite ohne waagerechtes Scrollen; die Navigation ist bis 400 px kompakt
  (`min-[400px]:` in `Layout.astro`). Nach Änderungen an Kopf, Rangliste oder Listen mit
  Playwright bei 320/360/390 px prüfen (`document.documentElement.scrollWidth`).
- Spielernamen kommen aus der Datenbank; `sources/player-names.tsv` gewinnt immer.
- Analytics: Simple Analytics (Skript in `Layout.astro`), keine Cookies.

## Lokal ansehen

```bash
npm run dev        # http://localhost:4321, liest die vorhandenen db-*.sqlite
npm run build && npx astro preview
```
