import type { APIRoute } from 'astro';
import { KickerEloDatabase } from '../database/sqlite';
import { builtRegions } from '../regions';

/**
 * Name search of the start page, over every public rating:
 *   { r: [{ base, name }], p: [[name, [[rating index, player id, combined ELO], …]], …] }
 * One entry per name; Deutschland first, then the Landesverbände.
 */
export const GET: APIRoute = () => {
  const regions = builtRegions().filter((r) => !r.hidden).sort((a, b) => Number(!!b.national) - Number(!!a.national));
  const byName = new Map<string, [number, number, number][]>();
  regions.forEach((region, ri) => {
    const db = new KickerEloDatabase(region.db);
    for (const e of db.getRanking('combined')) {
      if (e.matchCount === 0) continue;
      const name = `${e.player.firstName} ${e.player.lastName}`.trim();
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name)!.push([ri, e.player.id, Math.round(e.rating)]);
    }
    db.close();
  });
  const body = {
    r: regions.map((r) => ({ base: r.base, name: r.name })),
    p: [...byName].sort((a, b) => a[0].localeCompare(b[0], 'de')),
  };
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
};
