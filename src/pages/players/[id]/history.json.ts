import type { APIRoute, GetStaticPaths } from 'astro';
import { DEFAULT_REGION } from '../../../regions';
import { historyResponse, playerIds } from '../../../views/history-json';

export const getStaticPaths: GetStaticPaths = () => playerIds(DEFAULT_REGION).map((id) => ({ params: { id: String(id) } }));
export const GET: APIRoute = ({ params }) => historyResponse(DEFAULT_REGION, Number(params.id));
