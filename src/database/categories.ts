import Database from 'better-sqlite3';
import { existsSync, readFileSync } from 'node:fs';
import { builtRegions, type Region } from '../regions';

/**
 * Categories for the ranking filter (Damen, Junioren, Senioren). No source stores
 * gender or age, so a player belongs to a category if they played its discipline
 * in a tournament ("…: Damen Einzel", "…: Junioren Doppel"), in any rating: the
 * player number (license) carries it over to the other ratings and Deutschland.
 * For players with a DTFB number the DTFB player database decides where it is known
 * (Kickertool exports carry "women"/"men", "senior", "junior"; table dtfb_categories
 * of Deutschland). sources/kategorien/<id>.tsv corrects it by hand (see the head of those files).
 *
 * Only the discipline counts (the part after the last ":"), never the event name
 * ("DTFB Challenger Damen, Junioren, Senioren: Junioren Einzel" is Junioren), and
 * only tournaments: league games carry team names ("… vs. Kickerfabrik Damen").
 */
export interface Category {
  id: string;
  label: string;
  /** discipline names of the category */
  pattern: RegExp;
  /** auto-detected members only count this many years after their last game in the category */
  expireYears?: number;
}

export const CATEGORIES: Category[] = [
  { id: 'damen', label: 'Damen', pattern: /damen|frauen|ladies|women|juniorinnen/i },
  // juniors grow up: only who played a junior discipline in the last two years
  { id: 'junioren', label: 'Junioren', pattern: /junior|jugend|\bu ?(1[0-9]|2[01])\b/i, expireYears: 2 },
  { id: 'senioren', label: 'Senioren', pattern: /senior|\bü ?[4-7]0\b|\bue ?[4-7]0\b/i },
];

/** disciplines that mix categories: open, mixed, joint preliminary rounds, "Damen und Senioren" */
const MIXED = /herren|offen|open|mixed|vorrunde|gemeinsam|\bund\b|\//i;

/** the categories of a tournament discipline ("Juniorinnen Einzel": Damen and Junioren) */
export function categoriesOf(competitionName: string): Category[] {
  const name = competitionName ?? '';
  const discipline = name.includes(':') ? name.slice(name.lastIndexOf(':') + 1) : name;
  if (MIXED.test(discipline)) return [];
  return CATEGORIES.filter((c) => c.pattern.test(discipline));
}

/** "05-2039" -> 502039, the player id in Deutschland */
const licenseNumber = (license: string) => {
  const [lv, nr] = license.split('-');
  return parseInt(lv, 10) * 100000 + parseInt(nr, 10);
};

interface Correction { add: boolean; region?: string; id?: number; license?: number }

/** sources/kategorien/<id>.tsv: "<wertung>:<id>" or "<LL-NNNN>", TAB, "+" or "-", # comment */
export function readCorrections(path: string): Correction[] {
  if (!existsSync(path)) return [];
  const out: Correction[] = [];
  for (const raw of readFileSync(path, 'utf8').split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [key, sign] = line.split(/\s+/);
    if (sign !== '+' && sign !== '-') throw new Error(`${path}: "${raw}": second column must be + or -`);
    const add = sign === '+';
    if (/^\d{2}-\d+$/.test(key)) out.push({ add, license: licenseNumber(key) });
    else {
      const m = key.match(/^([a-z-]+):(\d+)$/);
      if (!m) throw new Error(`${path}: "${raw}": expected <wertung>:<id> or a player number like 02-0174`);
      out.push({ add, region: m[1], id: Number(m[2]) });
    }
  }
  return out;
}

interface RegionData {
  /** player -> category -> last game in that category (unix seconds) */
  detected: Map<number, Map<string, number>>;
  /** player -> player number (Deutschland: the id itself) */
  license: Map<number, number>;
  /** Deutschland only: player number -> DTFB categories ("women", "senior", …) and their day (unix seconds) */
  official: Map<number, { cats: string[]; t: number }>;
  /** one rating for everyone: "<rating>:<id>" of a Landesverband profile -> player id here */
  sources: Map<string, number>;
}

/** DTFB categories (Kickertool's player database) of a category: undefined = says nothing about it */
export function officialMember(category: string, cats: string[]): boolean | undefined {
  if (!cats.length) return undefined;
  if (category === 'damen') return cats.includes('women') ? true : cats.includes('men') ? false : undefined;
  if (category === 'senioren') return cats.includes('senior');
  if (category === 'junioren') return cats.includes('junior');
  return undefined;
}

