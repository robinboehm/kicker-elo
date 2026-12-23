/**
 * HTML scraping of tfvb.de / dtfb.de, a line-by-line port of
 * legacy/scraper/league.cpp and legacy/scraper/tournament.cpp.
 *
 * The functions only parse; storing is done by the caller. Whenever the C++
 * version skipped something (a row, a game, a tournament) this port skips it
 * too, so both produce the same database from the same pages.
 */
import type { CheerioAPI } from 'cheerio';
import type { LocalDateTime } from './database.js';
import {
  attr,
  byTag,
  collectElements,
  collectTexts,
  getFirstElement,
  getFirstText,
  lastIdParam,
  parentElement,
  qtToInt,
  root,
  type Element
} from './html.js';

export interface LeagueGame {
  tfvbId: number;
  url: string;
}

export interface Tournament {
  tfvbId: number;
  url: string;
}

export interface ScrapedPlayer {
  id: number;
  firstName: string;
  lastName: string;
}

export interface ScrapedMatch {
  position: number;
  score1: number;
  score2: number;
  /** 2 ids for a single (team1, team2), 4 for a double (t1a, t1b, t2a, t2b) */
  playerIds: number[];
}

/**
 * A tournament game with at least one player who has no profile (no
 * spieler_details link, so no id) on tfvb.de. The C++ scraper dropped these
 * games; they are kept for display only and never count for ELO.
 */
/** One line of a discipline's final standings; ids of players without profile are left out. */
export interface Placement {
  place: number;
  playerIds: number[];
}

/**
 * The "Endplatzierungen" table: the first table whose header starts with
 * "Platz" (later ones are group tables of the preliminary round).
 */
export function scrapePlacements(rootElem: Element): Placement[] {
  const isPlaceTable = (t: Element) => {
    const th = getFirstElement(t, byTag('th'));
    return !!th && collectTexts(th).join('').trim() === 'Platz';
  };
  const table = getFirstElement(rootElem, e => e.name === 'table' && isPlaceTable(e));
  if (!table) return [];
  const out: Placement[] = [];
  const rows = collectElements(table, e => e.name === 'tr' && attr(e, 'class').startsWith('sectiontableentry'));
  for (const row of rows) {
    const cells = collectElements(row, byTag('td'));
    if (cells.length < 2) continue;
    const place = qtToInt(collectTexts(cells[0]).join('').replace('.', ''));
    if (place == null || place <= 0) continue;
    const ids = collectElements(cells[1], e => e.name === 'a' && attr(e, 'href').includes('task=spieler_details'), true)
      .map(a => lastIdParam(attr(a, 'href')))
      .filter(id => id > 0);
    if (ids.length) out.push({ place, playerIds: [...new Set(ids)] });
  }
  return out;
}

export interface UnratedMatch {
  /** Sorts between the rated matches: k - 0.5 = just before rated match k */
  position: number;
  score1: number;
  score2: number;
  /** Same layout as playerIds; 0 = player without profile */
  playerIds: number[];
  /** Display names ("First Last") in the same order */
  names: string[];
}

export interface ScrapedCompetition {
  name: string;
  dateTime: LocalDateTime;
  players: ScrapedPlayer[];
  matches: ScrapedMatch[];
  /** Only tournaments fill this */
  unrated?: UnratedMatch[];
  /** Final standings ("Endplatzierungen"), only tournaments fill this */
  placements?: Placement[];
  warnings: string[];
}

/** "Last, First" -> [last, first]; the last name may hold a comma itself ("Von der Heyde, geb. Butke, Tobias"). */
export function splitName(name: string): [string, string] | null {
  const cut = name.lastIndexOf(', ');
  return cut > 0 ? [name.slice(0, cut), name.slice(cut + 2)] : null;
}

/** "Last, First" -> "First Last" */
export function displayName(tfvbName: string): string {
  const parts = splitName(tfvbName.trim());
  return parts ? `${parts[1]} ${parts[0]}` : tfvbName.trim();
}

export enum TournamentSource {
  TFVB = 'tfvb',
  DTFB = 'dtfb',
  /** mtfv.de: same SportsManager pages as dtfb.de, but match rows without nested tables */
  MTFV = 'mtfv',
  /**
   * The other Landesverbände: SportsManager pages in one of the layouts above,
   * recognized per page (header table "contentpaneopen", with or without
   * "uk-table"; match rows with or without nested tables).
   */
  AUTO = 'auto'
}

/** Splits like QString::split (keeps empty parts). */
const split = (s: string, sep: string) => s.split(sep);

function toInt(s: string): number {
  return qtToInt(s) ?? 0;
}

