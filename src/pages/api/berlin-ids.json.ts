import type { APIRoute } from 'astro';
import { BERLIN, MAIN_REGION } from '../../regions';
import { regionalPlayers } from '../../views/legacy';

/**
 * Berlin player id (until 12/2026: /players/<id>/, the Telegram bot's subscriptions)
 * -> id in the one rating (/de/players/<id>/), 0 if none. For moving the bot's data.
 */
export const GET: APIRoute = () => {
  const ids = Object.fromEntries([...regionalPlayers(BERLIN)].sort((a, b) => a[0] - b[0]));
  return new Response(JSON.stringify({ rating: MAIN_REGION.base, ids }), { headers: { 'Content-Type': 'application/json' } });
};
