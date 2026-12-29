import Database from 'better-sqlite3';
import { MAIN_REGION, legacyRegions, lvRankingUrl, type Region } from '../regions';
import { CURRENT_WRAPPED_YEAR, WRAPPED_YEARS, wrappedData } from '../database/wrapped';

/**
 * Old pages of the Landesverbände (own ratings until 12/2026) and their redirects
 * into the one rating: /berlin/players/7662/ -> /de/players/202098/.
 * The table regional_players of the one rating (national.ts --all-players) has every
 * profile of each Landesverband, 0 for a person without a player there.
 */
let cache: Map<string, Map<number, number>> | null = null;

export function regionalPlayers(region: Region): Map<number, number> {
  if (!cache) {
    cache = new Map();
    const db = new Database(MAIN_REGION.db, { readonly: true });
    // without the table every old link would break: better no build than a broken site
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'regional_players'").get()) {
      db.close();
      throw new Error(`${MAIN_REGION.db} has no table regional_players (national.ts --all-players too old): the old pages could not forward`);
    }
    for (const r of db.prepare('SELECT region, regional_id AS rid, player_id AS pid FROM regional_players').all() as { region: string; rid: number; pid: number }[]) {
      (cache.get(r.region) ?? cache.set(r.region, new Map()).get(r.region)!).set(r.rid, r.pid);
    }
    db.close();
  }
  return cache.get(region.id) ?? new Map();
}

/** the page of an old player id of a Landesverband, else the Landesverband's ranking */
export const playerTarget = (region: Region, id: number) => {
  const pid = regionalPlayers(region).get(id);
  return pid ? `${MAIN_REGION.base}/players/${pid}/` : lvRankingUrl(region);
};

const activeCache = new Map<number, Set<number>>();

/** the Wrapped of an old player id, else the player page */
export function wrappedTarget(region: Region, id: number, year: number = CURRENT_WRAPPED_YEAR) {
  const pid = regionalPlayers(region).get(id);
  if (!pid) return lvRankingUrl(region);
  const active = activeCache.get(year) ?? activeCache.set(year, new Set(wrappedData(MAIN_REGION.db, MAIN_REGION.championship?.pattern ?? null).activePlayers(year))).get(year)!;
  return active.has(pid) ? `${MAIN_REGION.base}/players/${pid}/wrapped/${year}/` : `${MAIN_REGION.base}/players/${pid}/`;
}

/** [region, old id] of every old player page */
export const legacyPlayerPaths = () =>
  legacyRegions().flatMap((region) => [...regionalPlayers(region).keys()].map((id) => ({ region, id })));

export { WRAPPED_YEARS };
