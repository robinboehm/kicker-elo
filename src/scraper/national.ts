#!/usr/bin/env node
/**
 * Deutschland-ELO: one rating over
 *   - all finished tournaments of the DTFB calendar (turniere.dtfb.de, Kickertool API), and
 *   - the league and tournament games of the connected Landesverband databases
 *     (players matched by the DTFB license number read from their profile pages, see --licenses),
 * counting only games in which every player has a DTFB license.
 *
 * A Landesverband player without a license (profile page gone or without number) gets the
 * license of the one licensed person in Germany with exactly the same full name, if there is
 * only one such person and no one else of that name in the player's Landesverband;
 * for a common last name only a license of the player's own Landesverband (see matchByName).
 *
 * A Landesverband game that also appears in a Kickertool tournament (same teams within a day)
 * is counted once, from Kickertool.
 *
 * Kickertool downloads are kept, in compact form, in a cache database, so a run only reads
 * new or changed tournaments. The rating database is built anew on every run.
 *
 *   tsx src/scraper/national.ts db-de.sqlite --cache de-cache.sqlite \
 *     --region berlin:Berlin=db-tfvb.sqlite --region mtfv:MTFV=db-mtfv.sqlite
 */
import { existsSync, renameSync, rmSync } from 'node:fs';
import { Command } from 'commander';
import Database from 'better-sqlite3';
import { Downloader } from './downloader.js';
import { KICKERTOOL_API, normName } from './kickertool.js';
import { ScraperDatabase } from './database.js';
import { CompetitionType } from '../types/database.js';
import { REGIONS, regionById } from '../regions.js';

const LICENSE = /^\d\d-\d{1,5}$/;

/** National player id from a license: "05-3422" -> 503422 */
export const licenseId = (license: string): number => {
  const [lv, nr] = license.split('-');
  return parseInt(lv, 10) * 100000 + parseInt(nr, 10);
};
export const idLicense = (id: number): string =>
  `${String(Math.floor(id / 100000)).padStart(2, '0')}-${String(id % 100000).padStart(4, '0')}`;

/** "Felix  Droese" / "felix droese" -> "felix droese" */
export const nameKey = (name: string) => name.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

export interface RegionalPlayer { id: number; name: string; license?: string }

/** License prefixes of the Landesverband databases (Bremen players also hold Niedersachsen numbers) */
export const REGION_PREFIXES: Record<string, string[]> = {
  bayern: ['00'], 'baden-wuerttemberg': ['01'], berlin: ['02'], hamburg: ['05'], hessen: ['06'], saarland: ['07'],
  niedersachsen: ['08'], bremen: ['08', '50'], nrw: ['10'], 'rheinland-pfalz': ['11'], mtfv: ['12', '15'], 'schleswig-holstein': ['14'],
};

/** A last name borne by this many different first names counts as common (Müller, Wagner, ...) */
export const COMMON_LAST_NAME = 6;

/**
 * Licenses for players without one, from their full name: the name must belong to exactly
 * one license in Germany (all Landesverband players and Kickertool names), and to no other
 * player of the same Landesverband. Returns player id -> license per region.
 */
export function matchByName(regions: Map<string, RegionalPlayer[]>, kickertoolNames: Map<string, string> = new Map(),
  prefixes: Record<string, string[]> = REGION_PREFIXES) {
  const licensesOf = new Map<string, Set<string>>();
  // how common a last name is: different first names it is borne with anywhere
  const firstNames = new Map<string, Set<string>>();
  const lastName = (k: string) => k.slice(k.lastIndexOf(' ') + 1);
  const note = (name: string) => {
    const k = nameKey(name);
    const i = k.lastIndexOf(' ');
    if (i > 0) (firstNames.get(k.slice(i + 1)) ?? firstNames.set(k.slice(i + 1), new Set()).get(k.slice(i + 1))!).add(k.slice(0, i));
  };
  for (const players of regions.values()) for (const p of players) note(p.name);
  for (const name of kickertoolNames.values()) note(name);
  const add = (name: string, license: string) => {
    const k = nameKey(name);
    if (!k.includes(' ')) return; // a single word is no full name
    (licensesOf.get(k) ?? licensesOf.set(k, new Set()).get(k)!).add(license);
  };
  for (const players of regions.values()) for (const p of players) if (p.license) add(p.name, p.license);
  for (const [license, name] of kickertoolNames) add(name, license);

  const result = new Map<string, Map<number, string>>();
  for (const [region, players] of regions) {
    const inRegion = new Map<string, number>();
    for (const p of players) inRegion.set(nameKey(p.name), (inRegion.get(nameKey(p.name)) ?? 0) + 1);
    const used = new Set(players.flatMap(p => (p.license ? [p.license] : [])));
    const found = new Map<number, string>();
    for (const p of players) {
      if (p.license) continue;
      const k = nameKey(p.name);
      const ls = licensesOf.get(k);
      if (!ls || ls.size !== 1 || inRegion.get(k) !== 1) continue;
      const [license] = ls;
      if (used.has(license)) continue; // the license holder is another player of this region
      const common = (firstNames.get(lastName(k))?.size ?? 0) >= COMMON_LAST_NAME;
      if (common && !(prefixes[region] ?? []).includes(license.slice(0, 2))) continue;
      found.set(p.id, license);
    }
    result.set(region, found);
  }
  return result;
}

