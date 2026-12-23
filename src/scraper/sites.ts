import { TournamentSource } from './scrape-utils.js';

/**
 * The SportsManager sites of the Landesverbände (and dtfb.de). The id is the
 * scraper's --tournament-source (-s) and, for the Landesverbände, the region id
 * in src/regions.ts (except tfvb = berlin).
 */
export interface SportsManagerSite {
  id: string;
  /** page layout of the tournament results, AUTO recognizes it per page */
  layout: TournamentSource;
  /** tournament results overview; seasons are chosen with the cookie sportsmanager_filter_saison_id */
  tournaments: string;
  /** site root for the league menus */
  base: string;
  /**
   * Keep the tournament dates of the tournament pages even where the season
   * overview shows another day (Berlin: its 11 such cases change ELO and are
   * not clearly wrong). Elsewhere the overview wins (mtfv.de: wrong page dates).
   */
  keepPageDates?: boolean;
  /**
   * League menu paths whose overview lists the competitions of a season
   * (veranstaltungid links). Without: every "?view=sportsmanager" menu link of
   * the home page that lists any.
   */
  leagueMenus?: string[];
}

export const SITES: Record<string, SportsManagerSite> = {
  tfvb: {
    id: 'tfvb', keepPageDates: true, layout: TournamentSource.TFVB, base: 'https://tfvb.de/index.php',
    tournaments: 'https://tfvb.de/index.php/turniere',
    /** Berlin-internal competitions with league-style match reports */
    leagueMenus: [
      'landesliga', 'verbandsliga', 'bezirksliga', 'kreisliga', 'uebergangsliga',
      'pokal', 'b-pokal', 'relegation', 'qualifikation-regionalliga'
    ],
  },
  dtfb: {
    id: 'dtfb', keepPageDates: true, layout: TournamentSource.DTFB, base: 'https://dtfb.de',
    tournaments: 'https://dtfb.de/wettbewerbe/turnierserie/turnierergebnisse',
    leagueMenus: [],
  },
  /** all MTFV leagues of a season are listed on one page */
  mtfv: {
    id: 'mtfv', layout: TournamentSource.MTFV, base: 'https://mtfv.de',
    tournaments: 'https://mtfv.de/turnierergebnisse?view=sportsmanager',
    leagueMenus: ['ligabetrieb/aktuelle-saison'],
  },
  hamburg: {
    id: 'hamburg', layout: TournamentSource.AUTO, base: 'https://kickern-hamburg.de',
    tournaments: 'https://kickern-hamburg.de/turniere/turnierergebnisse?view=sportsmanager',
  },
  nrw: {
    id: 'nrw', layout: TournamentSource.AUTO, base: 'https://nwtfv.com',
    tournaments: 'https://nwtfv.com/turniere/turnierergebnisse?view=sportsmanager',
  },
  niedersachsen: {
    id: 'niedersachsen', layout: TournamentSource.AUTO, base: 'https://www.ntfv.de',
    tournaments: 'https://www.ntfv.de/turniere/turnierergebnisse?view=sportsmanager',
  },
  saarland: {
    id: 'saarland', layout: TournamentSource.AUTO, base: 'https://stfv.de',
    tournaments: 'https://stfv.de/turniere/turnierergebnisse?view=sportsmanager',
  },
  'schleswig-holstein': {
    id: 'schleswig-holstein', layout: TournamentSource.AUTO, base: 'https://tfvsh.de',
    tournaments: 'https://tfvsh.de/turniere/ergebnisse?view=sportsmanager',
  },
  bremen: {
    id: 'bremen', layout: TournamentSource.AUTO, base: 'https://kickern-bremen.de/index.php',
    tournaments: 'https://kickern-bremen.de/index.php/bremer-turniere/ergebnisse?view=sportsmanager',
  },
  hessen: {
    id: 'hessen', layout: TournamentSource.AUTO, base: 'https://tfvh.de/index.php',
    tournaments: 'https://tfvh.de/index.php/ergebnisse',
    /** linked without "?view=sportsmanager" */
    leagueMenus: [
      'mannschaftswettbewerbe/landesliga', 'verbandsliga-sued', 'mannschaftswettbewerbe/verbandsliga-nord',
      'mannschaftswettbewerbe/bezirksliga-mitte', 'mannschaftswettbewerbe/bezirksliga-sued',
    ],
  },
  'baden-wuerttemberg': {
    id: 'baden-wuerttemberg', layout: TournamentSource.AUTO, base: 'https://www.tfvbw.de/index.php',
    tournaments: 'https://www.tfvbw.de/index.php/turniere',
    /** SEF menu paths without "?view=sportsmanager" */
    leagueMenus: ['ligen', 'ligen/landesliga', 'ligen/verbandsliga', 'ligen/soccerliga-suedbaden', 'ligen/archiv/bezirksliga', 'ligen/archiv/ersatzliga'],
  },
  'rheinland-pfalz': {
    id: 'rheinland-pfalz', layout: TournamentSource.AUTO, base: 'https://rptfv.de/index.php',
    tournaments: 'https://rptfv.de/index.php/turniere',
    /** SEF menu paths without "?view=sportsmanager" */
    leagueMenus: ['rptfv-liga/tabelle'],
  },
};

export function siteById(id: string): SportsManagerSite {
  const site = SITES[id.toLowerCase()];
  if (!site) throw new Error(`unknown site ${id}, known: ${Object.keys(SITES).join(', ')}`);
  return site;
}

/** Player profile page ("Nationale Spielernr."), any SportsManager menu shows it. */
export const profileUrl = (site: SportsManagerSite) =>
  `${site.tournaments.replace(/\?.*$/, '')}?task=spieler_details&id={id}`;

/** Season ids of the tournament filter, newest first (the order of the select). */
export function seasonOptions(html: string): string[] {
  const select = html.match(/<select[^>]*name="filter_saison_id"[\s\S]*?<\/select>/)?.[0] ?? '';
  return [...select.matchAll(/<option[^>]*value="(\d+)"/g)].map((m) => m[1]);
}
