import type { APIRoute, GetStaticPaths } from 'astro';
import { openReadonly, playerApi, playerIds, ranking } from '../../../database/api';

let rankCache: Map<number, number> | undefined;

export const getStaticPaths: GetStaticPaths = () => {
  const db = openReadonly();
  const ids = playerIds(db);
  db.close();
  return ids.map((id) => ({ params: { id: String(id) } }));
};

export const GET: APIRoute = ({ params }) => {
  const db = openReadonly();
  rankCache ??= new Map(ranking(db).map((r) => [r.id, r.rank]));
  const body = playerApi(db, Number(params.id), rankCache);
  db.close();
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
};