/** yyyymmdd in Berlin */
const berlinDay = (iso: string) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(iso));
  const g = (t: string) => p.find(x => x.type === t)!.value;
  return parseInt(`${g('year')}${g('month')}${g('day')}`, 10);
};

/**
 * One game: player ids of both sides (DTFB license, or Kickertool's entry id for
 * players without one), result for side a (1, 0.5, 0), index into `disciplines`.
 * The Germany-wide rating uses only games in which every player has a license.
 */
export type CompactGame = [string[], string[], number, number];
/**
 * One final place: discipline index, place, players of the entry, bracket ("Amateur") when the last
 * stage has several (the place counts within it).
 */
export type CompactPlace = [number, number, string[], string];
/** cache format: 2 = with disciplines and players without license, 3 = with the DTFB categories of players, 4 = with final places */
export const CACHE_VERSION = 4;
/** the oldest cache format the Landesverband import can read */
export const CACHE_VERSION_GAMES = 2;
export const isLicense = (id: string) => LICENSE.test(id);

/** The games of one Kickertool tournament export, in playing order. */
export function compactTournament(json: any, fallbackDate: string):
  { day: number; name: string; games: CompactGame[]; names: Record<string, string>; disciplines: string[]; places: CompactPlace[] } | null {
  const t = json?.tournaments?.[0];
  const played = (json?.matches ?? []).filter((m: any) => m.state === 'played' && m.entries?.length === 2);
  if (!t) return null;
  const entries = new Map<string, any>((json.entries ?? []).map((e: any) => [e._id, e]));
  const side = (x: any): string[] => {
    if (Array.isArray(x)) return x.flatMap(side);
    const e = entries.get(x);
    if (e?.type === 'team') return (e.players ?? []).map(String);
    return [String(x)];
  };
  const start = played.map((m: any) => m.startTime).filter(Boolean).sort()[0] ?? t.startTime ?? fallbackDate;
  const stageOrder = new Map<string, number>((json.stages ?? []).map((s: any) => [s._id, s.order ?? 0]));
  const key = (m: any) => [m.startTime ?? '', String(stageOrder.get(m.stageId) ?? 0).padStart(4, '0'),
    String(m.roundOrder ?? 0).padStart(4, '0'), String(m.order ?? 0).padStart(4, '0')].join('|');
  played.sort((a: any, b: any) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));

  // discipline of a game: through its stage ("Herreneinzel", "Damendoppel", …)
  const disciplineName = new Map<string, string>((json.disciplines ?? []).map((d: any) => [d._id, String(d.name ?? '')]));
  const disciplines: string[] = [];
  const disciplineOfStage = new Map<string, number>();
  for (const st of json.stages ?? []) {
    const label = (st.disciplineIds ?? []).map((id: string) => disciplineName.get(id) ?? '').filter(Boolean).join(' / ');
    if (!disciplines.includes(label)) disciplines.push(label);
    disciplineOfStage.set(st._id, disciplines.indexOf(label));
  }
  if (!disciplines.length) disciplines.push('');

  const games: CompactGame[] = [];
  for (const m of played) {
    const a = side(m.entries[0]), b = side(m.entries[1]);
    const shape = (a.length === 1 && b.length === 1) || (a.length === 2 && b.length === 2);
    if (!shape) continue;
    if (new Set([...a, ...b]).size !== a.length + b.length) continue;
    const draw = !!m.draw || m.winner === -1;
    if (!draw && m.winner !== 0 && m.winner !== 1) continue;
    games.push([a, b, draw ? 0.5 : m.winner === 0 ? 1 : 0, disciplineOfStage.get(m.stageId) ?? 0]);
  }
  // names of everyone in a game: "First\tLast"
  const inGames = new Set(games.flatMap(([a, b]) => [...a, ...b]));
  const names: Record<string, string> = {};
  for (const e of json.entries ?? []) {
    if (!inGames.has(String(e._id))) continue;
    // "First\tLast\tmen,senior": categories of the DTFB player database (women/men, senior, junior)
    if (e.type === 'player') {
      const cats = Array.isArray(e.categories) ? e.categories.map(String).join(',') : '';
      names[e._id] = `${String(e.firstName ?? '').trim()}\t${String(e.lastName ?? '').trim()}\t${cats}`;
    }
    // player without DTFB number: a free-text name ("Karl Rothörl")
    else if (e.type === 'player_name' && e.name) names[e._id] = String(e.name).replace(/\s+/g, ' ').trim();
  }
  return { day: start ? berlinDay(start) : 0, name: String(t.name ?? ''), games, names, disciplines,
    places: finalPlaces(json, side, disciplineOfStage) };
}

/**
 * Final standings per discipline: the last stage decides (an elimination's result, else the rank,
 * per bracket); entries that did not reach it follow, in the order of the stage before.
 */
