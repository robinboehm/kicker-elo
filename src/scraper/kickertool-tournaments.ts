/**
 * Challenger and Mini-Challenger tournaments of the DTFB calendar (Kickertool) for
 * the rating of a Landesverband whose own site does not have them (Bayern, Hessen,
 * Baden-Württemberg, …). Read from the Kickertool cache of the Germany-wide rating
 * (de-cache.sqlite, format 2: with disciplines and players without license).
 *
 * - Which tournaments: the name says Challenger or Mini-Challenger ("Herbstchallenger",
 *   "Minichallenger_MDYP_19"), or Landesmeisterschaft ("Bayerische Meisterschaft 2026");
 *   no DYP, Monster-DYP, club or fun tournaments. The file
 *   sources/kickertool-turniere.tsv adds or removes single tournaments by hand.
 * - Which Landesverband: that of the organizer (Kickertool result page): the license
 *   prefix most of the players of all its tournaments hold, if at least half of them have
 *   a number (else none: foreign or purely local). sources/kickertool-veranstalter.tsv
 *   fixes single organizers.
 * - Not twice: a tournament whose games the Landesverband's own site already has
 *   (same teams within a day, by license) is left out.
 * - Players: by license to the stored profile, else by unique full name, else a new
 *   profile (ids from 90,000,000 on, never used by the sites).
 * - One competition per discipline ("Herbstchallenger Augsburg: Herreneinzel"), with an
 *   id below zero (no site uses those). Kickertool knows draws; no sets: 1:0 / 1:1.
 */
import Database from 'better-sqlite3';
import { existsSync, readFileSync } from 'node:fs';
import { ScraperDatabase } from './database.js';
import { CompetitionType } from '../types/database.js';
import type { ScrapedCompetition } from './scrape-utils.js';
import { CACHE_VERSION_GAMES, isLicense, splitKtName, disciplineCompetitionName, type CompactGame } from './national.js';

export const FIRST_NEW_PLAYER_ID = 90_000_000;

/** license prefixes of the Landesverbände (docs/lizenznummern.md); Berlin takes only its own tournaments */
export const REGION_PREFIXES: Record<string, string[]> = {
  'bayern': ['00'], 'baden-wuerttemberg': ['01'], 'hamburg': ['05'], 'hessen': ['06'], 'saarland': ['07'],
  'niedersachsen': ['08'], 'nrw': ['10'], 'rheinland-pfalz': ['11'], 'mtfv': ['12', '15'], 'schleswig-holstein': ['14'], 'bremen': ['50'],
};
/** an organizer's Landesverband: the most common one, with at least this share of its licensed players … */
const MIN_SHARE = 0.4;
/** … if at least this share of its players have a license at all */
const MIN_LICENSED = 0.5;
/** at least this share of a tournament's licensed games already stored = the site has it */
const DUPLICATE_SHARE = 0.3;

/** Challenger or Mini-Challenger, by name ("DoDo BYP (kein Challenger)" is none) */
export const isChallenger = (name: string) => /challenger/i.test(name) && !/kein(e|en)?\s+(mini[\s_-]*)?challenger/i.test(name);
/** championship of a Landesverband ("Bayerische Meisterschaft 2026", "NRW Landesmeisterschaft"), not of a club, town or Germany */
export const isLvChampionship = (name: string) =>
  /meisterschaft/i.test(name) && !/(vereins|stadt|club|klub|kreis|bezirks|orts|deutsche|dm\b|hochschul|firmen)\S*meisterschaft|deutsche\s+meisterschaft|vereinsmeister/i.test(name);
/** "Teilnehmer X", "Gast 3", "Spieler 12", "Freilos": no person */
export const isPlaceholder = (name: string) =>
  !/\p{L}{2}/u.test(name) || /^(teilnehmer(in)?|spieler(in)?|player|gast|guest|freilos|bye|team|n\.?\s?n\.?|unbekannt|x+)(\s+\S{1,3})?$/i.test(name.trim());
