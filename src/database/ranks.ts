import { KickerEloDatabase } from './sqlite';

/** Ranking default: only players with a rated game within this many years. */
export const DEFAULT_ACTIVE_YEARS = 1;
export const activeSince = (years: number) => Math.floor(Date.now() / 1000) - Math.round(years * 365.25 * 86400);

/** Platz = 1 + Anzahl mit höherer Gesamt-ELO: Gleichstand teilt sich den Platz (wie im Wrapped). */
export const rankOf = (ratings: number[], rating: number) => 1 + ratings.filter((r) => r > rating).length;

export interface PlayerRank {
  /** Place among the active players; null if the player is not active. */
  active: number | null;
  activeTotal: number;
  all: number;
  allTotal: number;
}

let cache: Map<number, PlayerRank> | undefined;

/** Combined-ELO places of everyone with a rated game, same rules as the ranking page. */
export function combinedRanks(dbPath: string): Map<number, PlayerRank> {
  if (cache) return cache;
  const db = new KickerEloDatabase(dbPath);
  const everyone = db.getRanking('combined').filter((e) => e.matchCount > 0);
  db.close();
  const since = activeSince(DEFAULT_ACTIVE_YEARS);
  const isActive = (e: (typeof everyone)[number]) => (e.lastPlayed ?? 0) >= since;
  const all = everyone.map((e) => e.combined);
  const active = everyone.filter(isActive).map((e) => e.combined);
  cache = new Map(everyone.map((e) => [e.player.id, {
    active: isActive(e) ? rankOf(active, e.combined) : null,
    activeTotal: active.length,
    all: rankOf(all, e.combined),
    allTotal: all.length,
  }]));
  return cache;
}
