import Database from 'better-sqlite3';

/**
 * Static JSON API (built with the site, no server):
 *   /de/api/ranking.json        all active players, ranked by combined ELO
 *   /de/api/players/<id>.json   ratings, stats, last competitions, head-to-head
 *   /de/players/<id>/history.json  full match history (see player-history.ts)
 * The same without /de: Berlin only (db-tfvb.sqlite), the bot's data until 12/2026.
 * Meant for bots/agents, e.g. the Telegram bot in n8n.
 */
import { MAIN_REGION } from '../regions';

/** links in the bot data: the one rating, or Berlin (its old pages forward) */
const siteOf = (db: Database.Database) => `https://elo.tfcb.de${db.name.endsWith(MAIN_REGION.db.replace(/^\.\//, '')) ? MAIN_REGION.base : '/berlin'}`;

/** Berlin (the old /api/…), or the database given */
export function openReadonly(path = './db-tfvb.sqlite') {
  return new Database(path, { readonly: true, fileMustExist: true });
}

export function ranking(db: Database.Database) {
  const cutoff = Math.floor(Date.now() / 1000) - 365 * 24 * 3600;
  const rows = db.prepare(`
    SELECT p.id, trim(p.firstName || ' ' || p.lastName) AS name,
           e.combined, e.single, e.double,
           (SELECT count(*) FROM played_matches pm WHERE pm.player_id = p.id) AS matches,
           (SELECT count(*) FROM played_matches pm JOIN matches m ON m.id = pm.match_id
              JOIN competitions c ON c.id = m.competition_id
             WHERE pm.player_id = p.id AND c.unixTimestamp >= ?) AS matches12m
    FROM players p JOIN elo_current e ON e.player_id = p.id
    ORDER BY e.combined DESC, p.id`).all(cutoff) as any[];
  return rows
    .filter(r => r.matches > 0)
    .map((r, i) => ({
      rank: i + 1, id: r.id, name: r.name,
      combined: Math.round(r.combined), single: Math.round(r.single), double: Math.round(r.double),
      matches: r.matches, matchesLast12Months: r.matches12m, url: `${siteOf(db)}/players/${r.id}/`,
    }));
}

export function playerIds(db: Database.Database): number[] {
  return (db.prepare('SELECT DISTINCT player_id AS id FROM played_matches').all() as any[]).map(r => r.id);
}

export function playerApi(db: Database.Database, id: number, rank: Map<number, number>) {
  const p = db.prepare(`SELECT p.id, trim(p.firstName || ' ' || p.lastName) AS name, e.combined, e.single, e.double
                        FROM players p JOIN elo_current e ON e.player_id = p.id WHERE p.id = ?`).get(id) as any;

  // wins/losses from the player's perspective
  const res = db.prepare(`
    SELECT sum(CASE WHEN (m.p1 = @id OR m.p11 = @id) THEN m.score1 > m.score2 ELSE m.score2 > m.score1 END) AS wins,
           sum(CASE WHEN (m.p1 = @id OR m.p11 = @id) THEN m.score1 < m.score2 ELSE m.score2 < m.score1 END) AS losses,
           count(*) AS matches,
           sum(m.type = 1) AS singles, sum(m.type = 2) AS doubles
    FROM played_matches pm JOIN matches m ON m.id = pm.match_id WHERE pm.player_id = @id`).get({ id }) as any;

  const recent = db.prepare(`
    SELECT c.name, c.year, c.month, c.day, count(*) AS matches, sum(ec.change) AS change, min(pm.id) AS first
    FROM played_matches pm JOIN matches m ON m.id = pm.match_id
    JOIN competitions c ON c.id = m.competition_id JOIN elo_combined ec ON ec.played_match_id = pm.id
    WHERE pm.player_id = ? GROUP BY c.id ORDER BY first DESC LIMIT 10`).all(id) as any[];

  const pvp = db.prepare(`
    SELECT v.*, trim(o.firstName || ' ' || o.lastName) AS name FROM player_vs_player_stats v
    JOIN players o ON o.id = v.other_id WHERE v.player_id = ?`).all(id) as any[];
  const opponents = pvp
    .filter(v => v.single_wins + v.single_draws + v.single_losses + v.double_wins + v.double_draws + v.double_losses > 0)
    .map(v => ({
      id: v.other_id, name: v.name,
      games: v.single_wins + v.single_draws + v.single_losses + v.double_wins + v.double_draws + v.double_losses,
      wins: v.single_wins + v.double_wins, draws: v.single_draws + v.double_draws, losses: v.single_losses + v.double_losses,
      eloDelta: v.combined_delta,
    }))
    .sort((a, b) => b.games - a.games);
  const partners = pvp
    .filter(v => v.partner_wins + v.partner_draws + v.partner_losses > 0)
    .map(v => ({
      id: v.other_id, name: v.name,
      games: v.partner_wins + v.partner_draws + v.partner_losses,
      wins: v.partner_wins, draws: v.partner_draws, losses: v.partner_losses,
      eloDelta: v.partner_combined_delta,
    }))
    .sort((a, b) => b.games - a.games);

  const date = (r: any) => `${r.year}-${String(r.month).padStart(2, '0')}-${String(r.day).padStart(2, '0')}`;
  return {
    id, name: p.name, url: `${siteOf(db)}/players/${id}/`, rank: rank.get(id) ?? null,
    elo: { combined: Math.round(p.combined), single: Math.round(p.single), double: Math.round(p.double) },
    stats: {
      matches: res.matches, singles: res.singles, doubles: res.doubles, wins: res.wins, losses: res.losses,
      draws: res.matches - res.wins - res.losses,
      winRate: res.matches ? Math.round((res.wins / res.matches) * 1000) / 10 : 0,
    },
    recentCompetitions: recent.map(r => ({ date: date(r), name: r.name, matches: r.matches, eloChange: r.change })),
    // eloDelta: ELO the player gained (+) or lost (-) in all matches against / together with that person
    opponents,
    partners,
    history: `${siteOf(db)}/players/${id}/history.json`,
  };
}
