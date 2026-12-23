import { existsSync } from 'node:fs';

/**
 * The ratings ("Wertungen") the site shows, each from its own database with
 * the same schema. Berlin is the default and keeps the root URLs (/players/<id>/),
 * the others live under their base path (/mtfv/players/<id>/).
 *
 * hidden: built and reachable by URL, but linked nowhere (not in the switcher,
 * no links from public pages) and not indexed, until the Landesverband / DTFB
 * agreed. The URLs can be guessed: this hides, it does not protect.
 */
export interface Region {
  id: string;
  /** shown in the switcher and titles */
  name: string;
  /** '' for the default region, else '/<id>' */
  base: string;
  db: string;
  hidden: boolean;
  /** where the games come from, for texts like "ohne Spielerprofil auf …" */
  source: string;
  /** Germany-wide rating: players identified by DTFB license, filter by Landesverband */
  national?: boolean;
  /** Kicker Wrapped and the Telegram bot exist only for Berlin so far */
  wrapped?: boolean;
  telegram?: boolean;
  /** "seit …" over the ranking; default: the first year with games */
  sinceYear?: number;
}

export const REGIONS: Region[] = [
  { id: 'berlin', name: 'Berlin', base: '', db: './db-tfvb.sqlite', hidden: false, source: 'tfvb.de', wrapped: true, telegram: true, sinceYear: 2007 },
  { id: 'mtfv', name: 'Mitteldeutschland', base: '/mtfv', db: './db-mtfv.sqlite', hidden: true, source: 'mtfv.de' },
  // the other DTFB Landesverbände: each appears once a crawler fills its database (db-<id>.sqlite)
  { id: 'hamburg', name: 'Hamburg', base: '/hamburg', db: './db-hamburg.sqlite', hidden: true, source: 'kickern-hamburg.de' },
  { id: 'nrw', name: 'Nordrhein-Westfalen', base: '/nrw', db: './db-nrw.sqlite', hidden: true, source: 'nwtfv.com' },
  { id: 'niedersachsen', name: 'Niedersachsen', base: '/niedersachsen', db: './db-niedersachsen.sqlite', hidden: true, source: 'ntfv.de' },
  { id: 'saarland', name: 'Saarland', base: '/saarland', db: './db-saarland.sqlite', hidden: true, source: 'stfv.de' },
  { id: 'schleswig-holstein', name: 'Schleswig-Holstein', base: '/schleswig-holstein', db: './db-schleswig-holstein.sqlite', hidden: true, source: 'tfvsh.de' },
  { id: 'bremen', name: 'Bremen', base: '/bremen', db: './db-bremen.sqlite', hidden: true, source: 'kickern-bremen.de' },
  { id: 'hessen', name: 'Hessen', base: '/hessen', db: './db-hessen.sqlite', hidden: true, source: 'tfvh.de' },
  { id: 'baden-wuerttemberg', name: 'Baden-Württemberg', base: '/baden-wuerttemberg', db: './db-baden-wuerttemberg.sqlite', hidden: true, source: 'tfvbw.de' },
  { id: 'bayern', name: 'Bayern', base: '/bayern', db: './db-bayern.sqlite', hidden: true, source: 'btfv.de' },
  { id: 'rheinland-pfalz', name: 'Rheinland-Pfalz', base: '/rheinland-pfalz', db: './db-rheinland-pfalz.sqlite', hidden: true, source: 'rptfv.de' },
  { id: 'mecklenburg-vorpommern', name: 'Mecklenburg-Vorpommern', base: '/mecklenburg-vorpommern', db: './db-mecklenburg-vorpommern.sqlite', hidden: true, source: 'tlvmv.de' },
  { id: 'de', name: 'Deutschland', base: '/de', db: './db-de.sqlite', hidden: true, source: 'Kickertool und den Landesverbänden', national: true },
];

export const DEFAULT_REGION = REGIONS[0];

/** Regions whose database exists (a build without e.g. db-mtfv.sqlite just leaves it out). */
export const builtRegions = () => REGIONS.filter((r) => existsSync(r.db));
export const otherRegions = () => builtRegions().filter((r) => r !== DEFAULT_REGION);
export const regionById = (id: string) => REGIONS.find((r) => r.id === id);

/**
 * DTFB Landesverbände by the first two digits of the license number
 * ("Nationale Spielernr."). Only codes that are confirmed are named: seen on
 * the player profiles of the Landesverband's own site (Bremen shows 08 and 50).
 */
export const LANDESVERBAENDE: Record<string, string> = {
  '02': 'Berlin (TFVB)',
  '05': 'Hamburg (TFVHH)',
  '06': 'Hessen (TFVH)',
  '07': 'Saarland (STFV)',
  '08': 'Niedersachsen (NTFV)',
  '10': 'Nordrhein-Westfalen (NWTFV)',
  '12': 'Mitteldeutschland (MTFV)',
  '14': 'Schleswig-Holstein (TFVSH)',
};
export const lvName = (lv: string) => LANDESVERBAENDE[lv] ?? `Landesverband ${lv}`;
