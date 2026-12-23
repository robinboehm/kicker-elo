import { existsSync } from 'node:fs';

/**
 * The ratings ("Wertungen") the site shows, each from its own database with
 * the same schema. Berlin is the default and keeps the root URLs (/players/<id>/),
 * the others live under their base path (/mtfv/players/<id>/).
 *
 * hidden: built and reachable by URL, but not in the switcher and not indexed
 * (until the Landesverband / DTFB agreed).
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
  { id: 'de', name: 'Deutschland', base: '/de', db: './db-de.sqlite', hidden: true, source: 'Kickertool und den Landesverbänden', national: true },
];

export const DEFAULT_REGION = REGIONS[0];

/** Regions whose database exists (a build without e.g. db-mtfv.sqlite just leaves it out). */
export const builtRegions = () => REGIONS.filter((r) => existsSync(r.db));
export const otherRegions = () => builtRegions().filter((r) => r !== DEFAULT_REGION);
export const regionById = (id: string) => REGIONS.find((r) => r.id === id);

/**
 * DTFB Landesverbände by the first two digits of the license number
 * ("Nationale Spielernr."). Only codes that are confirmed are named.
 */
export const LANDESVERBAENDE: Record<string, string> = {
  '02': 'Berlin (TFVB)',
  '12': 'Mitteldeutschland (MTFV)',
};
export const lvName = (lv: string) => LANDESVERBAENDE[lv] ?? `Landesverband ${lv}`;
