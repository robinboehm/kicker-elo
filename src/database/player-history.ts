import type { KickerEloDatabase } from './sqlite';

/**
 * Compact match history of one player, served as /players/<id>/history.json
 * and loaded on demand by the player page.
 *
 * groups: [competition, isoDate, totalChange, matches][]
 * match:  [type, ownScore, oppScore, partnerId, opponentIds, ratingBefore, change, unrated, opponentRatingsBefore]
 * names:  playerId -> display name; negative ids = players without tfvb.de profile (no link)
 * unrated: 1 = game with a player without profile, shown but not counted for ELO (then no ratings), else 0
 * opponentRatingsBefore: combined ELO of each opponent before the game, same order as opponentIds
 */
export interface PlayerHistory {
  names: Record<number, string>;
  groups: [string, string, number, ([number, number, number, number | null, number[], number | null, number | null, 0, (number | null)[]] | [number, number, number, number | null, number[], null, null, 1])[]][];
}

export function buildPlayerHistory(db: KickerEloDatabase, playerId: number, offset = 0): PlayerHistory {
  const elo = new Map<number, { combined_rating: number; combined_change: number }>();
  for (const e of db.getPlayerEloHistory(playerId)) elo.set(e.played_match_id, e);

  const names: Record<number, string> = {};
  const unknown = new Map<string, number>();
  const name = (id: number | null, first?: string, last?: string) => {
    const full = `${first ?? ''} ${last ?? ''}`.trim();
    if (id === 0) {
      // player without profile: pseudo id per name, rendered without link
      let pseudo = unknown.get(full);
      if (pseudo === undefined) unknown.set(full, (pseudo = -(unknown.size + 1)));
      names[pseudo] = full;
      return pseudo;
    }
    if (id != null && !(id in names)) names[id] = full;
    return id;
  };

  const groups: PlayerHistory['groups'] = [];
  const games = db.getPlayerMatchesGrouped(playerId);
  for (const t of db.getPlayerTournaments(playerId, offset, 99999)) {
    const matches: PlayerHistory['groups'][number][3] = [];
    let total = 0;
    for (const m of games.get(t.competition_id) ?? []) {
      const team1 = m.p1 === playerId || m.p11 === playerId;
      const p1 = name(m.p1, m.p1_firstName, m.p1_lastName);
      const p2 = name(m.p2, m.p2_firstName, m.p2_lastName);
      const p11 = m.type === 1 ? null : name(m.p11, m.p11_firstName, m.p11_lastName);
      const p22 = m.type === 1 ? null : name(m.p22, m.p22_firstName, m.p22_lastName);
      let partner: number | null = null;
      let opponents: number[];
      let opponentElos: (number | null)[];
      const r = (v: number | null | undefined) => (v == null ? null : Math.round(v));
      if (m.type === 1) {
        opponents = [team1 ? p2! : p1!];
        opponentElos = [r(team1 ? m.p2_elo : m.p1_elo)];
      } else if (team1) {
        partner = m.p1 === playerId ? p11 : p1;
        opponents = [p2!, p22!];
        opponentElos = [r(m.p2_elo), r(m.p22_elo)];
      } else {
        partner = m.p2 === playerId ? p22 : p2;
        opponents = [p1!, p11!];
        opponentElos = [r(m.p1_elo), r(m.p11_elo)];
      }
      if (m.unrated) {
        matches.push([m.type, team1 ? m.score1 : m.score2, team1 ? m.score2 : m.score1, partner, opponents, null, null, 1]);
        continue;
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
        0,
        opponentElos,
      ]);
    }
    const date = `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
    groups.push([t.competition_name ?? `Competition ${t.competition_id}`, date, total, matches]);
  }
  return { names, groups };
}
