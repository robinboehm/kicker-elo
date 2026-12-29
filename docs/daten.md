# Daten

## Datenbanken

| Datei | Wertung | Geschrieben von |
|---|---|---|
| `db-tfvb.sqlite` | Berlin (TFVB) | `main.ts -s tfvb` |
| `db-<id>.sqlite` | Landesverband `<id>` (`mtfv`, `hamburg`, `nrw`, …) | `main.ts -s <id>`, Bayern: `sportdirector.ts` |
| `db-gesamt.sqlite` | **Die Wertung der Seite** (`/de/`): alle Spieler:innen, Landesverbände als Filter | `national.ts --all-players` (jeder Lauf neu) |
| `db-de.sqlite` | Bis 12/2026 die Deutschland-Wertung (nur mit Spielernummer); wird noch gebaut, aber nicht mehr angezeigt | `national.ts` (jeder Lauf neu) |
| `de-cache.sqlite` | Kickertool-Cache (DTFB-Kalender ab 2025, kompakte Spiele je Disziplin) | `national.ts`, `import-kickertool.ts` |

Alle Wertungs-Datenbanken haben dasselbe Schema (aus dem C++-Original übernommen und
erweitert, angelegt in `src/scraper/database.ts`):

| Tabelle | Inhalt |
|---|---|
| `players` | `id`, `firstName`, `lastName`. Id = Spieler-Id der Quelle (tfvb.de-Profil); Deutschland: aus der Lizenz (`LL*100000+NNNN`); Bayern: fortlaufend vergeben (gleicher voller Name = gleiche Person) |
| `competitions` | Wettbewerb: `tfvbId` (Id an der Quelle), `type` (1 Liga, 3 Turnier, siehe `src/types/database.ts`), `name`, Datum (`year`, `month`, `day`, `unixTimestamp`) |
| `matches` | Spiel: `competition_id`, `position` (Reihenfolge im Bericht), `type` (1 Einzel, 2 Doppel), `score1`/`score2`, Spieler `p1`/`p11` (Team 1) und `p2`/`p22` (Team 2), `p11`/`p22` = 0 im Einzel |
| `played_matches` | Ein Eintrag je Spieler und Spiel (abgeleitet, von `recompute` neu geschrieben) |
| `elo_separate`, `elo_combined` | ELO **vor** dem Spiel (`rating`) und Änderung (`change`) je `played_match_id`; getrennt (Einzel/Doppel) und kombiniert |
| `elo_current` | Aktuelle Werte je Spieler (`single`, `double`, `combined`) |
| `player_vs_player_stats` | Bilanzen und ELO-Salden gegeneinander und miteinander |
| `unrated_matches` | Turnierspiele mit Spieler:innen ohne Profil (nur Anzeige, keine ELO) |
| `placements` | Endplatzierungen von Turnieren |
| `tournament_draws` | Unentschieden in Turnieren (Quelle: Kickertool) |
| `kickertool_games`, `kickertool_tournaments` | Zuordnung von Kickertool-Spielen zu gespeicherten Turnierspielen |
| `player_licenses` | DTFB-Lizenz je Spieler (`license` oder NULL) und wann zuletzt gesucht (`checked_at`); entsteht beim ersten Lauf mit `--licenses` |
| `national_sources` | Nur Deutschland: aus welcher LV-Datenbank (Region + Id) Name und Profil stammen |
| `player_regions` | Nur `db-gesamt`: Landesverbände je Spieler (Filter der Rangliste) |
| `regional_players` | Nur `db-gesamt`: jedes Profil jedes Landesverbands (Region + alte Id) → Spieler hier (0: keiner); für die Weiterleitungen der alten Seiten und `/api/berlin-ids.json` |

Abgeleitete Tabellen (`played_matches`, `elo_*`, `player_vs_player_stats`) werden immer
komplett aus `matches` neu berechnet. `npm run verify:elo -- <db>` prüft, dass sie zu
`matches` passen.

## Wo die Daten liegen

Datenbanken sind **nicht** im Git (`.gitignore`: `/db-*.sqlite*`). Sie liegen gezippt
(`*.sqlite.gz`) im **privaten** Repo `robinboehm/kicker-elo-data`:

- **Release `database`**: der aktuelle Stand, von den Workflows nach jedem Lauf
  hochgeladen (`.github/scripts/data.sh put`). Dazu `db-tfvb.previous.sqlite.gz`
  (Stand vor dem letzten Lauf) und `changes.json`.
- **Branch `seed`**: Startdaten, von Hand abgelegt (Erstabzüge neuer Verbände,
  korrigierte Datenbanken). `data.sh get` nimmt ein Asset aus dem Release, sonst aus
  `seed`, sonst aus dem öffentlichen Release dieses Repos (nur Berlin, historisch).

Die Workflows erreichen das private Repo über das Secret `DATA_TOKEN_KICKER_ELO`
(im Workflow als `DATA_TOKEN`). Ohne Token arbeiten sie nur mit Berlin im öffentlichen
Release.

### Lokal arbeiten

```bash
# Berlin (öffentlich)
gh release download database --pattern db-tfvb.sqlite.gz && gunzip db-tfvb.sqlite.gz
# Landesverbände/Deutschland: nur mit Zugriff auf das private Repo
gh release download database --repo robinboehm/kicker-elo-data --pattern 'db-*.sqlite.gz'
```

### Eine Datenbank von Hand ersetzen (z. B. nach einem Erstabzug)

1. Lokal scrapen, `npm run verify:elo -- db-<id>.sqlite`, `VACUUM`.
2. `gzip -9 -c db-<id>.sqlite > <kicker-elo-data>/db-<id>.sqlite.gz`, `gzip -t` prüfen,
   Dateigröße prüfen (nicht 0 Byte!), in den Branch `seed` committen und pushen.
3. Ist die Datenbank schon im Release, gewinnt das Release: dann das Release-Asset
   löschen oder ersetzen, sonst wird `seed` nicht gelesen.
4. `update.yml` starten, bei vielen geänderten Spielen mit `notify=false`.

Vor jedem Push ins Daten-Repo prüfen, dass es privat ist
(`gh api repos/robinboehm/kicker-elo-data --jq .private`).

## Eingabedateien (`sources/`)

| Datei | Format |
|---|---|
| `<site>-league.sources` | Eine Liga-Übersichts-URL je Zeile (`task=veranstaltung&veranstaltungid=…`), `#` = Kommentar. Neue Saisons: `npm run sources:discover -- <datei> [site]` |
| `kickertool.sources` | Kickertool-Orte Berlins (Slug je Zeile), nur für Unentschieden |
| `player-names.tsv` | `id<TAB>Vorname<TAB>Nachname`: Namen, die immer gewinnen (Datenschutz, Namenswechsel) |
| `player-merges.tsv` | `alte Id<TAB>behaltene Id  # Grund`: doppelte Profile einer Person |
| `kickertool-turniere.tsv` | Kickertool-Id, TAB, `+`/`-`: einzelne Turniere für die Landesverbände dazunehmen oder weglassen |
| `kickertool-veranstalter.tsv` | Name der Kickertool-Ergebnisseite, TAB, Wertung oder `-`: Verband eines Veranstalters von Hand |
| `kategorien/<id>.tsv` | `<wertung>:<id>` oder Spielernummer, TAB, `+`/`-`, `# Grund`: Korrekturen der Kategorien Damen/Junioren/Senioren (docs/website.md) |
| `dtfb-league.sources` | DTFB-Ligen (gehören nicht in die Berliner Wertung) |
