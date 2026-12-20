/**
 * Full ELO recomputation, a faithful port of `Database::recompute()` from
 * legacy/scraper/database.cpp. Pure function: matches in, tables out.
 *
 * Important details that the C++ version relies on and that must not change,
 * otherwise the numbers drift away from the original site:
 *  - Matches are processed ordered by competition *date* (day only, no time
 *    of day), then competition id, then position inside the competition.
 *  - All four (or two) players of a match are rated against partner/opponent
 *    ratings from *before* the match (snapshot), never against already-updated
 *    values. Only the player's own rating is read live (C++ quirk that matters
 *    when the source data lists the same player twice in one match).
 *  - Arithmetic is done in float32 (see elo-rating.ts).
 *  - Values written to the database are rounded with qRound, PvP deltas are
 *    truncated like a C++ (qint16) cast.
 */
import {
  INITIAL_RATING,
  adjustDouble,
  adjustSingle,
  f32,
  kFactor,
  matchResult,
  qRound,
  truncInt16,
  type EloMatch,
  type KFactors
} from './elo-rating.js';

export interface SortableMatch extends EloMatch {
  competitionId: number;
  position: number;
  /** yyyymmdd of the competition */
  dateKey: number;
}

export interface RatingRow {
  playedMatchId: number;
  rating: number;
  change: number;
}

export interface PvpRow {
  playerId: number;
  otherId: number;
  singleWins: number;
  singleDraws: number;
  singleLosses: number;
  doubleWins: number;
  doubleDraws: number;
  doubleLosses: number;
  partnerWins: number;
  partnerDraws: number;
  partnerLosses: number;
  combinedDelta: number;
  doubleDelta: number;
  singleDelta: number;
  partnerCombinedDelta: number;
  partnerDoubleDelta: number;
}

export interface RecomputeResult {
  playedMatches: { id: number; playerId: number; matchId: number }[];
  eloSeparate: RatingRow[];
  eloCombined: RatingRow[];
  current: { playerId: number; single: number; double: number; combined: number }[];
  pvp: PvpRow[];
}

/** Same ordering as the std::sort comparator in the C++ code. */
export function compareMatches(a: SortableMatch, b: SortableMatch): number {
  if (a.competitionId === b.competitionId) return a.position - b.position || a.id - b.id;
  if (a.dateKey !== b.dateKey) return a.dateKey - b.dateKey;
  return a.competitionId - b.competitionId;
}

class Stats {
  wins = 0;
  draws = 0;
  losses = 0;
  checkin(result: number) {
    if (result === 1) this.wins++;
    else if (result === 0.5) this.draws++;
    else this.losses++;
  }
}

class PlayerVsPlayer {
  single = new Stats();
  double = new Stats();
  partner = new Stats();
  singleDiff = 0;
  doubleDiff = 0;
  combinedDiff = 0;
  partnerCombinedDiff = 0;
  partnerDoubleDiff = 0;
}