function isValidDateTime(dt: LocalDateTime): boolean {
  const d = new Date(dt.year, dt.month - 1, dt.day);
  return (
    dt.year > 0 &&
    d.getFullYear() === dt.year && d.getMonth() === dt.month - 1 && d.getDate() === dt.day &&
    dt.hour >= 0 && dt.hour < 24 && dt.minute >= 0 && dt.minute < 60
  );
}

// ---------------------------------------------------------------------------
// League
// ---------------------------------------------------------------------------

/** C++ scrapeLeagueSeason(): all game links of a league overview, minus live/unconfirmed games. */
export function scrapeLeagueSeason($: CheerioAPI): LeagueGame[] {
  const games: LeagueGame[] = [];
  const done = new Set<number>();
  const live = new Set<number>();

  for (const a of collectElements(root($), byTag('a'))) {
    const href = attr(a, 'href');
    if (!href.includes('begegnung_spielplan')) continue;
    const id = lastIdParam(href);

    const parent = parentElement(a);
    if (parent) {
      const isLive = collectTexts(parent).some(t => t === 'live' || t.includes('unbest'));
      if (isLive) live.add(id);
    }

    if (done.has(id)) continue;
    games.push({ tfvbId: id, url: href });
    done.add(id);
  }

  return games.filter(g => !live.has(g.tfvbId));
}

/**
 * C++ scrapeLeageGame(). Returns null if the page has no valid date (C++
 * returned without creating a competition in that case).
 */
export function scrapeLeagueGame($: CheerioAPI): ScrapedCompetition | null {
  const doc = root($);
  const warnings: string[] = [];

  let name = '';
  const headers = collectElements(
    doc,
    e => e.name === 'th' && attr(e, 'class') === 'sectiontableheader' &&
      (attr(e, 'align') === 'left' || attr(e, 'style').replace(/\s/g, '').includes('text-align:left'))
  );
  for (const th of headers) {
    const texts = collectTexts(th);
    if (texts.length > 0 && texts[texts.length - 1].includes('vs.')) {
      const last = texts[texts.length - 1];
      // mtfv.de: "> Team A&nbsp;vs.&nbsp;Team B"
      name = last.includes('\u00a0')
        ? last.replace(/\u00a0/g, ' ').replace(/^\s*>\s*/, '').replace(/\s*vs\.\s*/, ' vs. ').trim()
        : last.slice(2).trim().replaceAll('vs.', ' vs. ');
    }
  }

  let dateTime: LocalDateTime | null = null;
  const dateTables = collectElements(doc, e => e.name === 'table' && attr(e, 'class').includes('contentpaneopen'));
  for (const table of dateTables) {
    const texts = collectTexts(table);
    if (texts.length !== 1) continue;
    const parts = split(texts[0].trim(), ', ');
    if (parts.length < 3) continue;
    const dateTimeParts = split(parts[1], ' ');
    if (dateTimeParts.length !== 2) continue;
    const dateParts = split(dateTimeParts[0], '.');
    const timeParts = split(dateTimeParts[1], ':');
    if (dateParts.length !== 3 || timeParts.length !== 2) continue;
    dateTime = {
      day: toInt(dateParts[0]),
      month: toInt(dateParts[1]),
      year: toInt(dateParts[2]),
      hour: toInt(timeParts[0]),
      minute: toInt(timeParts[1])
    };
  }
  if (!dateTime || !isValidDateTime(dateTime)) return null;

  const players: ScrapedPlayer[] = [];
  const matches: ScrapedMatch[] = [];
  const rows = collectElements(doc, e => e.name === 'tr' && attr(e, 'class').startsWith('sectiontableentry'));

  rows.forEach((row, pos) => {
    const tds = collectElements(row, byTag('td'));
    const links = collectElements(row, byTag('a'));
    if (tds.length !== 6 && tds.length !== 4) return void warnings.push(`row ${pos}: wrong number of tds`);
    if (links.length !== 2 && links.length !== 4) return void warnings.push(`row ${pos}: invalid player link count`);

    const scoreTd = tds[Math.floor(tds.length / 2)];
    let scores = split(getFirstText(scoreTd), ':');
    if (scores.length !== 2) {
      // mtfv.de: running totals with the game's own score as <span title="3:6">
      const titled = getFirstElement(scoreTd, e => e.name === 'span' && /^\d+:\d+$/.test(attr(e, 'title')));
      if (titled) scores = split(attr(titled, 'title'), ':');
      else {
        // mtfv.de (older seasons): "3", ":", "5" in separate spans
        const joined = collectTexts(scoreTd).join('').replace(/\s/g, '');
        if (/^\d+:\d+$/.test(joined)) scores = split(joined, ':');
      }
    }
    if (scores.length !== 2) return void warnings.push(`row ${pos}: invalid score string`);
    const score1 = qtToInt(scores[0]);
    const score2 = qtToInt(scores[1]);
    if (score1 === null || score2 === null) return void warnings.push(`row ${pos}: invalid score string`);

    let ok = true;
    const rowPlayers: ScrapedPlayer[] = [];
    for (const link of links) {
      const id = lastIdParam(attr(link, 'href'));
      if (id <= 0) ok = false;
      const lastFirst = splitName(getFirstText(link));
      if (lastFirst) rowPlayers.push({ id, lastName: lastFirst[0], firstName: lastFirst[1] });
      else ok = false;
    }
    if (!ok) return void warnings.push(`row ${pos}: player information invalid`);

    players.push(...rowPlayers);
    matches.push({ position: pos, score1, score2, playerIds: rowPlayers.map(p => p.id) });
  });

  return { name, dateTime, players, matches, warnings };
}

