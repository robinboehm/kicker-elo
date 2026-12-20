import type { APIRoute, GetStaticPaths } from 'astro';
import { KickerEloDatabase } from '../../../database/sqlite';
import { buildPlayerHistory } from '../../../database/player-history';

export const getStaticPaths: GetStaticPaths = () => {
  const db = new KickerEloDatabase('./db-tfvb.sqlite');
  const players = db.getAllPlayers();
  db.close();
  return players.map((p) => ({ params: { id: String(p.id) } }));
};

// The first 10 competitions are rendered into the page itself.
export const GET: APIRoute = ({ params }) => {
  const db = new KickerEloDatabase('./db-tfvb.sqlite');
  const history = buildPlayerHistory(db, Number(params.id), 10);
  db.close();
  return new Response(JSON.stringify(history), { headers: { 'Content-Type': 'application/json' } });
};
