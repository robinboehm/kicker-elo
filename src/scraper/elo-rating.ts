/**
 * ELO rating, bit-compatible with the original C++ implementation
 * (legacy/scraper/rating.cpp).
 *
 * The C++ code stores ratings as 32-bit `float` and does every arithmetic
 * step in single precision (except `qPow`, which works on doubles). To get
 * the very same numbers we round to float32 (`Math.fround`) after every step
 * exactly where C++ would.
 */

export const f32 = Math.fround;

export const INITIAL_RATING = 1000;

/** C++: `1.0f / (1.0f + qPow(10, (r2 - r1) / 400))`, returned as float */
export function eloProb(r1: number, r2: number): number {
  const exponent = f32(f32(r2 - r1) / 400);
  return f32(1 / (1 + Math.pow(10, exponent)));
}

/** Single match: new rating for a player with rating `own` against `opponent`. */
export function adjustSingle(own: number, k: number, result: number, opponent: number): number {
  const pa = eloProb(own, opponent);
  return f32(own + f32(k * f32(result - pa)));
}

/** Double match: team strength is the mean of both partners. */
export function adjustDouble(
  own: number,
  k: number,
  partner: number,
  result: number,
  opponent1: number,
  opponent2: number
): number {
  const r1 = f32(0.5 * f32(own + partner));
  const r2 = f32(0.5 * f32(opponent1 + opponent2));
  const pa = eloProb(r1, r2);
  return f32(own + f32(k * f32(result - pa)));
}

/** Qt5 `qRound(float)` */
export function qRound(d: number): number {
  if (d >= 0) return Math.trunc(f32(d + 0.5));
  const t = Math.trunc(d - 1);
  return Math.trunc(f32(f32(d - t) + 0.5)) + t;
}

/** C++ `(qint16) floatValue` — truncation towards zero */
export function truncInt16(d: number): number {
  return Math.trunc(d);
}

export interface EloMatch {
  id: number;
  type: number; // 1 = single, 2 = double
  score1: number;
  score2: number;
  p1: number;
  p2: number;
  p11: number;
  p22: number;
  isTournament: boolean;
  competitionName: string;
}

export interface KFactors {
  kLeague: number;
  kTournament: number;
}

/**
 * Score from the perspective of team 2 (C++ convention):
 * 0 = team 1 won, 1 = team 2 won, 0.5 = draw.
 */
export function matchResult(score1: number, score2: number): number {
  return score1 > score2 ? 0 : score1 < score2 ? 1 : 0.5;
}

/**
 * k-factor for one match. 1-set league games (a score of 5 or more means
 * the game was played to goals, not sets) and mini-challenger tournaments
 * count half.
 */
export function kFactor(match: Pick<EloMatch, 'score1' | 'score2' | 'isTournament' | 'competitionName'>, k: KFactors): number {
  const isMini = match.isTournament && match.competitionName.includes('Mini');
  const isSingleSet = Math.max(match.score1, match.score2) >= 5;
  const factor = isMini || isSingleSet ? 0.5 : 1.0;
  return f32(factor * (match.isTournament ? k.kTournament : k.kLeague));
}