function finalPlaces(json: any, side: (x: any) => string[], disciplineOfStage: Map<string, number>): CompactPlace[] {
  const standings = (json?.standings ?? []).filter((x: any) => !x.deactivated && x.entryId);
  const stages = [...(json?.stages ?? [])].sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0));
  const groupName = new Map<string, string>((json?.groups ?? []).map((g: any) => [g._id, String(g.name ?? '')]));
  const groupOrder = new Map<string, number>((json?.groups ?? []).map((g: any) => [g._id, g.order ?? 0]));
  const out: CompactPlace[] = [];
  const byDiscipline = new Map<number, any[]>();
  for (const st of stages) {
    const d = disciplineOfStage.get(st._id) ?? 0;
    (byDiscipline.get(d) ?? byDiscipline.set(d, []).get(d)!).push(st);
  }
  for (const [d, list] of byDiscipline) {
    const placed = new Set<string>();
    let offset = 0;
    for (const st of [...list].reverse()) {
      const rows = standings.filter((x: any) => x.stageId === st._id && !placed.has(x.entryId));
      if (!rows.length) continue;
      const place = (x: any) => (x.result > 0 ? x.result : x.rank > 0 ? x.rank : 0);
      const groups = [...new Set<string>(rows.map((x: any) => x.groupId))].sort((a, b) => (groupOrder.get(a) ?? 0) - (groupOrder.get(b) ?? 0));
      const last = placed.size === 0;
      if (last && groups.length > 1) {
        // several brackets (Profi / Amateur): place within the bracket
        for (const g of groups) for (const x of rows.filter((r: any) => r.groupId === g)) {
          if (place(x) > 0) out.push([d, place(x), side(x.entryId), groupName.get(g) ?? '']);
          placed.add(x.entryId);
        }
        offset = Infinity; // places below several brackets are not defined
        continue;
      }
      if (offset === Infinity) break;
      const ranked = rows.filter((x: any) => place(x) > 0).sort((a: any, b: any) => place(a) - place(b));
      for (const x of ranked) {
        const p = last ? place(x) : offset + 1 + ranked.filter((y: any) => place(y) < place(x)).length;
        out.push([d, p, side(x.entryId), '']);
        placed.add(x.entryId);
      }
      offset = placed.size;
    }
  }
  return out;
}

const CACHE_SCHEMA = `CREATE TABLE IF NOT EXISTS kickertool (
  id text PRIMARY KEY, updated_at text, day integer, name text, page text, games text, names text)`;

/** adds the columns of cache format 2 to an older cache */
export function upgradeCache(cache: Database.Database) {
  cache.exec(CACHE_SCHEMA);
  const cols = new Set((cache.prepare('PRAGMA table_info(kickertool)').all() as any[]).map(c => c.name));
  if (!cols.has('disciplines')) cache.exec("ALTER TABLE kickertool ADD COLUMN disciplines text NOT NULL DEFAULT '[\"\"]'");
  if (!cols.has('v')) cache.exec('ALTER TABLE kickertool ADD COLUMN v integer NOT NULL DEFAULT 1');
  if (!cols.has('places')) cache.exec("ALTER TABLE kickertool ADD COLUMN places text NOT NULL DEFAULT '[]'");
}

/** DTFB categories in a cached name ("First\tLast\tmen,senior"), [] if not known */
export const ktCategories = (name: string): string[] => (name.split('\t')[2] ?? '').split(',').filter(Boolean);

/** "First\tLast[\tcategories]" (format 2/3) or "First Last" (format 1) -> [first, last] */
export const splitKtName = (name: string): [string, string] => {
  if (name.includes('\t')) { const [f, l] = name.split('\t'); return [f, l]; }
  const i = name.lastIndexOf(' ');
  return i > 0 ? [name.slice(0, i), name.slice(i + 1)] : [name, ''];
};

/** "Bayerische Meisterschaft 2026: Dameneinzel"; no suffix for a single unnamed discipline */
export const disciplineCompetitionName = (name: string, discipline: string, disciplineCount: number) =>
  discipline && !/^(Disziplin|Discipline) \d+$/i.test(discipline.trim()) ? `${name}: ${discipline.trim()}` : name;

