import { existsSync } from 'node:fs';
import { BM_NAME, championshipOf, type ChampionshipMatcher } from './database/wrapped';

/**
 * The Landesverbände and the one rating ("de", since 12/2026). Until 12/2026 every
 * Landesverband was its own rating (/berlin/players/<id>/); now their databases feed
 * the one rating, they are its filter, and their old pages forward to it.
 * The start page (/) shows the Landesverbände on a map (verband, states, color).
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
  /**
   * One rating for everyone (preview): also players without license, one person per
   * Landesverband; the Landesverband filter comes from the table player_regions.
   */
  unified?: boolean;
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
  championship?: { pattern: ChampionshipMatcher; short: string; title: string };
  /** "seit …" over the ranking; default: the first year with games */
  sinceYear?: number;
  /** start page: the Verband (short name), the states it covers (ISO 3166-2 without "DE-"), map colour */
  verband?: string;
  states?: string[];
  area?: string;
  color?: string;
}

export const REGIONS: Region[] = [
  { id: 'berlin', name: 'Berlin', base: '/berlin', db: './db-tfvb.sqlite', hidden: false, source: 'tfvb.de', wrapped: true, telegram: true, sinceYear: 2007,
    verband: 'TFVB', states: ['BE', 'BB'], area: 'Berlin und Brandenburg', color: '#2f7d4f',
    genitive: 'Berlins', locative: 'in Berlin', adjective: 'Berliner',
    championship: { pattern: BM_NAME, short: 'BM', title: 'Berliner Meistertitel' } },
  { id: 'mtfv', name: 'Mitteldeutschland', base: '/mtfv', db: './db-mtfv.sqlite', hidden: false, source: 'mtfv.de', wrapped: true,
    verband: 'MTFV', states: ['SN', 'ST', 'TH'], area: 'Sachsen, Sachsen-Anhalt, Thüringen', color: '#86b84a',
    genitive: 'Mitteldeutschlands', locative: 'in Mitteldeutschland',
    championship: { pattern: /^(MTFV Landesmeisterschaft(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  // the other DTFB Landesverbände: each appears once a crawler fills its database (db-<id>.sqlite)
  { id: 'hamburg', name: 'Hamburg', base: '/hamburg', db: './db-hamburg.sqlite', hidden: false, source: 'kickern-hamburg.de', wrapped: true,
    verband: 'TFVHH', states: ['HH'], color: '#d9433b',
    genitive: 'Hamburgs', locative: 'in Hamburg',
    championship: { pattern: /^((?:\d+\.\s*)?(?:Hamburger|Landes)meisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'nrw', name: 'Nordrhein-Westfalen', base: '/nrw', db: './db-nrw.sqlite', hidden: false, source: 'nwtfv.com', wrapped: true,
    verband: 'NWTFV', states: ['NW'], color: '#8f9bb3',
    genitive: 'Nordrhein-Westfalens', locative: 'in Nordrhein-Westfalen',
    championship: { pattern: /^((?:\d+\.\s*)?(?:NRW[- ]|Landes|Westdeutsche\s)[Mm]eisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'niedersachsen', name: 'Niedersachsen', base: '/niedersachsen', db: './db-niedersachsen.sqlite', hidden: false, source: 'ntfv.de', wrapped: true,
    verband: 'NTFV', states: ['NI'], color: '#5f6b7a',
    genitive: 'Niedersachsens', locative: 'in Niedersachsen',
    championship: { pattern: /^((?:\d+\.\s*)?(?:Niedersachsen|Landes)meisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'saarland', name: 'Saarland', base: '/saarland', db: './db-saarland.sqlite', hidden: false, source: 'stfv.de', wrapped: true,
    verband: 'STFV', states: ['SL'], color: '#3b3f46',
    genitive: 'des Saarlands', locative: 'im Saarland',
    championship: { pattern: /^(Saarlandmeisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'schleswig-holstein', name: 'Schleswig-Holstein', base: '/schleswig-holstein', db: './db-schleswig-holstein.sqlite', hidden: false, source: 'tfvsh.de', wrapped: true,
    verband: 'TFVSH', states: ['SH'], color: '#4f9a8f',
    genitive: 'Schleswig-Holsteins', locative: 'in Schleswig-Holstein',
    championship: { pattern: /^(Landesmeisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'bremen', name: 'Bremen', base: '/bremen', db: './db-bremen.sqlite', hidden: false, source: 'kickern-bremen.de', wrapped: true,
    verband: 'BTFV', states: ['HB'], color: '#e0703c',
    genitive: 'Bremens', locative: 'in Bremen',
    championship: { pattern: /^(Landesmeisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'hessen', name: 'Hessen', base: '/hessen', db: './db-hessen.sqlite', hidden: false, source: 'tfvh.de', wrapped: true,
    verband: 'TFVH', states: ['HE'], color: '#c2416b',
    genitive: 'Hessens', locative: 'in Hessen',
    championship: { pattern: /^(Landesmeisterschaft(?:en)?(?:\s+Tfvh)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'baden-wuerttemberg', name: 'Baden-Württemberg', base: '/baden-wuerttemberg', db: './db-baden-wuerttemberg.sqlite', hidden: false, source: 'tfvbw.de', wrapped: true,
    verband: 'TFVBW', states: ['BW'], color: '#e6b62e',
    genitive: 'Baden-Württembergs', locative: 'in Baden-Württemberg',
    championship: { pattern: /^(Landesmeisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'bayern', name: 'Bayern', base: '/bayern', db: './db-bayern.sqlite', hidden: false, source: 'btfv.de', wrapped: true,
    verband: 'BTFV', states: ['BY'], color: '#2c5aa0',
    genitive: 'Bayerns', locative: 'in Bayern',
    championship: { pattern: /^((?:Bayerische|Landes)\s?[Mm]eisterschaft(?:en)?(?:\s+\d{4})?)(?:\s*\([^)]*\))?\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'rheinland-pfalz', name: 'Rheinland-Pfalz', base: '/rheinland-pfalz', db: './db-rheinland-pfalz.sqlite', hidden: false, source: 'rptfv.de', wrapped: true,
    verband: 'RPTFV', states: ['RP'], color: '#b9785a',
    genitive: 'von Rheinland-Pfalz', locative: 'in Rheinland-Pfalz',
    championship: { pattern: /^(Landesmeisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  { id: 'mecklenburg-vorpommern', name: 'Mecklenburg-Vorpommern', base: '/mecklenburg-vorpommern', db: './db-mecklenburg-vorpommern.sqlite', hidden: true, source: 'tlvmv.de', wrapped: true,
    verband: 'TLVMV', states: ['MV'], color: '#c9ccd1',
    genitive: 'Mecklenburg-Vorpommerns', locative: 'in Mecklenburg-Vorpommern',
    championship: { pattern: /^(Landesmeisterschaft(?:en)?(?:\s+\d{4})?)\s*:\s*(?:Landesmeisterschaft\s+)?(.+)$/i, short: 'LM', title: 'Landesmeistertitel' } },
  // the one rating (since 12/2026): everyone from Kickertool and all Landesverbände
  // (national.ts --all-players), the Landesverbände are a filter (?lv=berlin)
  { id: 'de', name: 'Deutschland', base: '/de', db: './db-gesamt.sqlite', hidden: false, source: 'Kickertool und den Landesverbänden', national: true, unified: true,
    wrapped: true, telegram: true, genitive: 'Deutschlands', locative: 'in Deutschland' },
];

/** The rating the site shows: /de/. */
export const MAIN_REGION = REGIONS.find((r) => r.unified)!;
// Wrapped: the championship of every Landesverband (competitions "Berlin: Berliner Meisterschaften 2026: …")
MAIN_REGION.championship = {
  pattern: championshipOf(REGIONS.filter((r) => !r.national && r.championship).map((r) => ({ prefix: r.name, pattern: r.championship!.pattern as RegExp }))),
  short: 'LM', title: 'Landesmeistertitel',
};
/** Berlin: the old root URLs (/players/<id>/) and the JSON for the Telegram bot */
export const BERLIN = REGIONS[0];

/**
 * Ratings built as pages: only the one rating. The Landesverbände (until 12/2026 own ratings)
 * are its filter; their old pages forward (see legacyRegions).
 */
export const builtRegions = () => REGIONS.filter((r) => r.unified && existsSync(r.db));
/** Landesverbände whose old pages (/berlin/, /berlin/players/<id>/) forward to the one rating */
export const legacyRegions = () => REGIONS.filter((r) => !r.national && !r.hidden);
/** where an old ranking of a Landesverband goes: the one rating, filtered */
export const lvRankingUrl = (region: Region) => `${MAIN_REGION.base}/?lv=${region.id}`;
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
