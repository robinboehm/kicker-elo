# Scraper und Quellen

## Quellensysteme

| System | Verbände | Code |
|---|---|---|
| **SportsManager** (Joomla-Komponente) | Berlin (tfvb.de) und alle LV außer Bayern | `main.ts`, `sites.ts`, `scrape-utils.ts` |
| **Sport-Director** (btfv.de/sportdirector) | Bayern, nur Ligen | `sportdirector.ts` |
| **Kickertool** (API von kickertool) | DTFB-Turnierkalender, Unentschieden | `kickertool.ts`, `national.ts` |
| Blog (tlvmv.de) | Mecklenburg-Vorpommern | nicht angebunden: keine einzelnen Spiele |

## SportsManager (`main.ts`)

```bash
npm run scrape -- db-<id>.sqlite -l sources/<id>-league.sources -s <id> -t latest \
  --refresh-days 45 --licenses --licenses-max 400 --kickertool-cache de-cache.sqlite
```

- **Ligen** (`-l`): Liga-Übersichten aus der Source-Datei → Begegnungen → Spielberichte.
  Gespeicherte Begegnungen werden nur innerhalb von `--refresh-days` neu gelesen.
- **Turniere** (`-t`): Saison-Ids des Turnierfilters (`latest` = zwei neueste, `all` =
  alle). Berlin: `-t 23 24` (Ids der Seite, siehe README).
- **Seiten** (`sites.ts`): je Verband `base`, `tournaments` (Turnierübersicht), `layout`
  (`AUTO` erkennt das Turnier-Layout je Seite), optional `leagueMenus`
  (Pfade der Ligamenüs, z. B. bei SEF-URLs wie tfvbw.de) und `keepPageDates`.
- **Turnierdatum**: Weicht das Datum der Turnierseite mehr als 7 Tage vom Datum in der
  Saisonübersicht ab, gilt die Übersicht (mtfv.de führte 70 Turniere fälschlich am
  21.11.2025). Berlin (`keepPageDates: true`) behält die Turnierseiten-Daten, weil dort
  mal die eine, mal die andere Angabe falsch ist.
- **Lizenzen** (`--licenses`): liest „Nationale Spielernr.“ von Profilseiten
  (`profileUrl` in `sites.ts`); höchstens `--licenses-max` pro Lauf, ohne Treffer nach
  `--licenses-recheck-days` erneut.
- **Unentschieden**: SportsManager zeigt Turnierspiele nur als Sieg/Niederlage. Berlin
  liest Kickertool-Orte (`--kickertool sources/kickertool.sources`), die Landesverbände
  den Kickertool-Cache der Deutschland-Wertung (`--kickertool-cache`), zugeordnet über
  die Lizenz.
- **Namen**: `splitName` trennt „Nachname, Vorname“ am **letzten** Komma
  („Von der Heyde, geb. Butke, Tobias“). `--names`/`--merges` wenden
  `player-names.tsv`/`player-merges.tsv` an.
- Exit-Code 2 = einzelne Seiten konnten nicht geladen werden, der Rest ist gespeichert.

Die Parser sind ein zeilengenauer Port von `legacy/scraper/league.cpp`/`tournament.cpp`
(inklusive gumbo-Eigenheiten in `html.ts`). Nicht „aufräumen“, ohne
`npm run validate:scrape` und die Paritätsprüfung laufen zu lassen.

### Neuen SportsManager-Verband anbinden

1. Eintrag in `sites.ts` (Basis-URL, Turnierübersicht, ggf. `leagueMenus`).
2. `npm run sources:discover -- sources/<id>-league.sources <id>` erzeugt die Ligaquellen.
3. Erstabzug mit `-t all --licenses --licenses-max 100000` (dauert Stunden).
4. Weiter wie in docs/architektur.md („Neue Wertung“).

## Bayern: Sport-Director (`sportdirector.ts`)

```bash
npx tsx src/scraper/sportdirector.ts db-bayern.sqlite -t latest --refresh-days 45 --licenses-max 400
```

- Einstieg ist `/spieler/suche` (die Startseite des Sport-Director ist leer); dort steht
  das Saisonmenü. Saison → Ligen (`/liga/anzeigen/<id>`) → Spielberichte
  (`/spielbericht/anzeigen/<id>`).
- Zwei Layouts: neu (`table#block1doppel`, Anzeigetafel) und alt bis ca. 2020
  (`table#einzel16`, Mannschaften als `<h2>`).
- Spielberichte nennen Namen abgekürzt („Wolfrum, A.“); die vollen Namen stehen in der
  Statistik (`H1`/`G1` …). Zuordnung je Mannschaft über die Abkürzung. Ist sie
  mehrdeutig (zwei „Schneider, J.“), wird das Spiel ausgelassen (ca. 0,8 %; die
  eindeutige Zuordnung stünde nur im PDF des Spielberichts).
- Spiele ohne Gegner („Fehlender Gastspieler“) werden ausgelassen.
- Keine Spieler-Ids an der Quelle: Id fortlaufend, **voller Name = Person**.
- Lizenzen über die Spielersuche (`?nachname=…&vorname=…`), genau ein Treffer mit
  gleichem Namen. Die Suche sperrt nach einigen Dutzend Anfragen kurz: 3 s Pause, bei
  einer Seite ohne Ergebnis 60 s warten und einmal wiederholen, sonst für diesen Lauf
  aufhören. „Keine Spielernummer gefunden“ ist das einzige echte „ohne Lizenz“.
- Keine Turniere (die alten Joomla-Turniere 2016–2022 zeigen nur Platzierungen).

## Deutschland-Wertung (`national.ts`)

```bash
npx tsx src/scraper/national.ts db-de.sqlite --cache de-cache.sqlite \
  --region berlin:Berlin=db-tfvb.sqlite --region mtfv=db-mtfv.sqlite ...
```

- Wird bei jedem Lauf **komplett neu** gebaut. Quellen: alle beendeten Turniere des
  DTFB-Kalenders (Kickertool, im Cache gehalten) und alle LV-Datenbanken.
- Personen werden über die **Spielernummer** zusammengeführt (docs/lizenznummern.md).
  Gezählt werden nur Spiele, in denen **alle** Beteiligten eine Nummer haben.
- **Zuordnung über den Namen** (`matchByName`): Fehlt jemandem im Verband die Nummer,
  bekommt er die Nummer der einen Person in Deutschland mit genau diesem vollen Namen.
  Nicht bei mehreren Nummern zu dem Namen, nicht bei einem zweiten Profil gleichen
  Namens im Verband, und bei häufigen Nachnamen (≥ 6 verschiedene Vornamen,
  `COMMON_LAST_NAME`) nur mit einer Nummer des eigenen Verbands (`REGION_PREFIXES`).
- Ein LV-Spiel, das auch in einem Kickertool-Turnier steht (gleiche Teams, ±1 Tag), zählt
  nur einmal (aus Kickertool).
- Namen kommen bevorzugt aus der LV-Datenbank (dort greifen Löschwünsche), sonst aus
  Kickertool. Die Reihenfolge der `--region`-Angaben ist die Priorität.

## Bekannte Grenzen

- Ältere Spiele vor etwa 2019 fehlen teils (wheeland hatte zusätzliche Quellen).
- Spieler:innen, deren Profil gelöscht wurde, haben keine Lizenz → nur über den Namen.
- Mecklenburg-Vorpommern fehlt (keine Spieldaten).
