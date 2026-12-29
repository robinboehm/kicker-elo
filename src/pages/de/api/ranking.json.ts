import type { APIRoute } from 'astro';
import { openReadonly, ranking } from '../../../database/api';
import { MAIN_REGION } from '../../../regions';

// Bot data of the one rating (like /api/ranking.json for Berlin), for moving the Telegram bot
export const GET: APIRoute = () => {
  const db = openReadonly(MAIN_REGION.db);
  const body = { generatedAt: new Date().toISOString(), players: ranking(db) };
  db.close();
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
};
