import type { APIRoute } from 'astro';
import { openReadonly, ranking } from '../../database/api';

export const GET: APIRoute = () => {
  const db = openReadonly();
  const body = { generatedAt: new Date().toISOString(), players: ranking(db) };
  db.close();
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
};