function readRegion(region: Region): RegionData {
  const db = new Database(region.db, { readonly: true });
  const detected = new Map<number, Map<string, number>>();
  const comps = db.prepare('SELECT id, name, unixTimestamp AS t FROM competitions WHERE type = 3').all() as { id: number; name: string; t: number }[];
  const players = db.prepare('SELECT p1, p2, p11, p22 FROM matches WHERE competition_id = ?');
  for (const c of comps) {
    const found = categoriesOf(c.name);
    if (!found.length) continue;
    for (const m of players.all(c.id) as Record<string, number>[]) {
      for (const p of [m.p1, m.p2, m.p11, m.p22]) {
        if (!p) continue;
        const cats = detected.get(p) ?? new Map<string, number>();
        for (const cat of found) cats.set(cat.id, Math.max(cats.get(cat.id) ?? 0, c.t ?? 0));
        detected.set(p, cats);
      }
    }
  }
  const license = new Map<number, number>();
  if (region.national) {
    for (const r of db.prepare('SELECT player_id AS id FROM elo_current').all() as { id: number }[]) license.set(r.id, r.id);
  } else if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'player_licenses'").get()) {
    for (const r of db.prepare('SELECT player_id AS id, license FROM player_licenses WHERE license IS NOT NULL').all() as { id: number; license: string }[]) {
      if (/^\d{2}-\d+$/.test(r.license)) license.set(r.id, licenseNumber(r.license));
    }
  }
  const official = new Map<number, { cats: string[]; t: number }>();
  if (region.national && db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'dtfb_categories'").get()) {
    for (const r of db.prepare('SELECT player_id AS id, categories, day FROM dtfb_categories').all() as { id: number; categories: string; day: number }[]) {
      const t = Date.UTC(Math.floor(r.day / 10000), Math.floor(r.day / 100) % 100 - 1, r.day % 100) / 1000;
      official.set(r.id, { cats: r.categories.split(',').filter(Boolean), t });
    }
  }
  const sources = new Map<string, number>();
  // every profile of each Landesverband (regional_players), else the one profile it came from (older databases)
  if (region.unified && db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'regional_players'").get()) {
    for (const r of db.prepare('SELECT player_id AS id, region, regional_id AS rid FROM regional_players WHERE player_id > 0').all() as { id: number; region: string; rid: number }[]) {
      sources.set(`${r.region}:${r.rid}`, r.id);
    }
  } else if (region.unified && db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'national_sources'").get()) {
    for (const r of db.prepare('SELECT player_id AS id, region, regional_id AS rid FROM national_sources').all() as { id: number; region: string; rid: number }[]) {
      sources.set(`${r.region}:${r.rid}`, r.id);
    }
  }
  db.close();
  return { detected, license, official, sources };
}

let cache: Map<string, Map<number, string[]>> | null = null;

/** Members per category of every built rating: rating id -> player id -> category ids. */
export function categoryMembers(region: Region): Map<number, string[]> {
  if (!cache) cache = computeAll();
  return cache.get(region.id) ?? new Map();
}

function computeAll(): Map<string, Map<number, string[]>> {
  const regions = builtRegions();
  const data = new Map(regions.map((r) => [r.id, readRegion(r)]));
  const now = Date.now() / 1000;
  const result = new Map<string, Map<number, string[]>>();
  const perCategory = new Map<string, Map<string, Set<number>>>(); // category -> region -> players

  for (const cat of CATEGORIES) {
    const fresh = (t: number) => !cat.expireYears || t >= now - cat.expireYears * 365.25 * 86400;
    // player numbers in the category, from every rating
    const byLicense = new Map<number, number>();
    for (const { detected, license } of data.values()) {
      for (const [p, cats] of detected) {
        const t = cats.get(cat.id);
        const l = license.get(p);
        if (t !== undefined && l) byLicense.set(l, Math.max(byLicense.get(l) ?? 0, t));
      }
    }
    // the DTFB player database (Kickertool) knows gender and age class: it wins over the
    // disciplines played ("Damen und Senioren Challenger" with one joint preliminary round)
    const official = new Map<number, boolean>();
    for (const { official: o } of data.values()) {
      for (const [l, { cats, t }] of o) {
        const member = officialMember(cat.id, cats);
        if (member === undefined) continue;
        official.set(l, member);
        if (member) byLicense.set(l, Math.max(byLicense.get(l) ?? 0, t));
      }
    }
    const corrections = readCorrections(`sources/kategorien/${cat.id}.tsv`);
    const removedLicenses = new Set(corrections.filter((c) => !c.add && c.license).map((c) => c.license!));
    const addedLicenses = new Set(corrections.filter((c) => c.add && c.license).map((c) => c.license!));
    // a correction by rating id also applies to that person's player number elsewhere
    for (const c of corrections) {
      if (!c.region) continue;
      const l = data.get(c.region)?.license.get(c.id!);
      if (l) (c.add ? addedLicenses : removedLicenses).add(l);
    }

    const sets = new Map<string, Set<number>>();
    for (const region of regions) {
      const { detected, license } = data.get(region.id)!;
      const members = new Set<number>();
      for (const [p, cats] of detected) { const t = cats.get(cat.id); if (t !== undefined && fresh(t)) members.add(p); }
      for (const [p, l] of license) {
        const t = byLicense.get(l);
        if (t !== undefined && fresh(t)) members.add(p);
        if (official.get(l) === false) members.delete(p);
        if (addedLicenses.has(l)) members.add(p);
        if (removedLicenses.has(l)) members.delete(p);
      }
      const { sources } = data.get(region.id)!;
      for (const c of corrections) {
        // in the rating for everyone, a correction of a Landesverband profile applies to its player
        const p = c.region === region.id ? c.id! : c.region ? sources.get(`${c.region}:${c.id}`) : undefined;
        if (p === undefined) continue;
        if (c.add) members.add(p); else members.delete(p);
      }
      sets.set(region.id, members);
    }
    perCategory.set(cat.id, sets);
  }

  for (const region of regions) {
    const map = new Map<number, string[]>();
    for (const cat of CATEGORIES) {
      for (const p of perCategory.get(cat.id)!.get(region.id)!) map.set(p, [...(map.get(p) ?? []), cat.id]);
    }
    result.set(region.id, map);
  }
  return result;
}
