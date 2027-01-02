# Betrieb

## Workflows (`.github/workflows/`)

| Workflow | Auslöser | Was er tut |
|---|---|---|
| `ci.yml` | jeder Push / PR | `npm test`, `npm run typecheck`, Paritätsprüfung gegen `baseline/db-tfvb-cpp.sqlite` |
| `site.yml` | Push auf `master` mit Änderungen an der Seite, von Hand, oder als letzter Schritt von `update.yml` | Lädt alle Datenbanken (`data.sh get`), baut die Seite, deployt auf GitHub Pages |
| `update.yml` | 3× täglich (03:17, 07:47, 17:47 UTC) und von Hand | Berlin scrapen → prüfen → `changes.json` → hochladen; dann alle Landesverbände (`scrape-landesverband.sh`), dann Deutschland (`national.ts`); dann `site.yml`; dann n8n-Webhook für Telegram |

`update.yml` läuft etwa 70 Minuten, der Seitenbau etwa 15. Landesverbände und
Deutschland dürfen scheitern, ohne Berlin aufzuhalten (`continue-on-error`, eigenes
`timeout` je Verband: 30 Minuten, bei `lv_seasons=all` 60).

### Manuelle Läufe

```bash
# Normaler Lauf ohne Telegram-Nachrichten (immer, wenn viele alte Spiele sich ändern)
gh api -X POST repos/robinboehm/kicker-elo/actions/workflows/update.yml/dispatches \
  -f ref=master -f 'inputs[notify]=false'

# Einen Verband mit allen Saisons neu lesen (korrigiert auch Turnierdaten)
gh api -X POST repos/robinboehm/kicker-elo/actions/workflows/update.yml/dispatches \
  -f ref=master -f 'inputs[notify]=false' -f 'inputs[lv_sites]=mtfv' -f 'inputs[lv_seasons]=all'

# Nur die Seite neu bauen
gh api -X POST repos/robinboehm/kicker-elo/actions/workflows/site.yml/dispatches -f ref=master
```

Eingaben von `update.yml`: `refresh_days` (45), `tournament_seasons` (Berlin, `23 24`),
`backfill_unrated`, `notify`, `lv_seasons` (`latest`/`all`), `lv_sites` (leer = alle).

## Secrets und Variablen

| Name | Zweck |
|---|---|
| `DATA_TOKEN_KICKER_ELO` | Token mit Schreibrecht auf `robinboehm/kicker-elo-data` (Datenbanken) |
| `N8N_WEBHOOK_URL` | Webhook des n8n-Workflows für Telegram |
| `CONTACT_EMAIL` (Variable, optional) | Kontakt auf der Info-Seite |

## Telegram

Der Bot (`src/telegram.ts`) läuft in n8n, nicht in diesem Repo; dort liegen auch die Abos.
Seit 29.12.2026 nutzt er die eine Wertung: n8n liest `https://elo.tfcb.de/de/changes.json`,
`/de/players.json`, `/de/api/ranking.json`, `/de/api/players/<id>.json` und
`/de/players/<id>/history.json`. Die Abos wurden mit `/api/berlin-ids.json` auf die neuen Ids
umgeschrieben; der Bot übersetzt damit auch alte Berliner Profil-Links, der Endpunkt muss also bleiben.
Die Adresse der Änderungen steht fest in n8n (`changesUrl` aus dem Webhook wird nicht ausgewertet).
Die Änderungen der einen Wertung schreibt `update.yml` als `/de/changes.json` (Vergleich mit der
`db-gesamt` des vorigen Laufs; Spiele über Tag, Spieler:innen und Ergebnis erkannt,
weil die Datenbank jedes Mal neu nummeriert wird). Als neu gelten nur Spiele der letzten 30 Tage.
Die Datei trägt die Nummer ihres Laufs (`run`). Der Job `notify` wartet, bis die Seite genau diese
Datei ausliefert (GitHub Pages braucht nach dem Deploy eine Weile), erst dann ruft er n8n; n8n
verschickt nichts, wenn `run` nicht zur Nummer im Webhook passt. Gemeldet werden nur gefolgte
Personen mit neuen Spielen; reine Nachträge (ELO-Änderung ohne neue Spiele, etwa weil alte
Spiele korrigiert wurden und sich das über die Gegner:innen fortpflanzt) werden nicht verschickt.

Jeder Landesverband legt seinen Stand vor dem Lauf als `db-<id>.previous.sqlite.gz` ab, damit
sich nachvollziehen lässt, welche Daten ein Lauf geändert hat.

## Fehlerbilder

| Symptom | Ursache / Abhilfe |
|---|---|
| `deploy-pages`: „Found 0 artifact(s)“ | Artefakt noch nicht gelistet; `site.yml` wartet und versucht es ein zweites Mal. Sonst `site.yml` neu starten |
| Lauf ohne Logs, „runner lost communication“ | GitHub-Störung; neu starten |
| Ein Verband fehlt nach dem Lauf | Timeout oder Seite nicht erreichbar; im Log des Schritts „Landesverbände – scrape“ nachsehen, ggf. mit `lv_sites=<id>` neu |
| Scraper Exit 2 | Einzelne Seiten nicht geladen; der Rest ist gespeichert, der nächste Lauf holt sie |
| `verify:elo` schlägt fehl | Abgeleitete Tabellen passen nicht zu `matches`: Datenbank nicht hochladen, Ursache suchen (Engine oder Schreibcode geändert?) |
| Bayern: wenige Lizenzen gefunden | Die Spielersuche von btfv.de sperrt kurz; der Crawler hört dann für den Lauf auf und macht beim nächsten weiter |
| Seltsames Turnierdatum (viele Turniere an einem Tag) | Turnierseite der Quelle falsch; Saisonübersicht gewinnt (außer `keepPageDates`), Lauf mit `lv_seasons=all` |
