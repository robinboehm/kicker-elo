import type { APIRoute, GetStaticPaths } from 'astro';
import { otherRegions, regionById } from '../../../../regions';
import { historyResponse, playerIds } from '../../../../views/history-json';

export const getStaticPaths: GetStaticPaths = () =>
  otherRegions().flatMap((region) => playerIds(region).map((id) => ({ params: { region: region.id, id: String(id) } })));
export const GET: APIRoute = ({ params }) => historyResponse(regionById(params.region!)!, Number(params.id));
