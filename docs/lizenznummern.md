# Spielernummern (Lizenzpräfixe)

Die Deutschland-Wertung führt Personen aus verschiedenen Quellen über ihre
Spielernummer zusammen (Kickertool-Turniere und Landesverbände). Eine Nummer hat
die Form `LL-NNNN`. Die ersten zwei Ziffern (`LL`) geben an, wer die Nummer
vergeben hat.

In der Datenbank der Deutschland-Wertung wird daraus die Spieler-ID
`LL * 100000 + NNNN`, z. B. `06-4134` → `604134` (`licenseId` in
`src/scraper/national.ts`). Die Namen der Präfixe stehen in `LANDESVERBAENDE` in
`src/regions.ts`; diese Datei ist die Übersicht mit Belegen.

| Präfix | Vergeben von | Beleg | Eigene Datenbank |
|---|---|---|---|
| 00 | Bayern (BTFV) | Spielersuche im Sport-Director (btfv.de) | `bayern` |
| 01 | Baden-Württemberg (TFVBW) | Spielerprofile auf tfvbw.de | `baden-wuerttemberg` |
| 02 | Berlin (TFVB) | Spielerprofile auf tfvb.de | `berlin` |
| 05 | Hamburg (TFVHH) | Spielerprofile auf kickern-hamburg.de | `hamburg` |
| 06 | Hessen (TFVH) | Spielerprofile auf tfvh.de | `hessen` |
| 07 | Saarland (STFV) | Spielerprofile auf stfv.de | `saarland` |
| 08 | Niedersachsen (NTFV) | Spielerprofile auf ntfv.de; auch Bremer Spieler:innen | `niedersachsen`, `bremen` |
| 10 | Nordrhein-Westfalen (NWTFV) | Spielerprofile auf nwtfv.com | `nrw` |
| 11 | Rheinland-Pfalz (RPTFV) | Spielerprofile auf rptfv.de | `rheinland-pfalz` |
| 12 | Mitteldeutschland (MTFV) | Spielerprofile auf mtfv.de | `mtfv` |
| 14 | Schleswig-Holstein (TFVSH) | Spielerprofile auf tfvsh.de | `schleswig-holstein` |
| 15 | Mitteldeutschland (MTFV) | Spielerprofile auf mtfv.de | `mtfv` |
| 42 | Komm Kickern (App) | Hinweis aus dem Projekt: Nummern, die sich Menschen in der App selbst anlegen; keine DTFB-Lizenz | – |
| 50 | Bremen | Spielerprofile auf kickern-bremen.de | `bremen` |

## Noch unklar

Diese Präfixe kommen in den Daten vor, sind aber keinem Verband sicher
zugeordnet. Die Anzahlen stammen aus der Deutschland-Wertung vom 24.12.2026.

| Präfix | Personen | Wo sie spielen |
|---|---|---|
| 04 | 6 | Bremer Liga, ein Turnier in Jena |
| 09 | 23 | Verstreut (Kickertool, Berlin, Schleswig-Holstein, Hessen, …) |
| 13 | 70 | Fast nur Mitteldeutschland (Halle, Leipzig): vermutlich ein älterer MTFV-Bereich |

Wer einen Präfix bestätigen kann (z. B. über ein Spielerprofil auf der Seite des
Verbands), trägt ihn in `LANDESVERBAENDE` in `src/regions.ts` und hier ein.
`REGION_PREFIXES` in `src/scraper/national.ts` gibt an, welche Präfixe zum
eigenen Verband einer Landesverbands-Datenbank zählen. Das braucht die
Zuordnung über den Namen bei häufigen Nachnamen.

## Spieler:innen ohne Nummer

Fehlt einer Person im Landesverband die Nummer (Profil gelöscht oder ohne
Nummer), bekommt sie die Nummer der einen Person in Deutschland mit genau
diesem vollen Namen. Das gilt nicht, wenn es mehrere Nummern zu diesem Namen
gibt, wenn ein zweites Profil gleichen Namens im selben Verband existiert oder
wenn es sich um einen häufigen Nachnamen handelt und die Nummer aus einem
anderen Verband stammt (`matchByName` in `src/scraper/national.ts`).
