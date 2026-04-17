export class EloRating {
  private m_rating: number;

  constructor(initialRating: number = 1000.0) {
    this.m_rating = initialRating;
  }

  abs(): number {
    return this.m_rating;
  }

  adjust(k: number, result: number, opponentRating: EloRating): void {
    const pa = this.eloProb(this.m_rating, opponentRating.m_rating);
    this.m_rating += k * (result - pa);
  }

  adjustDouble(k: number, partnerRating: EloRating, result: number, o1Rating: EloRating, o2Rating: EloRating): void {
    const r1 = 0.5 * (this.m_rating + partnerRating.m_rating);
    const r2 = 0.5 * (o1Rating.m_rating + o2Rating.m_rating);
    const pa = this.eloProb(r1, r2);
    this.m_rating += k * (result - pa);
  }

  private eloProb(r1: number, r2: number): number {
    return 1.0 / (1.0 + Math.pow(10, (r2 - r1) / 400));
  }
}

export interface PlayerElo {
  id: number;
  rating: EloRating;
}

export interface PlayerVsPlayerStats {
  singleWins: number;
  singleDraws: number;
  singleLosses: number;
  doubleWins: number;
  doubleDraws: number;
  doubleLosses: number;
  partnerWins: number;
  partnerDraws: number;
  partnerLosses: number;
  singleDiff: number;
  doubleDiff: number;
  combinedDiff: number;
  partnerCombinedDiff: number;
  partnerDoubleDiff: number;
}

export interface RatingDomain {
  pmIds: number[];
  ratings: number[];
  changes: number[];
}

export function addToRatingDomain(domain: RatingDomain, pmId: number, rating: number, change: number): void {
  domain.pmIds.push(pmId);
  domain.ratings.push(rating);
  domain.changes.push(change);
}

