/**
 * Änderungen an Kicker ELO, ein Eintrag pro Tag (neueste zuerst), für Besucher:innen
 * geschrieben: was neu ist und was sich geändert hat, keine internen Details.
 * Shown on /aenderungen/. Add new days at the top.
 */
export interface ChangelogDay {
  /** yyyy-mm-dd */
  date: string;
  items: string[];
}

export const CHANGELOG: ChangelogDay[] = [
  {
    date: '2027-01-02',
    items: [
      'Telegram meldet nur noch neue Spiele; reine Nachträge (kleine ELO-Verschiebungen durch korrigierte alte Spiele) kommen nicht mehr als Nachricht.',
      'Fehler behoben: Telegram konnte die Änderungen des vorigen Updates statt des aktuellen verschicken.',
    ],
  },
  {
    date: '2026-12-31',
    items: [
      'Telegram-Nachrichten nennen jetzt je Turnier Datum, Name, Spiele und den Endplatz (bei KO-Runden mit Profi/Amateur die Gruppe).',
      'Telegram meldet nur noch Spiele der letzten 30 Tage als neu; nachgetragene alte Spiele ändern nur die ELO.',
      'Fehler behoben: Die Benachrichtigung konnte die Änderungen des vorigen Updates verschicken und neue Spiele auslassen.',
    ],
  },
  {
    date: '2026-12-29',
    items: [
      'Eine Wertung für alle: Es gibt nur noch eine ELO-Rangliste für ganz Deutschland. Jede:r hat überall denselben ELO-Wert; die Landesverbände sind ein Filter („Landesverband: Berlin“) mit eigener Platzierung.',
      'Alle Spiele aus den Landesverbänden und aus Kickertool fließen in diese eine Wertung, auch von Spieler:innen ohne DTFB-Spielernummer.',
      'Alte Adressen leiten weiter: /berlin/ und die anderen Verbände führen zur gefilterten Rangliste, alte Spielerseiten und Wrapped-Links zur selben Person in der neuen Wertung.',
      'Kicker Wrapped gibt es für alle, mit einer eigenen Folie für jede Landesmeisterschaft (bisher nur die Berliner Meisterschaften).',
      'Telegram-Bot: Er antwortet jetzt aus der einen Wertung und kennt alle Spieler:innen, nicht nur aus Berlin. „Per Telegram folgen“ steht auf jeder Spielerseite; bestehende Abos laufen weiter.',
      'Neue Seite „Änderungen“ (diese Seite) und die Versionsnummer im Footer.',
      'Turniere, die es bei Kickertool und beim Landesverband gibt, stehen auf der Spielerseite nur noch einmal, mit allen Spielen.',
    ],
  },
  {
    date: '2026-12-28',
    items: [
      'Spielerseite: Spiele, die nicht gewertet werden (z. B. mit oder gegen Personen ohne Spielerprofil), stehen jetzt auch in der Deutschland-Wertung, grau markiert.',
    ],
  },
  {
    date: '2026-12-27',
    items: [
      'Nicht gewertete Spiele sind als „nicht gewertet“ markiert, mit einem kleinen Info-i: Beim Darüberfahren mit der Maus oder Antippen auf dem Handy steht, warum das Spiel nicht zählt.',
      'Vorschau einer gemeinsamen Wertung für alle Spieler:innen, mit dem Landesverband als Filter.',
    ],
  },
  {
    date: '2026-12-26',
    items: [
      'Kategorien: Ob jemand bei Damen, Senioren oder Junioren steht, entscheidet jetzt in erster Linie die DTFB-Spielerdatenbank. So stehen z. B. Senioren nicht mehr in der Damen-Liste.',
    ],
  },
  {
    date: '2026-12-25',
    items: [
      'Challenger, Mini-Challenger und Landesmeisterschaften aus Kickertool zählen jetzt auch in den Wertungen der Landesverbände, z. B. die Bayerische Meisterschaft.',
      'Unentschieden in Berliner Turnieren werden genauer erkannt.',
    ],
  },
  {
    date: '2026-12-24',
    items: [
      'Neue Startseite mit Karte der Landesverbände, Namenssuche über alle Wertungen und den Top 5 Deutschlands je Kategorie.',
      'Alle Landesverbände sind öffentlich.',
      'Berlin liegt unter /berlin/; alte Links leiten weiter.',
      'Ranglisten-Filter für Damen, Herren, Junioren und Senioren.',
      'Deutschland-Wertung: Spieler:innen ohne Spielernummer werden über den vollen Namen zugeordnet, wenn er eindeutig ist.',
      'Mehr Daten: Classic-Ligen im Saarland, Ligen der Region Hannover, ältere Spielberichte aus Bayern.',
      'Die Seite funktioniert auf schmalen Handys (ab 320 px) ohne waagerechtes Scrollen.',
    ],
  },
  {
    date: '2026-12-23',
    items: [
      'Mehrere Wertungen: alle Landesverbände und Deutschland, jeweils mit eigener Rangliste.',
      'Deutschland-Wertung aus den Turnieren des DTFB-Kalenders (Kickertool) und den Landesverbänden.',
      'Kicker Wrapped für alle Wertungen, Gegner-ELO in der Spielerliste, Impressum.',
      'Die Daten werden morgens, nachmittags und nachts aktualisiert.',
    ],
  },
  {
    date: '2026-12-22',
    items: [
      'Spielerseite: Ranglistenplatz, höchster bisher erreichter ELO-Wert und ein übersichtlicheres Diagramm.',
      'Unentschieden in Turnieren werden aus Kickertool übernommen.',
      'Telegram-Bot: Hinweis auf der Startseite und „Per Telegram folgen“ auf jeder Spielerseite.',
    ],
  },
  {
    date: '2026-12-21',
    items: [
      'Turnierspiele mit Personen ohne Spielerprofil werden angezeigt (ohne ELO-Wertung).',
      'Rangliste: Standardmäßig nur aktive Spieler:innen (letzte 12 Monate), Sortierung nach Anzahl der Spiele.',
      'Kicker Wrapped: bestes und schlechtestes Spiel des Jahres, Berliner Meisterschaften, größte Verbesserung.',
      'Info-Seite: wie Einzel und Doppel in die Kombi-ELO eingehen.',
    ],
  },
  {
    date: '2026-12-20',
    items: [
      'Start von Kicker ELO unter elo.tfcb.de als Nachfolger von wheeland.de/elo, mit derselben ELO-Berechnung wie das Original.',
      'Rangliste mit Suche, Spielerseiten mit allen Spielen, Info-Seite, mobile Ansicht.',
      'Kicker Wrapped: der persönliche Jahresrückblick mit Zeitmaschine.',
      'Nächtliche Aktualisierung, JSON-Schnittstelle und Telegram-Bot.',
    ],
  },
];
