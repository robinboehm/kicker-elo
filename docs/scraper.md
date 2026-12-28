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
- Keine Turniere auf btfv.de (die alten Joomla-Turniere 2016–2022 zeigen nur
  Platzierungen); die Turniere kommen aus Kickertool (nächster Abschnitt).

## Kickertool-Turniere für die Landesverbände (`kickertool-tournaments.ts`)

```bash
npx tsx src/scraper/import-kickertool.ts db-bayern.sqlite --cache de-cache.sqlite --region bayern
```

Läuft in `scrape-landesverband.sh` nach jedem Verbandslauf (nicht für Berlin: dort zählen
weiter nur die TFVB-Turniere). Holt aus dem Kickertool-Cache der Deutschland-Wertung die
Turniere, die die Verbandsseite nicht hat; für Bayern sind das alle Turniere.

- **Welche:** Name enthält Challenger oder Mini-Challenger („Herbstchallenger“,
  „Minichallenger_MDYP_19“; nicht „DoDo BYP (kein Challenger)“) oder ist eine
  Landesmeisterschaft („Bayerische Meisterschaft 2026“, „NRW Landesmeisterschaft“; keine
  Vereins-, Stadt-, Hochschul- oder Deutsche Meisterschaft). DYPs, Monster-DYPs und
  Spaßturniere zählen nicht. Einzelne Turniere von Hand: `sources/kickertool-turniere.tsv`.
- **Welcher Verband:** der des Veranstalters (Kickertool-Ergebnisseite): die Spielernummer,
  die die meisten Spieler:innen aller seiner Turniere haben, wenn mindestens die Hälfte
  überhaupt eine Nummer hat (sonst keiner: ausländische Veranstalter, reine Freizeitrunden).
  Abweichungen von Hand: `sources/kickertool-veranstalter.tsv` (z. B. TFC Osnabrück →
  Niedersachsen, KickerClub München → Bayern).
- **Nicht doppelt:** hat die Verbandsseite am selben Tag (±1) schon mindestens 30 % der
  Paarungen (über Spielernummer oder vollen Namen), bleibt das Turnier weg und ein früher
  importiertes wird wieder entfernt.
- **Personen:** über die Spielernummer zum vorhandenen Profil, sonst über den eindeutigen
  vollen Namen, sonst ein neues Profil (Ids ab 90.000.000; Lizenzsuche überspringt sie).
  Spiele mit Platzhaltern („Teilnehmer X“, „Gast 3“) oder Namenlosen bleiben weg.
- **Gespeichert** je Disziplin („Bayerische Meisterschaft 2026 (BTFV e.V.): Dameneinzel“)
  mit negativer `tfvbId`, Ergebnis 1:0 bzw. 1:1 (Unentschieden). „Mini“ im Namen halbiert
  den k-Faktor wie bei den Verbandsturnieren; fehlt es, wird „(Mini-Challenger)“ angehängt.
- Die Deutschland-Wertung liest diese Turniere nicht aus der LV-Datenbank, sondern direkt
  aus Kickertool.

## Deutschland-Wertung (`national.ts`)

```bash
npx tsx src/scraper/national.ts db-de.sqlite --cache de-cache.sqlite \
  --region berlin:Berlin=db-tfvb.sqlite --region mtfv=db-mtfv.sqlite ...
```

- Wird bei jedem Lauf **komplett neu** gebaut. Quellen: alle beendeten Turniere des
  DTFB-Kalenders (Kickertool, im Cache gehalten) und alle LV-Datenbanken.
- Personen werden über die **Spielernummer** zusammengeführt (docs/lizenznummern.md).
  Gezählt werden nur Spiele, in denen **alle** Beteiligten eine Nummer haben. Kickertool-Spiele
  mit mindestens einer Person mit und einer ohne Nummer stehen als **nicht gewertet** in
  `unrated_matches` (nur Anzeige; in der Vorschau `gesamt` nur, wenn das Turnier nicht schon
  über einen Landesverband gezählt wird).