/** stable id below zero for a Kickertool tournament discipline */
export function competitionKey(tournamentId: string, discipline: number): number {
  let h = 2166136261;
  for (const ch of `${tournamentId}|${discipline}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return -(1 + (h % 2_000_000_000));
}

/** Downloads new and changed tournaments of the DTFB calendar into the cache. */
async function syncCalendar(cache: Database.Database, dl: Downloader, fromYear: number, upgradeMax: number) {
  const now = new Date();
  const list: any[] = [];
  for (let y = fromYear; y <= now.getUTCFullYear(); y++) {
    for (let m = 0; m < 12; m++) {
      const from = Date.UTC(y, m, 1), to = Date.UTC(y, m + 1, 1);
      if (from > now.getTime()) break;
      list.push(...JSON.parse(await dl.fetchText(`${KICKERTOOL_API}/tournaments?from=${from}&to=${to}&filter=dtfb`)));
    }
  }
  const known = new Map((cache.prepare('SELECT id, updated_at, v FROM kickertool').all() as any[]).map(r => [r.id, r]));
  const put = cache.prepare('INSERT OR REPLACE INTO kickertool (id, updated_at, day, name, page, games, names, disciplines, v, places) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  // newest first: an older format is read again for recent tournaments before old ones
  list.sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
  const seen = new Set<string>();
  let fetched = 0, failed = 0, upgrades = 0, outdated = 0;
  for (const t of list) {
    if (t.state !== 'finished' || seen.has(t._id)) continue;
    seen.add(t._id);
    const k = known.get(t._id);
    if (k && k.updated_at === t.updatedAt) {
      if (k.v >= CACHE_VERSION) continue;
      // stored in the old format: read again, a limited number per run
      if (upgrades >= upgradeMax) { outdated++; continue; }
      upgrades++;
    }
    try {
      const c = compactTournament(JSON.parse(await dl.fetchText(`${KICKERTOOL_API}/tournaments/${encodeURIComponent(t._id)}`)), t.date);
      put.run(t._id, t.updatedAt, c?.day ?? 0, c?.name ?? t.name ?? '', t.resultPage?.name ?? '', JSON.stringify(c?.games ?? []),
        JSON.stringify(c?.names ?? {}), JSON.stringify(c?.disciplines ?? ['']), CACHE_VERSION, JSON.stringify(c?.places ?? []));
      fetched++;
      if (fetched % 100 === 0) console.log(`${fetched} tournaments downloaded`);
    } catch (e) {
      failed++;
      console.error(`Kickertool ${t._id} failed: ${e}`);
    }
  }
  console.log(`DTFB calendar: ${seen.size} finished tournaments, ${fetched} downloaded (${upgrades} in the new format), ${failed} failed` +
    (outdated ? `, ${outdated} still in the old format (next run)` : ''));
  return failed;
}

interface Game {
  day: number; type: CompetitionType; competition: string; key: string; a: string[]; b: string[]; s1: number; s2: number;
  /** shown, not rated (a player without license): names of a then b */
  unrated?: string[];
}

const team = (t: string[]) => [...t].sort().join('+');
/** order-free key of the two teams by their names (unrated games of a Landesverband have names only) */
export const namePairKey = (a: string[], b: string[]) => pairKey(a.map(normName), b.map(normName));
/** order-free key of the two teams */
const pairKey = (a: string[], b: string[]) => [team(a), team(b)].sort().join(' vs ');

/**
 * --all-players (one rating for everyone): a player without license is a person of one
 * Landesverband only ("berlin:123"); never matched across Verbände by name.
 */
export const regionalKey = (region: string, id: number) => `${region}:${id}`;
/** rating id of a player without license: 1e9 * (position in REGIONS + 1) + id in the Landesverband */
export const regionalPlayerId = (region: string, id: number) => {
  const i = REGIONS.findIndex((r) => r.id === region);
  if (i < 0) throw new Error(`unknown region ${region}`);
  return (i + 1) * 1_000_000_000 + id;
};
const playerIdOf = (key: string) => {
  if (isLicense(key)) return licenseId(key);
  const i = key.lastIndexOf(':');
  return regionalPlayerId(key.slice(0, i), parseInt(key.slice(i + 1), 10));
};

/**
 * Landesverbände of a licensed player: those whose prefixes hold the license's; if several
 * do (08: Niedersachsen and Bremen), those whose database has the player, else the first.
 */
export function regionsOfLicense(license: string, presentIn: (region: string) => boolean,
  prefixes: Record<string, string[]> = REGION_PREFIXES): string[] {
  const candidates = Object.keys(prefixes).filter((r) => prefixes[r].includes(license.slice(0, 2)));
  if (candidates.length <= 1) return candidates;
  const present = candidates.filter(presentIn);
  return present.length ? present : [candidates[0]];
}

const dayNumber = (d: number) => Date.UTC(Math.floor(d / 10000), Math.floor(d / 100) % 100 - 1, d % 100) / 86400_000;

async function main() {
  const program = new Command()
    .argument('<sqlite>', 'database to (re)build')
    .requiredOption('--cache <path>', 'Kickertool cache database (kept between runs)')
    .option('--region <spec...>', 'Landesverband databases with player licenses (id=path or id:Name=path; Name defaults to the region name of src/regions.ts), in order of name priority', [])
    .option('--from-year <year>', 'first year of the DTFB calendar', '2025')
    .option('--no-fetch', 'only build from the cache')
    .option('--all-players', 'one rating for everyone: also players without license (per Landesverband) and their games')
    .option('--upgrade-max <n>', 'tournaments of an older cache format to read again per run', '2500')
    .option('--delay <ms>', 'pause between HTTP requests', '200')
    .parse();
  const opts = program.opts();
  const out = program.args[0];
  const allPlayers = !!opts.allPlayers;
  /** --all-players: players without license -> name and Landesverband profile */
  const unlicensed = new Map<string, { first: string; last: string }>();
  /** licenses per Landesverband database (for the Landesverband filter) */
  const licensesIn = new Map<string, Set<string>>();
  /** --all-players: every profile of each Landesverband -> its key here (for the redirects of the old pages) */
  const regionalProfiles = new Map<string, [number, string][]>();

  const cache = new Database(opts.cache);
  upgradeCache(cache);
  let failures = 0;
  if (opts.fetch) failures += await syncCalendar(cache, new Downloader(parseInt(opts.delay, 10)), parseInt(opts.fromYear, 10), parseInt(opts.upgradeMax, 10) || 0);

  const names = new Map<string, { name: string; day: number }>();
  const sourceOf = new Map<string, { region: string; id: number }>();
  let games: Game[] = [];

  // ---- Kickertool
  const kt = cache.prepare('SELECT id, day, name, page, games, names, disciplines, places FROM kickertool WHERE day > 0 ORDER BY day, id').all() as any[];
  /** final standings to store: competition here -> places (player keys as in the games) */
  const standings = new Map<string, { place: number; keys: string[]; bracket: string; kt: boolean }[]>();
  const addStanding = (competition: string, place: number, keys: string[], bracket: string, kt: boolean) =>
    (standings.get(competition) ?? standings.set(competition, []).get(competition)!).push({ place, keys, bracket, kt });
  const ktIndex = new Map<string, { day: number; t: string; comp: string }[]>(); // pairKey -> days and tournaments, for de-duplication
  /** Kickertool tournaments also in a Landesverband database: their unrated games are not shown again */
  const ktInLv = new Set<string>();
  /** --all-players: name pair key -> Kickertool games (to skip unrated Landesverband games counted or shown from Kickertool) */
  const ktByName = new Map<string, { day: number; t: string; rated: boolean; comp: string }[]>();
  /** license -> DTFB categories in its newest Kickertool tournament (for src/database/categories.ts) */
  const dtfbCategories = new Map<string, { cats: string[]; day: number }>();
  for (const t of kt) {
    // rated: games in which everyone has a license; the others with a licensed player are shown unrated
    const list = (JSON.parse(t.games) as CompactGame[]).filter(([a, b]) => [...a, ...b].some(isLicense));
    if (list.length === 0) continue;
    const ktNames = JSON.parse(t.names) as Record<string, string>;
    for (const [lic, name] of Object.entries(ktNames)) {
      if (!isLicense(lic)) continue;
      const cats = ktCategories(name);
      if (cats.length && t.day >= (dtfbCategories.get(lic)?.day ?? 0)) dtfbCategories.set(lic, { cats, day: t.day });
      const full = splitKtName(name).join(' ').trim();
      const old = names.get(lic);
      if (full && (!old || t.day >= old.day)) names.set(lic, { name: full, day: t.day });
    }
    const competition = t.page && !String(t.name).includes(t.page) ? `${t.name} (${t.page})` : String(t.name);
    const disciplines: string[] = JSON.parse(t.disciplines ?? '[""]');
    for (const [d, place, keys, bracket] of JSON.parse(t.places ?? '[]') as CompactPlace[]) {
      addStanding(`kt:${t.id}:${d}\t${disciplineCompetitionName(competition, disciplines[d] ?? '', disciplines.length)}`, place, keys, bracket, true);
    }
    for (const [a, b, r, d = 0] of list) {
      const [s1, s2] = r === 0.5 ? [1, 1] : r === 1 ? [1, 0] : [0, 1];
      const name = disciplineCompetitionName(competition, disciplines[d] ?? '', disciplines.length);
      const rated = [...a, ...b].every(isLicense);
      const unrated = rated ? undefined : [...a, ...b].map((x) => splitKtName(ktNames[x] ?? '').join(' ').trim() || '?');
      const comp = `kt:${t.id}:${d}\t${name}`;
      games.push({ day: t.day, type: CompetitionType.Tournament, competition: comp, key: t.id, a, b, s1, s2, unrated });
      if (allPlayers) {
        const nm = (x: string) => splitKtName(ktNames[x] ?? '').join(' ');
        const nk = namePairKey(a.map(nm), b.map(nm));
        (ktByName.get(nk) ?? ktByName.set(nk, []).get(nk)!).push({ day: dayNumber(t.day), t: t.id, rated, comp });
      }
      if (!rated) continue;
      const k = pairKey(a, b);
      (ktIndex.get(k) ?? ktIndex.set(k, []).get(k)!).push({ day: dayNumber(t.day), t: t.id, comp });
    }
  }
  const ktGames = games.filter((g) => !g.unrated).length;
  /** --all-players: Kickertool tournament imported into a Landesverband (tfvbId < 0) -> its competition here */
  const ktCompetition = new Map<number, { competition: string; t: string }>();
  if (allPlayers) {
    for (const t of kt) {
      const competition = t.page && !String(t.name).includes(t.page) ? `${t.name} (${t.page})` : String(t.name);
      const disciplines: string[] = JSON.parse(t.disciplines ?? '[""]');
      disciplines.forEach((d, i) => ktCompetition.set(competitionKey(t.id, i),
        { competition: `kt:${t.id}:${i}\t${disciplineCompetitionName(competition, d, disciplines.length)}`, t: t.id }));
    }
  }

  // ---- Landesverbände
  // players without license: by full name (see matchByName)
  const regionalPlayers = new Map<string, RegionalPlayer[]>();
  for (const spec of opts.region as string[]) {
    const [regionSpec, path] = spec.split('=');
    const [region] = regionSpec.split(':');
    if (!existsSync(path)) continue;
    const db = new Database(path, { readonly: true });
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'player_licenses'").get()) {
      regionalPlayers.set(region, (db.prepare(`SELECT p.id, p.firstName, p.lastName, l.license FROM players p
          LEFT JOIN player_licenses l ON l.player_id = p.id`).all() as any[])
        .map(r => ({ id: r.id, name: `${r.firstName ?? ''} ${r.lastName ?? ''}`, license: r.license ?? undefined })));
    }
    db.close();
  }
  const byName = matchByName(regionalPlayers, new Map([...names].map(([l, n]) => [l, n.name])));

  let lvGames = 0, duplicates = 0;
  const lvPlacements: { key: string; place: number; player: string }[] = [];
  /** Landesverband competition -> Kickertool competitions its games were found in (same tournament) */
  const lvInKt = new Map<string, Map<string, number>>();
  const sameTournament = (key: string, comp: string) => {
    const m = lvInKt.get(key) ?? lvInKt.set(key, new Map()).get(key)!;
    m.set(comp, (m.get(comp) ?? 0) + 1);
  };
  for (const spec of opts.region as string[]) {
    const [regionSpec, path] = spec.split('=');
    const [region, regionName = regionById(region)?.name ?? region] = regionSpec.split(':');
    if (!existsSync(path)) { console.warn(`${region}: ${path} missing, skipped`); continue; }
    const db = new Database(path, { readonly: true });
    const hasLicenses = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'player_licenses'").get();
    if (!hasLicenses) { console.warn(`${region}: no licenses read yet, skipped`); db.close(); continue; }
    const lic = new Map((db.prepare('SELECT player_id, license FROM player_licenses WHERE license IS NOT NULL').all() as any[])
      .map(r => [r.player_id as number, r.license as string]));
    const named = byName.get(region) ?? new Map<number, string>();
    for (const [id, l] of named) lic.set(id, l);
    const playerRows = db.prepare('SELECT id, firstName, lastName FROM players').all() as any[];
    const firstPlayer = new Map<number, any>(playerRows.map((p) => [p.id, p]));
    for (const p of playerRows) {
      const l = lic.get(p.id);
      if (!l || sourceOf.has(l)) continue; // the first region wins
      sourceOf.set(l, { region, id: p.id });
    }
    licensesIn.set(region, new Set(lic.values()));
    // final standings of the Landesverband (tfvb.de): kept by its competition, placed below
    if (allPlayers && db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'placements'").get()) {
      for (const r of db.prepare('SELECT competition_id AS cid, place, player_id AS pid FROM placements').all() as any[]) {
        lvPlacements.push({ key: `${region}:${r.cid}`, place: r.place, player: lic.get(r.pid) ?? regionalKey(region, r.pid) });
      }
    }
    if (allPlayers) regionalProfiles.set(region, playerRows.map((p) => [p.id, lic.get(p.id) ?? regionalKey(region, p.id)]));
    const rows = db.prepare(`SELECT m.position, m.type AS mtype, m.score1, m.score2, m.p1, m.p2, m.p11, m.p22,
        c.id AS cid, c.tfvbId, c.type, c.name, c.year, c.month, c.day
      FROM matches m JOIN competitions c ON c.id = m.competition_id
      ${allPlayers ? '' : 'WHERE c.tfvbId >= 0 -- below zero: Kickertool tournaments, read here directly'}
      ORDER BY c.year, c.month, c.day, c.id, m.position, m.id`).all() as any[];
    // --all-players: also the games the Landesverband shows unrated (a player without profile there),
    // shown unrated here too, in their place between the rated games
    if (allPlayers && db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'unrated_matches'").get()) {
      const order = (r: any) => [r.year * 10000 + r.month * 100 + r.day, r.cid, r.position];
      rows.push(...(db.prepare(`SELECT m.position, m.type AS mtype, m.score1, m.score2, m.p1, m.p2, m.p11, m.p22,
          m.n1, m.n2, m.n11, m.n22, 1 AS unrated, c.id AS cid, c.tfvbId, c.type, c.name, c.year, c.month, c.day
        FROM unrated_matches m JOIN competitions c ON c.id = m.competition_id`).all() as any[]));
      rows.sort((x, y) => { const a = order(x), b = order(y); return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; });
    }
    let n = 0, shownUnrated = 0, unratedCounted = 0;
    for (const r of rows) {
      if (r.unrated) {
        const ids: number[] = r.mtype === 1 ? [r.p1, r.p2] : [r.p1, r.p11, r.p2, r.p22];
        const shown: string[] = (r.mtype === 1 ? [r.n1, r.n2] : [r.n1, r.n11, r.n2, r.n22]).map((x: string | null) => x ?? '?');
        // players with a profile in the Landesverband; '' = only a name
        const ls = ids.map((id) => (id ? lic.get(id) ?? regionalKey(region, id) : ''));
        const half = ls.length / 2;
        const day = r.year * 10000 + r.month * 100 + r.day;
        // the same game from Kickertool: rated there -> already counted; unrated there -> shown from here only
        const nk = namePairKey(shown.slice(0, half), shown.slice(half));
        const kts = ktByName.get(nk);
        const k = kts ? kts.findIndex((d) => Math.abs(d.day - dayNumber(day)) <= 1) : -1;
        if (k >= 0) {
          const [hit] = kts!.splice(k, 1);
          sameTournament(`${region}:${r.cid}`, hit.comp);
          if (hit.rated) { unratedCounted++; continue; }
          ktInLv.add(hit.t);
        }
        const imported = r.tfvbId < 0 ? ktCompetition.get(r.tfvbId) : undefined;
        const competition = imported?.competition ?? `${region}:${r.cid}\t${regionName}: ${r.name}`;
        games.push({ day, type: r.type, competition, key: `${region}:${r.cid}`, a: ls.slice(0, half), b: ls.slice(half),
          s1: r.score1, s2: r.score2, unrated: shown });
        shownUnrated++;
        continue;
      }
      const ids = r.mtype === 1 ? [r.p1, r.p2] : [r.p1, r.p11, r.p2, r.p22];
      const ls = ids.map((id: number) => lic.get(id) ?? (allPlayers ? regionalKey(region, id) : undefined));
      if (ls.some((l: string | undefined) => !l)) continue;
      // Kickertool tournament imported into the Landesverband: its games of licensed players only
      // are read from the cache above; here only those with a player without license
      if (r.tfvbId < 0 && (ls as string[]).every((l) => isLicense(l))) continue;
      for (const [i, l] of (ls as string[]).entries()) {
        if (isLicense(l) || unlicensed.has(l)) continue;
        const p = firstPlayer.get(ids[i]);
        unlicensed.set(l, { first: p?.firstName ?? '', last: p?.lastName ?? '' });
      }
      const half = ls.length / 2;
      const a = ls.slice(0, half) as string[], b = ls.slice(half) as string[];
      const day = r.year * 10000 + r.month * 100 + r.day;
      // already counted from a Kickertool tournament?
      const days = ktIndex.get(pairKey(a, b));
      const i = days ? days.findIndex(d => Math.abs(d.day - dayNumber(day)) <= 1) : -1;
      if (i >= 0) { sameTournament(`${region}:${r.cid}`, days![i].comp); ktInLv.add(days![i].t); days!.splice(i, 1); duplicates++; continue; }
      const imported = r.tfvbId < 0 ? ktCompetition.get(r.tfvbId) : undefined;
      if (imported) ktInLv.add(imported.t);
      const competition = imported?.competition ?? `${region}:${r.cid}\t${regionName}: ${r.name}`;
      games.push({ day, type: r.type, competition, key: `${region}:${r.cid}`, a, b, s1: r.score1, s2: r.score2 });
      n++;
    }
    console.log(`${region}: ${lic.size} players with license (${named.size} of them by name), ${n} games added` +
      (allPlayers ? `, ${shownUnrated} shown unrated (${unratedCounted} rated from Kickertool)` : ''));
    lvGames += n;
    db.close();
  }

  // --all-players: a Landesverband tournament that is also in Kickertool (enough of its games
  // found there) keeps its remaining games (other pairings, players without license) in the
  // Kickertool tournament, so it is listed once on the player pages
  if (allPlayers) {
    let moved = 0;
    const target = new Map<string, string>();
    const left = new Map<string, number>();
    for (const g of games) if (lvInKt.has(g.key)) left.set(g.key, (left.get(g.key) ?? 0) + 1);
    for (const [key, hits] of lvInKt) {
      const [comp, n] = [...hits].sort((x, y) => y[1] - x[1])[0];
      // not by chance: at least two games and a third of the tournament found there
      if (n >= 2 && n * 3 >= n + (left.get(key) ?? 0)) target.set(key, comp);
    }
    for (const g of games) {
      const comp = target.get(g.key);
      if (comp && g.competition.startsWith(`${g.key}\t`)) { g.competition = comp; moved++; }
    }
    console.log(`${target.size} Landesverband tournaments also in Kickertool: ${moved} remaining games listed there`);
  }

  // ---- build
  const tmp = `${out}.tmp`;
  rmSync(tmp, { force: true });
  const db = new ScraperDatabase(tmp, 18, 24);
  db.transaction(() => {
    db.exec(`CREATE TABLE IF NOT EXISTS player_licenses (
      player_id integer NOT NULL, license text, checked_at integer NOT NULL, primary key (player_id))`);
    db.exec(`CREATE TABLE IF NOT EXISTS dtfb_categories (
      player_id integer NOT NULL, categories text NOT NULL, day integer NOT NULL, primary key (player_id))`);
    for (const [l, { cats, day }] of dtfbCategories) {
      db.run('INSERT OR REPLACE INTO dtfb_categories (player_id, categories, day) VALUES (?, ?, ?)', licenseId(l), cats.join(','), day);
    }
    db.exec(`CREATE TABLE IF NOT EXISTS national_sources (
      player_id integer NOT NULL, region text NOT NULL, regional_id integer NOT NULL, primary key (player_id))`);
    // Landesverbände a player is listed in (filter of the ranking)
    db.exec(`CREATE TABLE IF NOT EXISTS player_regions (
      player_id integer NOT NULL, region text NOT NULL, primary key (player_id, region))`);
    // the rating for everyone counts the games of an imported tournament: not shown again unrated
    if (allPlayers) games = games.filter((g) => !g.unrated || !ktInLv.has(g.key));
    const used = new Set(games.flatMap(g => (g.unrated ? [] : [...g.a, ...g.b])));
    const regionalName = new Map<string, string>();
    for (const spec of opts.region as string[]) {
      const [regionSpec, path] = spec.split('=');
    const [region, regionName = regionById(region)?.name ?? region] = regionSpec.split(':');
      if (!existsSync(path)) continue;
      const rdb = new Database(path, { readonly: true });
      for (const [l, s] of sourceOf) {
        if (s.region !== region || regionalName.has(l)) continue;
        const p = rdb.prepare('SELECT firstName, lastName FROM players WHERE id = ?').get(s.id) as any;
        if (p) regionalName.set(l, `${p.firstName ?? ''}\u0000${p.lastName ?? ''}`);
      }
      rdb.close();
    }
    // old pages of the Landesverbände -> the player here (0: none, e.g. only unrated games)
    db.exec(`CREATE TABLE IF NOT EXISTS regional_players (
      region text NOT NULL, regional_id integer NOT NULL, player_id integer NOT NULL, primary key (region, regional_id))`);
    for (const [region, list] of regionalProfiles) {
      for (const [rid, key] of list) {
        db.run('INSERT OR REPLACE INTO regional_players (region, regional_id, player_id) VALUES (?, ?, ?)', region, rid, used.has(key) ? playerIdOf(key) : 0);
      }
    }
    for (const l of used) {
      const id = playerIdOf(l);
      if (!isLicense(l)) {
        const p = unlicensed.get(l)!;
        const i = l.lastIndexOf(':');
        db.addPlayer(id, p.first, p.last);
        db.run('INSERT OR REPLACE INTO national_sources (player_id, region, regional_id) VALUES (?, ?, ?)', id, l.slice(0, i), parseInt(l.slice(i + 1), 10));
        db.run('INSERT OR REPLACE INTO player_regions (player_id, region) VALUES (?, ?)', id, l.slice(0, i));
        continue;
      }
      for (const r of regionsOfLicense(l, (region) => licensesIn.get(region)?.has(l) ?? false)) {
        db.run('INSERT OR REPLACE INTO player_regions (player_id, region) VALUES (?, ?)', id, r);
      }
      // names: the Landesverband's spelling (privacy requests are applied there), else Kickertool's newest
      const regional = regionalName.get(l);
      let first: string, last: string;
      if (regional) [first, last] = regional.split('\u0000');
      else {
        const full = names.get(l)?.name ?? l;
        const i = full.lastIndexOf(' ');
        [first, last] = i > 0 ? [full.slice(0, i), full.slice(i + 1)] : [full, ''];
      }
      db.addPlayer(id, first, last);
      db.setLicense(id, l);
      const s = sourceOf.get(l);
      if (s) db.run('INSERT OR REPLACE INTO national_sources (player_id, region, regional_id) VALUES (?, ?, ?)', id, s.region, s.id);
    }
    games.sort((x, y) => x.day - y.day); // stable: keeps the order within a day
    const comps = new Map<string, number>();
    const positions = new Map<number, number>();
    const unratedOf = new Map<number, { position: number; score1: number; score2: number; playerIds: number[]; names: string[] }[]>();
    let unratedCount = 0;
    for (const g of games) {
      // unrated and nobody with a profile here: shown nowhere
      if (g.unrated && ![...g.a, ...g.b].some((x) => used.has(x))) continue;
      let cid = comps.get(g.competition);
      if (cid == null) {
        const name = g.competition.split('\t')[1];
        cid = db.addCompetition(comps.size + 1, g.type, name,
          { year: Math.floor(g.day / 10000), month: Math.floor(g.day / 100) % 100, day: g.day % 100, hour: 12, minute: 0 });
        comps.set(g.competition, cid);
      }
      const pos = positions.get(cid) ?? 0;
      if (g.unrated) {
        // between the rated games around it: position of the last rated game + a fraction
        const list = unratedOf.get(cid) ?? unratedOf.set(cid, []).get(cid)!;
        const since = list.filter((u) => u.position > pos - 1).length;
        const ids = [...g.a, ...g.b].map((x) => (used.has(x) ? playerIdOf(x) : 0));
        list.push({ position: pos - 1 + (since + 1) / 1_000_000, score1: g.s1, score2: g.s2, playerIds: ids, names: g.unrated });
        unratedCount++;
        continue;
      }
      positions.set(cid, pos + 1);
      if (g.a.length === 1) db.addSingleMatch(cid, pos, g.s1, g.s2, playerIdOf(g.a[0]), playerIdOf(g.b[0]));
      else db.addDoubleMatch(cid, pos, g.s1, g.s2, playerIdOf(g.a[0]), playerIdOf(g.a[1]), playerIdOf(g.b[0]), playerIdOf(g.b[1]));
    }
    for (const [cid, list] of unratedOf) db.setUnratedMatches(cid, list);
    // final standings: Kickertool's, else the Landesverband's (in the competition its games are listed in)
    if (allPlayers) {
      const competitionOfKey = new Map<string, string>();
      for (const g of games) if (!competitionOfKey.has(g.key)) competitionOfKey.set(g.key, g.competition);
      for (const p of lvPlacements) {
        const competition = competitionOfKey.get(p.key);
        if (competition) addStanding(competition, p.place, [p.player], '', false);
      }
      db.exec('ALTER TABLE placements ADD COLUMN bracket text');
      let placed = 0;
      for (const [competition, list] of standings) {
        const cid = comps.get(competition);
        if (cid == null) continue;
        const fromKt = list.some((x) => x.kt);
        for (const x of [...list].sort((a, b) => a.place - b.place)) {
          if (fromKt && !x.kt) continue;
          for (const k of x.keys) if (used.has(k)) {
            db.run('INSERT OR IGNORE INTO placements (competition_id, place, player_id, bracket) VALUES (?, ?, ?, ?)', cid, x.place, playerIdOf(k), x.bracket || null);
            placed++;
          }
        }
      }
      console.log(`${placed} final places stored`);
    }
    console.log(`Built: ${comps.size} competitions, ${games.filter((g) => !g.unrated).length} games, ${unratedCount} shown unrated (${ktGames} Kickertool, ${lvGames} Landesverbände, ${duplicates} duplicates skipped), ${used.size} players`);
  });
  db.recompute();
  db.close();
  renameSync(tmp, out);
  cache.close();
  if (failures > 0) process.exitCode = 2;
}

if (process.argv[1]?.endsWith('national.ts') || process.argv[1]?.endsWith('national.js')) {
  main().catch(e => { console.error(e); process.exit(1); });
}
