# Website

Astro 5, rein statisch (`output: 'static'`), Tailwind. Gebaut wird aus `db-gesamt.sqlite`
(die eine Wertung) und `db-tfvb.sqlite` (altes Berliner JSON) im Projektordner.

## Routen

Seit 12/2026 gibt es **eine Wertung** (`de` in `src/regions.ts`, `unified: true`, Datenbank
`db-gesamt.sqlite`): alle Spieler:innen aus Kickertool und allen Landesverbänden, jede:r mit
einem ELO-Wert. Die Landesverbände sind ein Filter der Rangliste (`/de/?lv=berlin`), mit
eigener Platzierung innerhalb des Filters; Überschrift und „Weiter zu …“ auf der Startseite
folgen dem Filter. Wer zu welchem Verband gehört: mit Spielernummer der Verband der Nummer,
ohne der Verband, aus dessen Daten die Person kommt (Tabelle `player_regions`).

| Route | Datei | Inhalt |
|---|---|---|
| `/` | `pages/index.astro` → `views/HomePage.astro` | Startseite: Top 5 je Kategorie, Karte und Liste der Landesverbände (Links auf `/de/?lv=<id>`), Namenssuche, „Weiter zu …“ |
| `/de/` | `pages/[region]/index.astro` → `views/RankingPage.astro` | Rangliste (Filter aktiv, Kategorie, Landesverband) |
| `/de/players/` | `views/PlayersPage.astro` | Alle Spieler:innen mit Suche |
| `/de/players/<id>/` | `views/PlayerPage.astro` | Spielerseite; Ids: DTFB-Nummer (LL·100000+NNNN) oder ohne Nummer 1e9·(Position des Verbands in `REGIONS`+1)+alte Id |
| `/de/players/<id>/history.json` | `views/history-json.ts` | Komplette Historie |
| `/de/players/<id>/wrapped/<jahr>/` | `views/WrappedPage.astro` | Kicker Wrapped für alle; Landesmeisterschafts-Folie für jeden Verband (`championshipOf`) |
| `/aenderungen/` | `pages/aenderungen.astro`, Daten `src/data/changelog.ts` | Änderungen pro Tag; Version im Footer (`src/version.ts`: Build-Datum, `GITHUB_RUN_NUMBER`, Commit) |
| `/search.json` | `pages/search.json.ts` | Suchindex der Startseite |
| `/info/`, `/impressum/` | `pages/info.astro`, `pages/impressum.astro` | Erklärungen, Impressum & Datenschutz |
| `/api/ranking.json`, `/api/players/<id>.json`, `/players.json`, `/players/<id>/history.json` | `pages/api/…` | altes JSON, nur Berlin (`db-tfvb.sqlite`); der Telegram-Bot liest seit 29.12.2026 die Pfade unter `/de/` |
| `/api/berlin-ids.json` | `pages/api/berlin-ids.json.ts` | Berliner Id → Id in der einen Wertung (der Telegram-Bot übersetzt damit alte Berliner Links) |
| `/changes.json` | aus `public/` (vom Workflow geschrieben) | Änderungen des letzten Laufs (Berlin) |
| `/de/changes.json` | aus `public/de/` (Release-Asset `de-changes.json`) | Änderungen des letzten Laufs in der einen Wertung, neue Ids (liest der Telegram-Bot) |

### Alte Adressen (müssen weiter funktionieren)

GitHub Pages kann keine Server-Weiterleitungen; `views/MovedRedirect.astro` ist eine
statische Seite (meta refresh, `location.replace` mit Query und Hash, `canonical`, `noindex`).
Hat das Ziel schon eine Query (`/de/?lv=berlin`), werden die alten Parameter angehängt.
Zuordnung alte → neue Id: Tabelle `regional_players` in `db-gesamt.sqlite` (`views/legacy.ts`).

- `/<verband>/` → `/de/?lv=<verband>` (z. B. `/berlin/?gruppe=damen` → `/de/?lv=berlin&gruppe=damen`)
- `/<verband>/players/` → `/de/players/`
- `/<verband>/players/<alte id>/` → `/de/players/<neue id>/`; ohne Person in der Wertung → `/de/?lv=<verband>`
- `/<verband>/players/<alte id>/wrapped/…` → Wrapped der neuen Id, sonst ihre Spielerseite
- Bis 12/2026 lag Berlin unter `/`: `/players/<id>/`, `/players/<id>/wrapped/…` gehen direkt
  in die eine Wertung; `/?aktiv=…` → `/de/?…&lv=berlin` (Skript auf der Startseite).
- Alte Filter der Deutschland-Rangliste mit Nummernpräfix (`/de/?lv=02`) werden auf den
  Verband umgesetzt (`LV_PREFIX` in `RankingPage.astro`).
- `/gesamt/` (Vorschau, nie verlinkt) leitet nicht weiter.

Diese Seiten nicht entfernen: Telegram-Nachrichten, geteilte Wrapped-Links und Lesezeichen
zeigen auf die alten Adressen.

## Landesverbände anzeigen und verstecken

- `hidden: true`: kein Filter, nicht auf der Startseite, keine Weiterleitungen. Für neue
  Verbände, bis der Betreiber sie freigibt.
- `verband`, `states`, `area`, `color`: Darstellung auf der Startseite. `states` sind
  ISO-3166-2-Kürzel ohne `DE-` (TFVB: `BE`, `BB`; MTFV: `SN`, `ST`, `TH`).
- Die Karte (`src/data/germany-map.json`) baut `scripts/build-map.mjs` aus Natural Earth
  (gemeinfrei). Nur neu bauen, wenn sich etwas an den Grenzen ändern soll.

## Telegram

Der Bot kennt alle Spieler:innen der einen Wertung: Das Banner steht über jeder Rangliste,
„Per Telegram folgen“ auf jeder Spielerseite (`telegram: true` in `src/regions.ts`).

## Nicht gewertete Spiele

Spiele aus `unrated_matches` stehen auf der Spielerseite grau hinterlegt mit „nicht gewertet“
und einem Info-i (Hover, Tippen auf dem Handy, Enter). Der Text erklärt den Grund je Wertung:
in der einen Wertung entweder kein Spielerprofil beim Verband (nur Name) oder keine
DTFB-Spielernummer in einem Kickertool-Turnier, das nicht in die Verbände übernommen wird.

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
