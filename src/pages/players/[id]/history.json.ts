import type { APIRoute, GetStaticPaths } from 'astro';
import { KickerEloDatabase } from '../../../database/sqlite';
import { buildPlayerHistory } from '../../../database/player-history';

export const getStaticPaths: GetStaticPaths = () => {
  const db = new KickerEloDatabase('./db-tfvb.sqlite');
  const players = db.getAllPlayers();
  db.close();
  return players.map((p) => ({ params: { id: String(p.id) } }));
};

// Complete history. The player page renders the newest 10 competitions itself and skips them here;
// the Telegram bot needs all of them for head-to-head questions.
export const GET: APIRoute = ({ params }) => {
  const db = new KickerEloDatabase('./db-tfvb.sqlite');
  const history = buildPlayerHistory(db, Number(params.id));
  db.close();
  return new Response(JSON.stringify(history), { headers: { 'Content-Type': 'application/json' } });
};
