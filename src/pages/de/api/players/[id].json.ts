import type { APIRoute, GetStaticPaths } from 'astro';
import { openReadonly, playerApi, playerIds, ranking } from '../../../../database/api';
import { MAIN_REGION } from '../../../../regions';

// Bot data of the one rating (like /api/players/<id>.json for Berlin)
export const getStaticPaths: GetStaticPaths = () => {
  const db = openReadonly(MAIN_REGION.db);
  const ids = playerIds(db);
  db.close();
  return ids.map((id) => ({ params: { id: String(id) } }));
};

let rankCache: Map<number, number> | undefined;
export const GET: APIRoute = ({ params }) => {
  const db = openReadonly(MAIN_REGION.db);
  rankCache ??= new Map(ranking(db).map((r) => [r.id, r.rank]));
  const body = playerApi(db, Number(params.id), rankCache);
  db.close();
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
};