// ---------------------------------------------------------------------------
// Tournaments
// ---------------------------------------------------------------------------

/**
 * Start day of a tournament as the season overview shows it: "22.12.2026",
 * "14.-15.11.2010", "30.11.-01.12.2019". null if the text is no date.
 */
export function parseOverviewDate(text: string): { year: number; month: number; day: number } | null {
  const t = text.replace(/\s+/g, '');
  const end = /(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  const start = /^(\d{1,2})\.(?:(\d{1,2})\.)?(\d{4})?/.exec(t);
  if (!end || !start) return null;
  const day = toInt(start[1]);
  const month = start[2] ? toInt(start[2]) : toInt(end[2]);
  let year = start[3] ? toInt(start[3]) : toInt(end[3]);
  if (!start[3] && month > toInt(end[2])) year--;
  if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31)) return null;
  return { year, month, day };
}

/**
 * C++ scrapeTournamentOverview(): links to the discipline list of each tournament,
 * with the start day the overview shows (the link text).
 */
export function scrapeTournamentOverview($: CheerioAPI): { url: string; date: { year: number; month: number; day: number } | null }[] {
  const out = new Map<string, { url: string; date: { year: number; month: number; day: number } | null }>();
  for (const a of collectElements(root($), byTag('a'))) {
    const href = attr(a, 'href');
    if (!href.includes('task=turnierdisziplinen&turnierid=')) continue;
    // The C++ version requested duplicates twice; dedupe instead
    const prev = out.get(href);
    const date = parseOverviewDate(collectTexts(a).join(''));
    if (!prev || (!prev.date && date)) out.set(href, { url: href, date });
  }
  return [...out.values()];
}

/** C++ scrapeTournamentPage(): the disciplines of a tournament (each is one competition). */
export function scrapeTournamentPage($: CheerioAPI): Tournament[] {
  const seen = new Set<number>();
  const out: Tournament[] = [];
  for (const a of collectElements(root($), byTag('a'))) {
    const href = attr(a, 'href');
    if (!href.includes('task=turnierdisziplin&id=')) continue;
    const id = lastIdParam(href);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ tfvbId: id, url: href });
  }
  return out;
}

function parseTournamentHeader(headerTexts: string[]): { name: string; dateTime: LocalDateTime } | string {
  if (headerTexts.length < 2) return "name elem doesn't have enough data";
  const parts = split(headerTexts[0].trim(), ', ');
  if (parts.length <= 2) return 'Date text invalid';
  const dateTimeParts = split(parts[parts.length - 2], ' ');
  if (dateTimeParts.length < 2) return 'Date text invalid';
  const dateParts = split(dateTimeParts[0], '.');
  const timeParts = split(dateTimeParts[1], ':');
  if (dateParts.length !== 3 || timeParts.length !== 2) return 'Date text invalid';
  const dateTime = {
    day: toInt(dateParts[0]),
    month: toInt(dateParts[1]),
    year: toInt(dateParts[2]),
    hour: toInt(timeParts[0]),
    minute: toInt(timeParts[1])
  };
  if (!isValidDateTime(dateTime)) return 'Date invalid';
  const name = headerTexts[1];
  if (!name) return 'Name empty';
  return { name, dateTime };
}

/**
 * mtfv.de: the match rows of the "Gewinner / Verlierer" tables (winner first,
 * one <td> per team, players separated by <br>). Placement rows look alike,
 * so only tables with a "Gewinner" header count.
 */
function mtfvMatchRows(rootElem: Element): Element[] {
  const tables = collectElements(rootElem, e => e.name === 'table' &&
    collectElements(e, x => x.name === 'th').some(th => collectTexts(th).some(t => t.trim() === 'Gewinner')));
  return tables.flatMap(t => collectElements(t, e => e.name === 'tr' && attr(e, 'class').startsWith('sectiontableentry')));
}

