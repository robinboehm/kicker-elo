import type { KickerEloDatabase } from './sqlite';

/**
 * Compact match history of one player, served as /players/<id>/history.json
 * and loaded on demand by the player page.
 *
 * groups: [competition, isoDate, totalChange, matches][]
 * match:  [type, ownScore, oppScore, partnerId, opponentIds, ratingBefore, change]
 * names:  playerId -> display name
 */
export interface PlayerHistory {
  names: Record<number, string>;
  groups: [string, string, number, [number, number, number, number | null, number[], number | null, number | null][]][];
}

export function buildPlayerHistory(db: KickerEloDatabase, playerId: number, offset = 0): PlayerHistory {
  const elo = new Map<number, { combined_rating: number; combined_change: number }>();
  for (const e of db.getPlayerEloHistory(playerId)) elo.set(e.played_match_id, e);

  const names: Record<number, string> = {};
  const name = (id: number | null, first?: string, last?: string) => {
    if (id != null && !(id in names)) names[id] = `${first ?? ''} ${last ?? ''}`.trim();
    return id;
  };

  const groups: PlayerHistory['groups'] = [];
  for (const t of db.getPlayerTournaments(playerId, offset, 99999)) {
    const matches: PlayerHistory['groups'][number][3] = [];
    let total = 0;
    for (const m of db.getPlayerMatchesByTournament(playerId, t.competition_id)) {
      const team1 = m.p1 === playerId || m.p11 === playerId;
      name(m.p1, m.p1_firstName, m.p1_lastName);
      name(m.p2, m.p2_firstName, m.p2_lastName);
      name(m.p11, m.p11_firstName, m.p11_lastName);
      name(m.p22, m.p22_firstName, m.p22_lastName);
      let partner: number | null = null;
      let opponents: number[];
      if (m.type === 1) {
        opponents = [team1 ? m.p2 : m.p1];
      } else if (team1) {
        partner = m.p1 === playerId ? m.p11 : m.p1;
        opponents = [m.p2, m.p22];
      } else {
        partner = m.p2 === playerId ? m.p22 : m.p2;
        opponents = [m.p1, m.p11];
      }
      const e = elo.get(m.played_match_id);
      total += e?.combined_change ?? 0;
      matches.push([
        m.type,
        team1 ? m.score1 : m.score2,
        team1 ? m.score2 : m.score1,
        partner,
        opponents,
        e ? Math.round(e.combined_rating) : null,
        e ? Math.round(e.combined_change) : null,
      ]);
    }
    const date = `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
    groups.push([t.competition_name ?? `Competition ${t.competition_id}`, date, total, matches]);
  }
  return { names, groups };
}
