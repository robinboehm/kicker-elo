import type { APIRoute } from 'astro';
import { KickerEloDatabase } from '../../database/sqlite';
import { MAIN_REGION } from '../../regions';

/** Player index of the one rating for lookups by name (Telegram bot): [id, name, combined ELO, matches]. */
export const GET: APIRoute = () => {
  const db = new KickerEloDatabase(MAIN_REGION.db);
  const rows = db
    .getRanking('combined')
    .filter((r: any) => r.matchCount > 0)
    .map((r: any) => [r.player.id, `${r.player.firstName} ${r.player.lastName}`.trim(), Math.round(r.rating), r.matchCount]);
  db.close();
  return new Response(JSON.stringify(rows), { headers: { 'Content-Type': 'application/json' } });
};
