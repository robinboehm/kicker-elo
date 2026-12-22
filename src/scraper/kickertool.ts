/**
 * Draws from Kickertool (live.kickertool3.de, API api.tournament.io).
 *
 * tfvb.de lists tournament games only as "winner / loser", so a draw shows up
 * there as a win for one team. The Kickertool result pages of the Berlin
 * locations have the real result. We read the finished tournaments, match
 * their games to the stored tfvb.de games (date ±1 day and the names of both
 * teams) and mark the matched draws. Names from Kickertool are only used for
 * matching and are never stored.
 */

export const KICKERTOOL_API = 'https://api.tournament.io/v1/table_soccer/result';

export interface KtTournamentRef {
  id: string;
  name: string;
  updatedAt: string;
  state: string;
}

export interface KtGame {
  /** Sorted normalized names of each team */
  teams: [string[], string[]];
  draw: boolean;
}

export interface KtTournament {
  id: string;
  name: string;
  /** yyyymmdd in Berlin time */
  dayKey: number;
  /** Played games in playing order */
  games: KtGame[];
}

/** Lower case letters only, without accents: "Eßer, Milan" and "Milan Esser" stay different, "Jörg" = "Jorg". */
export function normName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-zß]/g, '');
}

/** Tournament list of a result page (e.g. "tfvb", "tantekaethe"). */
export function parseResultPage(json: any): KtTournamentRef[] {
  return (json?.tournaments ?? []).map((t: any) => ({
    id: String(t._id),
    name: String(t.name ?? ''),
    updatedAt: String(t.updatedAt ?? ''),
    state: String(t.state ?? ''),
  }));
}

const berlinDay = (iso: string): number => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(iso));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return get('year') * 10000 + get('month') * 100 + get('day');
};

/** The played games of a tournament export, or null if it has no start date. */
export function parseTournament(json: any): KtTournament | null {
  const t = json?.tournaments?.[0];
  const played = (json?.matches ?? []).filter((m: any) => m.state === 'played' && m.entries?.length === 2);
  const start = played.map((m: any) => m.startTime).filter(Boolean).sort()[0] ?? t?.startTime;
  if (!t || !start) return null;

  const entries = new Map<string, any>((json.entries ?? []).map((e: any) => [e._id, e]));
  const playerName = (id: string) => {
    const e = entries.get(id);
    if (!e) return '';
    return normName(e.firstName != null || e.lastName != null ? `${e.firstName ?? ''}${e.lastName ?? ''}` : e.name ?? '');
  };
  const team = (id: string): string[] => {
    const e = entries.get(id);
    const ids: string[] = e?.type === 'team' ? e.players ?? [] : [id];
    return ids.map(playerName).sort();
  };
  const stageOrder = new Map<string, number>((json.stages ?? []).map((s: any) => [s._id, s.order ?? 0]));
  const sortKey = (m: any) =>
    [m.startTime ?? '', String(stageOrder.get(m.stageId) ?? 0).padStart(4, '0'),
     String(m.roundOrder ?? 0).padStart(4, '0'), String(m.order ?? 0).padStart(4, '0')].join('|');
  played.sort((a: any, b: any) => (sortKey(a) < sortKey(b) ? -1 : sortKey(a) > sortKey(b) ? 1 : 0));

  return {
    id: String(t._id),
    name: String(t.name ?? ''),
    dayKey: berlinDay(start),
    games: played.map((m: any) => ({ teams: [team(m.entries[0]), team(m.entries[1])], draw: !!m.draw })),
  };
}

/** A stored tfvb.de tournament game with the normalized names of its players. */
export interface StoredGame {
  matchId: number;
  competitionId: number;
  dayKey: number;
  position: number;
  /** Sorted normalized names per team */
  teams: [string[], string[]];
}

const teamKey = (teams: [string[], string[]]) => {
  const a = teams[0].join('+');
  const b = teams[1].join('+');
  return a < b ? `${a}|${b}` : `${b}|${a}`;
};

const dayNumber = (dayKey: number) =>
  Date.UTC(Math.floor(dayKey / 10000), (Math.floor(dayKey / 100) % 100) - 1, dayKey % 100) / 86400_000;

/**
 * Pairs the games of a Kickertool tournament with stored games: same team
 * names, stored within one day of the tournament. A pairing that occurs more
 * than once (rematch) is matched in playing order; the closer date wins.
 * Returns the matched stored game for each Kickertool game (or null).
 */
export function matchGames(t: KtTournament, stored: StoredGame[]): (StoredGame | null)[] {
  const byKey = new Map<string, StoredGame[]>();
  const day = dayNumber(t.dayKey);
  for (const g of stored) {
    if (Math.abs(dayNumber(g.dayKey) - day) > 1) continue;
    if (g.teams.some((tm) => tm.some((n) => !n))) continue;
    const k = teamKey(g.teams);
    let list = byKey.get(k);
    if (!list) byKey.set(k, (list = []));
    list.push(g);
  }
  for (const list of byKey.values()) {
    list.sort((a, b) =>
      Math.abs(dayNumber(a.dayKey) - day) - Math.abs(dayNumber(b.dayKey) - day) ||
      a.competitionId - b.competitionId || a.position - b.position);
  }
  return t.games.map((g) => {
    if (g.teams.some((tm) => tm.length === 0 || tm.some((n) => !n))) return null;
    return byKey.get(teamKey(g.teams))?.shift() ?? null;
  });
}