/** counts for a Landesverband */
export const isRanked = (name: string) => isChallenger(name) || isLvChampionship(name);
export const isMiniChallenger = (name: string) => /mini[\s_-]*challenger/i.test(name);

/** sources/kickertool-turniere.tsv: "<kickertool id>\t+|-  # name" */
export function readTournamentOverrides(path: string): Map<string, boolean> {
  const out = new Map<string, boolean>();
  if (!existsSync(path)) return out;
  for (const raw of readFileSync(path, 'utf8').split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [id, sign] = line.split(/\s+/);
    if (sign !== '+' && sign !== '-') throw new Error(`${path}: "${raw}": second column must be + or -`);
    out.set(id, sign === '+');
  }
  return out;
}

const PREFIX_REGION = new Map(Object.entries(REGION_PREFIXES).flatMap(([r, ps]) => ps.map(p => [p, r] as [string, string])));
PREFIX_REGION.set('02', 'tfvb');

/** sources/kickertool-veranstalter.tsv: "<result page name>\t<region id, or - for none>" */
export function readOrganizers(path: string): Map<string, string | null> {
  const out = new Map<string, string | null>();
  if (!existsSync(path)) return out;
  for (const raw of readFileSync(path, 'utf8').split('\n')) {
    const line = raw.replace(/\s#.*$/, '').replace(/^#.*/, '').trimEnd();
    if (!line.trim()) continue;
    const [name, region] = line.split('\t').map(x => x.trim());
    if (!name || !region) throw new Error(`${path}: "${raw}": <organizer> TAB <region id or ->`);
    out.set(name, region === '-' ? null : region);
  }
  return out;
}

/** stable id below zero for a Kickertool tournament discipline */
export function competitionKey(tournamentId: string, discipline: number): number {
  let h = 2166136261;
  for (const ch of `${tournamentId}|${discipline}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return -(1 + (h % 2_000_000_000));
}

const fullKey = (name: string) => name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const nameKey = (first: string, last: string) => fullKey(`${first} ${last}`);

export interface KickertoolImport {
  tfvbId: number;
  competition: ScrapedCompetition;
  licenses: [number, string][];
}

export function kickertoolTournaments(db: ScraperDatabase, cachePath: string, prefixes: string[],
  files: { tournaments?: string; organizers?: string } = {}, log: (line: string) => void = () => {}): KickertoolImport[] {
  const cache = new Database(cachePath, { readonly: true });
  const cols = new Set((cache.prepare('PRAGMA table_info(kickertool)').all() as any[]).map(c => c.name));
  if (!cols.has('v')) { cache.close(); console.log('Kickertool cache in the old format: no tournaments yet'); return []; }
  const rows = cache.prepare(`SELECT id, day, name, page, games, names, disciplines FROM kickertool
    WHERE day > 0 AND v >= ? AND games != '[]' ORDER BY day, id`).all(CACHE_VERSION_GAMES) as any[];
  cache.close();
  const overrides = files.tournaments ? readTournamentOverrides(files.tournaments) : new Map<string, boolean>();
  const organizers = files.organizers ? readOrganizers(files.organizers) : new Map<string, string | null>();

  // players of the database: by license and by unique full name
  // the site's own profiles (ids below FIRST_NEW_PLAYER_ID) go first
  const raw = db.raw();
  const byLicense = new Map<string, number>();
  if (raw.prepare("SELECT 1 FROM sqlite_master WHERE name = 'player_licenses'").get()) {
    for (const r of raw.prepare('SELECT player_id, license FROM player_licenses WHERE license IS NOT NULL ORDER BY player_id DESC').all() as any[]) byLicense.set(r.license, r.player_id);
  }
  const byName = new Map<string, number | null>(); // null = more than one
  // profiles made here earlier, by name: reused when the name is ambiguous on the site
  // (else every run would make a new one)
  const ownByName = new Map<string, number>();
  for (const p of raw.prepare('SELECT id, firstName, lastName FROM players ORDER BY id').all() as any[]) {
    const k = nameKey(p.firstName ?? '', p.lastName ?? '');
    if (p.id >= FIRST_NEW_PLAYER_ID && !ownByName.has(k)) ownByName.set(k, p.id);
    if (!byName.has(k)) byName.set(k, p.id);
    else if (p.id < FIRST_NEW_PLAYER_ID) byName.set(k, null);
  }
  let nextId = Math.max(FIRST_NEW_PLAYER_ID, ((raw.prepare('SELECT MAX(id) AS m FROM players').get() as any).m ?? 0) + 1);

  // Landesverband of an organizer (Kickertool result page; a tournament without one stands alone):
  // the license prefix most of the distinct players of all its tournaments hold, if numbers are
  // the rule there at all (foreign organizers, purely local fun tournaments: no Landesverband)
  // without a page: tournaments of the same name without numbers ("3. RSL Mini-Challenger (M-DYP) 2026")
  const organizer = (t: any) => (t.page ? `page:${t.page}` : `name:${String(t.name).replace(/[\d.#_-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()}`);
  const organizerRegion = new Map<string, string | null>();
  {
    const seen = new Map<string, Set<string>>();
    for (const t of rows) {
      const set = seen.get(organizer(t)) ?? seen.set(organizer(t), new Set()).get(organizer(t))!;
      for (const [a, b] of JSON.parse(t.games) as CompactGame[]) for (const p of [...a, ...b]) set.add(p);
    }
    for (const [org, players] of seen) {
      const fixed = organizers.get(org.replace(/^(page|name):/, ''));
      if (fixed !== undefined) { organizerRegion.set(org, fixed); continue; }
      const lics = [...players].filter(isLicense);
      const count = new Map<string, number>();
      for (const l of lics) { const r = PREFIX_REGION.get(l.slice(0, 2)); if (r) count.set(r, (count.get(r) ?? 0) + 1); }
      const [top, n] = [...count].sort((x, y) => y[1] - x[1])[0] ?? [null, 0];
      organizerRegion.set(org, top && lics.length >= MIN_LICENSED * players.size && n >= MIN_SHARE * lics.length ? top : null);
    }
  }
  const myRegion = PREFIX_REGION.get(prefixes[0]);

  const out: KickertoolImport[] = [];
  let skippedLv = 0, skippedType = 0, skippedDup = 0;
  for (const t of rows) {
    const override = overrides.get(t.id);
    if (override === false || (override === undefined && !isRanked(t.name))) { skippedType++; continue; }
    const names: Record<string, string> = JSON.parse(t.names);
    for (const [id, n] of Object.entries(names)) if (!isLicense(id) && isPlaceholder(n)) delete names[id];
    // a player without number and without (real) name cannot be told apart: leave such games out
    const games = (JSON.parse(t.games) as CompactGame[]).filter(([a, b]) => [...a, ...b].every(id => names[id] || byLicense.has(id)));
    if (!games.length) continue;
    const region = override === true ? 'own' : organizerRegion.get(organizer(t)) ?? null;
    if (override === true ? !games.some(([a, b]) => [...a, ...b].some(l => prefixes.includes(l.slice(0, 2)))) : region !== myRegion) { skippedLv++; continue; }

    // already on the site? (same teams within a day, by license or full name, in tournaments not imported from here)
    const shift = (d: number, n: number) => {
      const x = new Date(Date.UTC(Math.floor(d / 10000), Math.floor(d / 100) % 100 - 1, d % 100) + n * 86400_000);
      return x.getUTCFullYear() * 10000 + (x.getUTCMonth() + 1) * 100 + x.getUTCDate();
    };
    const pair = (a: string[], b: string[]) => [a.slice().sort().join('+'), b.slice().sort().join('+')].sort().join(' vs ');
    const imported = new Set((raw.prepare('SELECT id FROM competitions WHERE tfvbId < 0').all() as any[]).map(r => r.id));
    const stored = new Set<string>();
    for (const g of db.tournamentGames(shift(t.day, -1), shift(t.day, 1))) {
      if (imported.has(g.competitionId)) continue;
      const [a, b] = g.type === 1 ? [[g.l1, g.n1], [g.l2, g.n2]].map(x => [x]) : [[[g.l1, g.n1], [g.l11, g.n11]], [[g.l2, g.n2], [g.l22, g.n22]]];
      if ([...a, ...b].every(([l]) => l)) stored.add(pair(a.map(([l]) => l!), b.map(([l]) => l!)));
      stored.add(pair(a.map(([, n]) => fullKey(n ?? '')), b.map(([, n]) => fullKey(n ?? ''))));
    }
    const ktName = (id: string) => fullKey(splitKtName(names[id] ?? '').join(' '));
    const dup = games.filter(([a, b]) => ([...a, ...b].every(isLicense) && stored.has(pair(a, b))) || stored.has(pair(a.map(ktName), b.map(ktName)))).length;
    if (stored.size && dup / games.length >= DUPLICATE_SHARE) {
      skippedDup++;
      log(`${t.day} ${t.name}: already on the site (${dup} of ${games.length} games)`);
      continue;
    }
    log(`${t.day} ${t.name} (${t.page || '-'}): ${games.length} games`);

    const disciplines: string[] = JSON.parse(t.disciplines ?? '[""]');
    const players = new Map<number, { id: number; firstName: string; lastName: string }>();
    const licenses: [number, string][] = [];
    const idOf = (kt: string): number => {
      const [first, last] = splitKtName(names[kt] ?? '');
      let id = isLicense(kt) ? byLicense.get(kt) : undefined;
      if (id === undefined) {
        const k = nameKey(first, last);
        const found = k ? byName.get(k) : undefined;
        if (typeof found === 'number') id = found;
        else if (k && !isLicense(kt) && ownByName.has(k)) id = ownByName.get(k)!;
        else {
          id = nextId++;
          if (k && !byName.has(k)) byName.set(k, id);
          if (k && !isLicense(kt) && !ownByName.has(k)) ownByName.set(k, id);
          players.set(id, { id, firstName: first || kt, lastName: last });
        }
        if (isLicense(kt)) { byLicense.set(kt, id); licenses.push([id, kt]); }
      }
      return id;
    };

    const page = t.page && !String(t.name).includes(t.page) ? ` (${t.page})` : '';
    const [year, month, day] = [Math.floor(t.day / 10000), Math.floor(t.day / 100) % 100, t.day % 100];
    for (let d = 0; d < disciplines.length; d++) {
      const list = games.filter(g => (g[3] ?? 0) === d);
      if (!list.length) continue;
      // "Mini" in the name halves the k-factor (elo-rating.ts)
      let name = disciplineCompetitionName(`${t.name}${page}`, disciplines[d], disciplines.length);
      if (isMiniChallenger(t.name) && !name.includes('Mini')) name += ' (Mini-Challenger)';
      const matches = list.map(([a, b, r], i) => ({
        position: i,
        score1: r === 0.5 ? 1 : r === 1 ? 1 : 0,
        score2: r === 0.5 ? 1 : r === 1 ? 0 : 1,
        playerIds: [...a.map(idOf), ...b.map(idOf)],
      }));
      out.push({
        tfvbId: competitionKey(t.id, d),
        competition: { name, dateTime: { year, month, day, hour: 12, minute: 0 }, players: [...players.values()], matches, warnings: [] },
        licenses: [...licenses],
      });
    }
  }
  console.log(`Kickertool tournaments: ${out.length} disciplines for this rating; left out: ${skippedType} not (Mini-)Challenger, ` +
    `${skippedLv} other Landesverband, ${skippedDup} already on the site`);
  return out;
}