export function recomputeElo(matches: SortableMatch[], playerIds: number[], k: KFactors): RecomputeResult {
  const sorted = [...matches].sort(compareMatches);

  const playedMatches: RecomputeResult['playedMatches'] = [];
  const addPlayedMatch = (playerId: number, matchId: number) => {
    const id = playedMatches.length + 1;
    playedMatches.push({ id, playerId, matchId });
    return id;
  };

  const single = new Map<number, number>();
  const double = new Map<number, number>();
  const combined = new Map<number, number>();
  const get = (map: Map<number, number>, id: number) => map.get(id) ?? INITIAL_RATING;

  const eloSeparate: RatingRow[] = [];
  const eloCombined: RatingRow[] = [];
  const pvpMap = new Map<number, Map<number, PlayerVsPlayer>>();
  const pvp = (a: number, b: number) => {
    let inner = pvpMap.get(a);
    if (!inner) pvpMap.set(a, (inner = new Map()));
    let entry = inner.get(b);
    if (!entry) inner.set(b, (entry = new PlayerVsPlayer()));
    return entry;
  };

  const record = (domain: RatingRow[], pmid: number, oldRating: number, newRating: number) => {
    const delta = f32(newRating - oldRating);
    domain.push({ playedMatchId: pmid, rating: qRound(oldRating), change: qRound(delta) });
    return delta;
  };

  for (const match of sorted) {
    const result = matchResult(match.score1, match.score2);
    const kk = kFactor(match, k);

    if (match.type === 1) {
      const pm1 = addPlayedMatch(match.p1, match.id);
      const pm2 = addPlayedMatch(match.p2, match.id);

      for (const separate of [true, false]) {
        const table = separate ? single : combined;
        const domain = separate ? eloSeparate : eloCombined;
        // snapshot before the match
        const r1 = get(table, match.p1);
        const r2 = get(table, match.p2);
        const rate = (pid: number, pmid: number, res: number, otherId: number, other: number) => {
          // C++ reads the player's *own* rating live from the hash (matters when a
          // player appears twice in one match), everybody else from the snapshot.
          const own = get(table, pid);
          const updated = adjustSingle(own, kk, res, other);
          table.set(pid, updated);
          const delta = record(domain, pmid, own, updated);
          const s = pvp(pid, otherId);
          if (separate) {
            s.singleDiff = f32(s.singleDiff + delta);
            s.single.checkin(res);
          } else {
            s.combinedDiff = f32(s.combinedDiff + delta);
          }
        };
        rate(match.p1, pm1, 1 - result, match.p2, r2);
        rate(match.p2, pm2, result, match.p1, r1);
      }
    } else if (match.type === 2) {
      const pm1 = addPlayedMatch(match.p1, match.id);
      const pm11 = addPlayedMatch(match.p11, match.id);
      const pm2 = addPlayedMatch(match.p2, match.id);
      const pm22 = addPlayedMatch(match.p22, match.id);

      for (const separate of [true, false]) {
        const table = separate ? double : combined;
        const domain = separate ? eloSeparate : eloCombined;
        const r1 = get(table, match.p1);
        const r11 = get(table, match.p11);
        const r2 = get(table, match.p2);
        const r22 = get(table, match.p22);
        const rate = (
          pid: number, pmid: number, res: number,
          partnerId: number, partner: number,
          o1Id: number, o1: number, o2Id: number, o2: number
        ) => {
          const own = get(table, pid); // live, see single-match comment
          const updated = adjustDouble(own, kk, partner, res, o1, o2);
          table.set(pid, updated);
          const delta = record(domain, pmid, own, updated);
          const sp = pvp(pid, partnerId);
          const s1 = pvp(pid, o1Id);
          const s2 = pvp(pid, o2Id);
          if (separate) {
            sp.partnerDoubleDiff = f32(sp.partnerDoubleDiff + delta);
            s1.doubleDiff = f32(s1.doubleDiff + delta);
            s2.doubleDiff = f32(s2.doubleDiff + delta);
            sp.partner.checkin(res);
            s1.double.checkin(res);
            s2.double.checkin(res);
          } else {
            sp.partnerCombinedDiff = f32(sp.partnerCombinedDiff + delta);
            s1.combinedDiff = f32(s1.combinedDiff + delta);
            s2.combinedDiff = f32(s2.combinedDiff + delta);
          }
        };
        rate(match.p1, pm1, 1 - result, match.p11, r11, match.p2, r2, match.p22, r22);
        rate(match.p11, pm11, 1 - result, match.p1, r1, match.p2, r2, match.p22, r22);
        rate(match.p2, pm2, result, match.p22, r22, match.p1, r1, match.p11, r11);
        rate(match.p22, pm22, result, match.p2, r2, match.p1, r1, match.p11, r11);
      }
    }
  }

  const current = playerIds.map(playerId => ({
    playerId,
    single: qRound(get(single, playerId)),
    double: qRound(get(double, playerId)),
    combined: qRound(get(combined, playerId))
  }));

  const pvpRows: PvpRow[] = [];
  for (const [playerId, inner] of pvpMap) {
    for (const [otherId, s] of inner) {
      pvpRows.push({
        playerId,
        otherId,
        singleWins: s.single.wins,
        singleDraws: s.single.draws,
        singleLosses: s.single.losses,
        doubleWins: s.double.wins,
        doubleDraws: s.double.draws,
        doubleLosses: s.double.losses,
        partnerWins: s.partner.wins,
        partnerDraws: s.partner.draws,
        partnerLosses: s.partner.losses,
        combinedDelta: truncInt16(s.combinedDiff),
        doubleDelta: truncInt16(s.doubleDiff),
        singleDelta: truncInt16(s.singleDiff),
        partnerCombinedDelta: truncInt16(s.partnerCombinedDiff),
        partnerDoubleDelta: truncInt16(s.partnerDoubleDiff)
      });
    }
  }

  return { playedMatches, eloSeparate, eloCombined, current, pvp: pvpRows };
}
