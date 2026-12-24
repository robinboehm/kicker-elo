import { existsSync } from 'node:fs';
import { BM_NAME } from './database/wrapped';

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
  /** Kicker Wrapped (/players/<id>/wrapped/<year>/); the Telegram bot exists only for Berlin */
  wrapped?: boolean;
  telegram?: boolean;
  /** for texts: "Top 5 % Berlins", "im Saarland", "aus Berliner Liga und Turnieren" */
  genitive: string;
  locative: string;
  adjective?: string;
  /**
   * The championship shown in the Wrapped: competition names, group 1 the event
   * ("Berliner Meisterschaften 2026"), group 2 the discipline ("Herren Doppel").
   */
  championship?: { pattern: RegExp; short: string; title: string };
  /** "seit …" over the ranking; default: the first year with games */
  sinceYear?: number;
}

export const REGIONS: Region[] = [
  { id: 'berlin', name: 'Berlin', base: '/berlin', db: './db-tfvb.sqlite', hidden: false, source: 'tfvb.de', wrapped: true, telegram: true, sinceYear: 2007,
    genitive: 'Berlins', locative: 'in Berlin', adjective: 'Berliner',
    championship: { pattern: BM_NAME, short: 'BM', title: 'Berliner Meistertitel' } },
  { id: 'mtfv', name: 'Mitteldeutschland', base: '/mtfv', db: './db-mtfv.sqlite', hidden: true, source: 'mtfv.de', wrapped: true,
    genitive: 'Mitteldeutschlands', locative: 'in Mitteldeutschland',
    championship: { pattern: /^(MTFV Landesmeisterschaft(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  // the other DTFB Landesverbände: each appears once a crawler fills its database (db-<id>.sqlite)
  { id: 'hamburg', name: 'Hamburg', base: '/hamburg', db: './db-hamburg.sqlite', hidden: true, source: 'kickern-hamburg.de', wrapped: true,
    genitive: 'Hamburgs', locative: 'in Hamburg',
    championship: { pattern: /^((?:\d+\.\s*)?(?:Hamburger|Landes)meisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'nrw', name: 'Nordrhein-Westfalen', base: '/nrw', db: './db-nrw.sqlite', hidden: true, source: 'nwtfv.com', wrapped: true,
    genitive: 'Nordrhein-Westfalens', locative: 'in Nordrhein-Westfalen',
    championship: { pattern: /^((?:\d+\.\s*)?(?:NRW[- ]|Landes|Westdeutsche\s)[Mm]eisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'niedersachsen', name: 'Niedersachsen', base: '/niedersachsen', db: './db-niedersachsen.sqlite', hidden: true, source: 'ntfv.de', wrapped: true,
    genitive: 'Niedersachsens', locative: 'in Niedersachsen',
    championship: { pattern: /^((?:\d+\.\s*)?(?:Niedersachsen|Landes)meisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'saarland', name: 'Saarland', base: '/saarland', db: './db-saarland.sqlite', hidden: true, source: 'stfv.de', wrapped: true,
    genitive: 'des Saarlands', locative: 'im Saarland',
    championship: { pattern: /^(Saarlandmeisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'schleswig-holstein', name: 'Schleswig-Holstein', base: '/schleswig-holstein', db: './db-schleswig-holstein.sqlite', hidden: true, source: 'tfvsh.de', wrapped: true,
    genitive: 'Schleswig-Holsteins', locative: 'in Schleswig-Holstein',
    championship: { pattern: /^(Landesmeisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'bremen', name: 'Bremen', base: '/bremen', db: './db-bremen.sqlite', hidden: true, source: 'kickern-bremen.de', wrapped: true,
    genitive: 'Bremens', locative: 'in Bremen',
    championship: { pattern: /^(Landesmeisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'hessen', name: 'Hessen', base: '/hessen', db: './db-hessen.sqlite', hidden: true, source: 'tfvh.de', wrapped: true,
    genitive: 'Hessens', locative: 'in Hessen',
    championship: { pattern: /^(Landesmeisterschaft(?:en)?(?:\s+Tfvh)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'baden-wuerttemberg', name: 'Baden-Württemberg', base: '/baden-wuerttemberg', db: './db-baden-wuerttemberg.sqlite', hidden: true, source: 'tfvbw.de', wrapped: true,
    genitive: 'Baden-Württembergs', locative: 'in Baden-Württemberg',
    championship: { pattern: /^(Landesmeisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'bayern', name: 'Bayern', base: '/bayern', db: './db-bayern.sqlite', hidden: true, source: 'btfv.de', wrapped: true,
    genitive: 'Bayerns', locative: 'in Bayern',
    championship: { pattern: /^((?:Bayerische|Landes)\s?[Mm]eisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'rheinland-pfalz', name: 'Rheinland-Pfalz', base: '/rheinland-pfalz', db: './db-rheinland-pfalz.sqlite', hidden: true, source: 'rptfv.de', wrapped: true,
    genitive: 'von Rheinland-Pfalz', locative: 'in Rheinland-Pfalz',
    championship: { pattern: /^(Landesmeisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'mecklenburg-vorpommern', name: 'Mecklenburg-Vorpommern', base: '/mecklenburg-vorpommern', db: './db-mecklenburg-vorpommern.sqlite', hidden: true, source: 'tlvmv.de', wrapped: true,
    genitive: 'Mecklenburg-Vorpommerns', locative: 'in Mecklenburg-Vorpommern',
    championship: { pattern: /^(Landesmeisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'de', name: 'Deutschland', base: '/de', db: './db-de.sqlite', hidden: true, source: 'Kickertool und den Landesverbänden', national: true,
    genitive: 'Deutschlands', locative: 'in Deutschland' },
];

export const DEFAULT_REGION = REGIONS[0];

/** Regions whose database exists (a build without e.g. db-mtfv.sqlite just leaves it out). */
export const builtRegions = () => REGIONS.filter((r) => existsSync(r.db));
export const otherRegions = () => builtRegions().filter((r) => r !== DEFAULT_REGION);
export const regionById = (id: string) => REGIONS.find((r) => r.id === id);

/**
 * Owner of a player number by its first two digits ("Nationale Spielernr.").
 * Only confirmed codes are named; docs/lizenznummern.md lists all, with the evidence.
 */
export const LANDESVERBAENDE: Record<string, string> = {
  '00': 'Bayern (BTFV)',
  '01': 'Baden-Württemberg (TFVBW)',
  '02': 'Berlin (TFVB)',
  '05': 'Hamburg (TFVHH)',
  '06': 'Hessen (TFVH)',
  '07': 'Saarland (STFV)',
  '08': 'Niedersachsen (NTFV)',
  '10': 'Nordrhein-Westfalen (NWTFV)',
  '11': 'Rheinland-Pfalz (RPTFV)',
  '12': 'Mitteldeutschland (MTFV)',
  '14': 'Schleswig-Holstein (TFVSH)',
  '15': 'Mitteldeutschland (MTFV)',
  '42': 'Komm Kickern (App)',
  '50': 'Bremen',
};
/** Numbers people create themselves in the Komm Kickern app: no DTFB license */
export const APP_PREFIXES = ['42'];
export const lvName = (lv: string) => LANDESVERBAENDE[lv] ?? `Landesverband ${lv}`;