- In der Vorschau `gesamt` kommen dazu die nicht gewerteten Spiele der Landesverbände (Person
  ohne Spielerprofil dort, nur Name), an ihrer Stelle zwischen den gewerteten Spielen. Steht
  dasselbe Spiel (gleiche Namen, ±1 Tag) in Kickertool gewertet, bleibt es weg; steht es dort
  nicht gewertet, wird es nur aus dem Landesverband gezeigt.
- **Zuordnung über den Namen** (`matchByName`): Fehlt jemandem im Verband die Nummer,
  bekommt er die Nummer der einen Person in Deutschland mit genau diesem vollen Namen.
  Nicht bei mehreren Nummern zu dem Namen, nicht bei einem zweiten Profil gleichen
  Namens im Verband, und bei häufigen Nachnamen (≥ 6 verschiedene Vornamen,
  `COMMON_LAST_NAME`) nur mit einer Nummer des eigenen Verbands (`REGION_PREFIXES`).
- Ein LV-Spiel, das auch in einem Kickertool-Turnier steht (gleiche Teams, ±1 Tag), zählt
  nur einmal (aus Kickertool).
- Kickertool-Turniere werden **je Disziplin** gespeichert („…: Dameneinzel“), so greift
  auch dort die Kategorie-Erkennung.
- **Cache-Format 3**: zusätzlich die DTFB-Kategorien jeder Person (`women`/`men`, `senior`,
  `junior` aus der Spielerdatenbank), als dritte Spalte im Namen; landen in der Tabelle
  `dtfb_categories` der Deutschland-Datenbank.
- **Cache-Format 2** (`de-cache.sqlite`, Spalten `disciplines`, `v`): alle Spiele mit
  Disziplin, auch mit Spieler:innen ohne Nummer (Kickertool-Id, Name in `names`, für die
  Landesverbände). Ältere Einträge werden nach und nach neu geladen (`--upgrade-max`,
  2500 je Lauf).
- Namen kommen bevorzugt aus der LV-Datenbank (dort greifen Löschwünsche), sonst aus
  Kickertool. Die Reihenfolge der `--region`-Angaben ist die Priorität.

### Vorschau: eine Wertung für alle (`--all-players`, `/gesamt/`)

```bash
npx tsx src/scraper/national.ts db-gesamt.sqlite --cache de-cache.sqlite --no-fetch --all-players \
  --region berlin:Berlin=db-tfvb.sqlite --region mtfv=db-mtfv.sqlite ...
```

Dieselbe Rechnung wie Deutschland, aber mit **allen** Spielen der Landesverbände, auch mit
Spieler:innen ohne Spielernummer. Ziel: ein ELO-Wert je Person, Landesverband und Kategorie
nur noch als Filter.

- Ohne Nummer ist eine Person **je Verband** eine eigene Person; über Verbandsgrenzen wird
  nicht über den Namen zusammengeführt (zu viele „Christian Müller“). Id:
  `1e9 * (Position in REGIONS + 1) + Id im Verband` (`regionalPlayerId`), Berlin 108 →
  1000000108. Lizenzen bleiben `LL*100000+NNNN`.
- Aus Kickertool kommen die Spiele, in denen alle eine Nummer haben (wie bei Deutschland).
  Spiele mit Personen ohne Nummer liefern die in die Verbände importierten Kickertool-Turniere
  (`tfvbId < 0`); sie landen im selben Wettbewerb wie die übrigen Spiele des Turniers.
- Tabelle `player_regions` (Spieler → Landesverband) für den Filter: mit Nummer nach dem
  Präfix (`regionsOfLicense`; `08` → Niedersachsen, oder Bremen, wenn die Person in der
  Bremer Datenbank steht), ohne Nummer der eigene Verband. App-Nummern (`42`) haben keinen.
- `update.yml` baut sie nach Deutschland aus demselben Cache (`db-gesamt.sqlite.gz`, nur im
  privaten Repo). Rund 1,25 Mio. Spiele, 18.000 Personen (Stand 12/2026).

## Bekannte Grenzen

- Ältere Spiele vor etwa 2019 fehlen teils (wheeland hatte zusätzliche Quellen).
- Spieler:innen, deren Profil gelöscht wurde, haben keine Lizenz → nur über den Namen.
- Mecklenburg-Vorpommern fehlt (keine Spieldaten).
