export interface Player {
  id: number;
  firstName: string;
  lastName: string;
}

export interface Competition {
  id: number;
  tfvbId: number;
  type: CompetitionType;
  name: string | null;
  year: number | null;
  month: number | null;
  day: number | null;
  unixTimestamp: number | null;
}

export interface Match {
  id: number;
  competition_id: number;
  position: number | null;
  type: MatchType;
  score1: number;
  score2: number;
  p1: number;
  p2: number;
  p11: number;
  p22: number;
}

export interface PlayedMatch {
  id: number;
  player_id: number;
  match_id: number;
}

export interface EloRating {
  player_id: number;
  single: number;
  double: number;
  combined: number;
}

export interface EloHistory {
  played_match_id: number;
  rating: number;
  change: number;
}

export interface PlayerVsPlayerStats {
  player_id: number;
  other_id: number;
  single_wins: number;
  single_draws: number;
  single_losses: number;
  double_wins: number;
  double_draws: number;
  double_losses: number;
  partner_wins: number;
  partner_draws: number;
  partner_losses: number;
  combined_delta: number;
  double_delta: number;
  single_delta: number;
  partner_combined_delta: number;
  partner_double_delta: number;
}

export enum CompetitionType {
  Invalid = 0,
  League = 1,
  Cup = 2,
  Tournament = 3
}

export enum MatchType {
  Invalid = 0,
  Single = 1,
  Double = 2
}

// Frontend-spezifische Typen für die Anzeige
export interface PlayerWithRating extends Player {
  rating: EloRating;
  rank: number;
  matchCount: number;
  winRate: number;
  matchesLast12Months: number;
}

export interface MatchWithPlayers extends Match {
  players: {
    team1: Player[];
    team2: Player[];
  };
  competition: Competition;
  result: 'win' | 'loss' | 'draw';
}

export interface RankingEntry {
  player: Player;
  rating: number;
  single: number;
  double: number;
  combined: number;
  rank: number;
  matchCount: number;
  winCount: number;
  lossCount: number;
  drawCount: number;
  winRate: number;
  matchesLast12Months: number;
  /** Unix time of the last rated game */
  lastPlayed?: number;
}
