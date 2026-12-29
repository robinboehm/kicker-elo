import type { APIRoute, GetStaticPaths } from 'astro';
import { BERLIN } from '../../../regions';
import { historyResponse, playerIds } from '../../../views/history-json';

export const getStaticPaths: GetStaticPaths = () => playerIds(BERLIN).map((id) => ({ params: { id: String(id) } }));
export const GET: APIRoute = ({ params }) => historyResponse(BERLIN, Number(params.id));