/**
 * C++ scrapeTournament(). Returns a string with the reason if the page was
 * rejected as a whole. Tournament matches carry no score: the winner is
 * stored as team 1 with a 1:0 result.
 */
export function scrapeTournament($: CheerioAPI, source: TournamentSource): ScrapedCompetition | string {
  const doc = root($);
  let rootElem: Element | null;
  let header: ReturnType<typeof parseTournamentHeader>;

  if (source === TournamentSource.AUTO) {
    const headers = collectElements(doc, e => e.name === 'table' && attr(e, 'class').split(/\s+/).includes('contentpaneopen'));
    header = 'Didn\'t find a tournament header';
    for (const h of headers) {
      header = parseTournamentHeader(collectTexts(h));
      if (typeof header !== 'string') break;
    }
    rootElem = getFirstElement(doc, byTag('body')) ?? null;
  } else if (source === TournamentSource.TFVB) {
    rootElem = getFirstElement(doc, e => e.name === 'div' && attr(e, 'id') === 'right_sidebar');
    if (!rootElem) return "Didn't find root div elem";
    const nameElem = getFirstElement(rootElem, e => e.name === 'table' && attr(e, 'class') === 'contentpaneopen');
    if (!nameElem) return "Didn't find name elem";
    header = parseTournamentHeader(collectTexts(nameElem));
  } else {
    const headerElem = getFirstElement(doc, e => e.name === 'table' && attr(e, 'class') === 'uk-table contentpaneopen');
    if (!headerElem) return "Didn't find root table elem";
    header = parseTournamentHeader(collectTexts(headerElem));
    const p = parentElement(headerElem);
    rootElem = p ? parentElement(p) : null;
  }
  if (typeof header === 'string') return header;
  if (!rootElem) return 'HTML root node not found';

  const warnings: string[] = [];
  const players: ScrapedPlayer[] = [];
  const nameToId = new Map<string, number>();
  const playerLinks = collectElements(rootElem, e => e.name === 'a' && attr(e, 'href').includes('task=spieler_details'));
  for (const link of playerLinks) {
    const id = lastIdParam(attr(link, 'href'));
    const name = getFirstText(link);
    nameToId.set(name, id);
    const parts = splitName(name);
    if (!parts) warnings.push(`invalid player name "${name}"`);
    else players.push({ id, lastName: parts[0], firstName: parts[1] });
  }

  const matches: ScrapedMatch[] = [];
  const unrated: UnratedMatch[] = [];
  const nestedRows = () => collectElements(rootElem!, e => e.name === 'tr' && attr(e, 'class').startsWith('sectiontableentry'));
  // flat: one td per side, names separated by <br> (mtfv.de); nested: one table per side (tfvb.de, dtfb.de)
  const flat = source === TournamentSource.MTFV ||
    (source === TournamentSource.AUTO && !nestedRows().some(r => collectElements(r, byTag('tbody')).length === 2));
  const rows = flat ? mtfvMatchRows(rootElem) : nestedRows();
  let pos = 0;
  for (let i = rows.length - 1; i >= 0; --i) {
    const sides = flat
      ? collectElements(rows[i], e => e.name === 'td' && !attr(e, 'id').startsWith('bildID'))
      : collectElements(rows[i], byTag('tbody'));
    if (sides.length !== 2) continue;
    const texts = (e: Element) => flat
      ? collectTexts(e).map(t => t.trim()).filter(Boolean)
      : collectTexts(e);
    const names1 = texts(sides[0]);
    const names2 = texts(sides[1]);
    if (names1.length !== names2.length) continue;

    const ids = [...names1, ...names2].map(n => nameToId.get(n.trim()) ?? 0);
    if (ids.some(id => id <= 0)) {
      // Skipped for ELO like in C++; kept for display if someone with a profile played.
      const names = [...names1, ...names2].map(displayName);
      if ((ids.length === 2 || ids.length === 4) && ids.some(id => id > 0) && names.every(n => n)) {
        unrated.push({ position: pos - 0.5, score1: 1, score2: 0, playerIds: ids.map(id => Math.max(0, id)), names });
      }
      continue;
    }

    // C++: 2 names -> single, anything else -> double with the first 4 ids
    const playerIds = ids.length === 2 ? ids : ids.slice(0, 4);
    if (playerIds.length !== 2 && playerIds.length !== 4) continue; // C++ would read out of bounds here
    matches.push({ position: pos++, score1: 1, score2: 0, playerIds });
  }

  const placements = scrapePlacements(rootElem);
  return { ...header, players, matches, unrated, placements, warnings };
}

/** "Nationale Spielernr.: 02-1234" on a SportsManager player profile page */
export function parseLicense(html: string): string | null {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
  return text.match(/Nationale Spielernr\.:\s*(\d{2}-\d{3,5})\b/)?.[1] ?? null;
}
