import Database from 'better-sqlite3';

/**
 * "Kicker Wrapped": a personal review of one year per player.
 * See docs/superpowers/specs/2026-12-20-kicker-wrapped-design.md.
 *
 * Everything is computed from the same tables as the player page
 * (competitions, matches, played_matches, elo_combined, elo_current).
 * The order of matches is the order of the ELO computation (played_matches.id).
 */

/** Years with a wrapped page. The last one is the "current" year (/players/<id>/wrapped). */
export const WRAPPED_YEARS = [2026];
export const CURRENT_WRAPPED_YEAR = WRAPPED_YEARS[WRAPPED_YEARS.length - 1];
/** The time machine looks this many years back. */
export const TIME_MACHINE_YEARS = 10;
/**
 * "Most improved" (ELO gain of the year) only counts players with at least this
 * many rated games in the year and before it, so newcomers starting at 1500
 * do not dominate the list.
 */
export const MIN_IMPROVED_GAMES = 20;

export type Result = 'W' | 'L' | 'D';

export interface WrappedMatch {
  /** played_matches.id: same id = same game */
  id: number;
  /** ISO date of the competition, e.g. 2026-01-03 */
  date: string;
  competition: string;
  /** true for tournaments: the stored score is only 1:0 / 0:1, so no score is shown */
  tournament: boolean;
  double: boolean;
  /** Score from the player's point of view, null for tournaments */
  score: [number, number] | null;
  result: Result;
  partner: PersonRef | null;
  opponents: PersonRef[];
  /** false: a player without tfvb.de profile took part, so the game does not count for ELO */
  rated: boolean;
}

export interface PersonRef {
  /** negative: player without tfvb.de profile (no player page) */
  id: number;
  name: string;
}

export interface CountedPerson extends PersonRef {
  count: number;
  /** Games against this person (for partners: games together on either side) */
  games: number;
}

export interface Most {
  winsAgainst: CountedPerson | null;
  lossesAgainst: CountedPerson | null;
  partner: CountedPerson | null;
  opponent: CountedPerson | null;
}

export interface EloDay {
  date: string;
  /** Sum of the combined ELO changes of the day */
  change: number;
  competitions: string[];
  wins: number;
  losses: number;
  draws: number;
}

export interface Improved {
  /** Best ELO gains of the year in the rating */
  top: (PersonRef & { gain: number })[];
  /** The player's place among the qualified players, null if not qualified */
  rank: number | null;
  of: number;
  minGames: number;
}

export interface YearSummary {
  year: number;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  singles: number;
  doubles: number;
  /** Days with at least one game */
  days: number;
  competitions: number;
  first: { game: WrappedMatch | null; win: WrappedMatch | null; loss: WrappedMatch | null };
  most: Most;
  /** Combined ELO after the last game of the year (rounded) */
  eloEnd: number | null;
  /** Combined ELO before the first game of the year (rounded) */
  eloStart: number | null;
  /** Games that count for ELO (without games against players without profile) */
  ratedGames: number;
  bestDay: EloDay | null;
  worstDay: EloDay | null;
  /** Rank by eloEnd among everyone active in that year (1 = best) */
  rank: number | null;
  activePlayers: number;
}

export interface TopStat {
  value: number;
  rank: number;
  of: number;
  /** "Top X %", null if the player is in the lower half (then only the value is shown) */
  topPercent: number | null;
}

export interface BmDiscipline {
  /** e.g. "Herren Doppel" (competition name without the championship prefix) */
  name: string;
  date: string;
  /** Final place, null if the standings are not known */
  place: number | null;
  /** Number of places in the final standings */
  of: number | null;
  partner: PersonRef | null;
  games: number;
  wins: number;
  losses: number;
}

export interface BmBestWin {
  match: WrappedMatch;
  /** Average combined ELO of the opponents before the game (rounded) */
  opponentElo: number;
}

/** The championship of the rating in the wrapped year ("Berliner Meisterschaften <year>"). */
export interface BmSummary {
  title: string;
  /** ISO dates with games */
  days: string[];
  disciplines: BmDiscipline[];
  games: number;
  wins: number;
  losses: number;
  /** Combined ELO before the first and after the last rated game (rounded) */
  eloBefore: number | null;
  eloAfter: number | null;
  bestWin: BmBestWin | null;
}

/**
 * Competition names of the championship of a rating: group 1 is the event
 * ("Berliner Meisterschaften 2026"), group 2 the discipline ("Herren Doppel").
 * Berlin: "Berliner Meisterschaften 2026: Herren Doppel".
 */
export const BM_NAME = /^(Berliner Meisterschaft(?:en)?\s+\d{4})\s*:\s*(.+)$/;

/** What a championship pattern must do: a RegExp, or several (see championshipOf) */
export interface ChampionshipMatcher {
  test(name: string): boolean;
  /** [whole, event, discipline] or null */
  exec(name: string): readonly string[] | null;
}

/**
 * The championships of several Landesverbände in the one rating: competitions are stored as
 * "<Landesverband>: <name>" ("Berlin: Berliner Meisterschaften 2026: Herren Doppel"), those
 * from Kickertool without the prefix ("Bayerische Meisterschaft 2026 (BTFV e.V.): Dameneinzel").
 */
export function championshipOf(patterns: { prefix: string; pattern: RegExp }[]): ChampionshipMatcher {
  const exec = (name: string): readonly string[] | null => {
    for (const { prefix, pattern } of patterns) {
      if (name.startsWith(`${prefix}: `)) return pattern.exec(name.slice(prefix.length + 2));
    }
    for (const { pattern } of patterns) {
      const m = pattern.exec(name);
      if (m) return m;
    }
    return null;
  };
  return { exec, test: (name) => exec(name) !== null };
}

export interface Wrapped {
  player: { id: number; firstName: string; lastName: string };
  year: number;
  summary: YearSummary;
  /** eloGain is null if the player does not qualify (MIN_IMPROVED_GAMES) */
  top: { eloGain: TopStat | null; games: TopStat; wins: TopStat };
  improved: Improved;
  /** The same year TIME_MACHINE_YEARS earlier, null if the player had no game then */
  timeMachine: YearSummary | null;
  /** Berlin championship of the year, null if the player did not play there */
  bm: BmSummary | null;
}

interface Row {
  /** played_matches.id; negative for games without rating */
  pmid: number;
  position: number;
  pid: number;
  mtype: number;
  score1: number;
  score2: number;
  p1: number;
  p2: number;
  p11: number;
  p22: number;
  ctype: number;
  name: string | null;
  cid: number;
  year: number;
  month: number;
  day: number;
  rating: number | null;
  change: number | null;
}

/** Sort key of the ELO computation: date, competition, position. */
const order = (a: Row, b: Row) =>
  a.year - b.year || a.month - b.month || a.day - b.day || a.cid - b.cid || a.position - b.position || a.pmid - b.pmid;

const TOURNAMENT = 3;

/** "Top X %": rank / count, rounded up to whole percent, at least 1 %; null when worse than 50 %. */
export function topPercent(rank: number, of: number): number | null {
  if (of <= 0) return null;
  const pct = Math.max(1, Math.ceil((rank / of) * 100 - 1e-9));
  return pct > 50 ? null : pct;
}

/** Rank = 1 + number of values strictly greater (ties share the best rank). */
export function rankOf(value: number, all: number[]): number {
  let better = 0;
  for (const v of all) if (v > value) better++;
  return better + 1;
}

function topStat(value: number, all: number[]): TopStat {
  const rank = rankOf(value, all);
  return { value, rank, of: all.length, topPercent: topPercent(rank, all.length) };
}

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

interface Counter {
  /** wins / losses / games against this person */
  wins: number;
  losses: number;
  games: number;
  /** games as partners */
  partner: number;
}

/**
 * Loads everything needed for the wrapped pages of the given years once
 * (plus the time machine years) and builds the pages from memory.
 */
export class WrappedData {
  private names = new Map<number, { firstName: string; lastName: string }>();
  /** Players without tfvb.de profile get negative pseudo ids per name */
  private unknownIds = new Map<string, number>();
  private currentElo = new Map<number, number>();
  /** year -> player -> rows (in ELO order) */
  private years = new Map<number, Map<number, Row[]>>();
  /** player -> year -> games, for the career count */
  private gamesPerYear = new Map<number, Map<number, number>>();
  /** player -> year -> rated games */
  private ratedPerYear = new Map<number, Map<number, number>>();
  private summaries = new Map<string, YearSummary>();
  private yearEnd = new Map<number, Map<number, number>>();
  /** Year of the newest competition: its year-end ELO is the current ELO (same as the ranking) */
  private latestYear = 0;
  /** competition id -> player id -> final place */
  private places = new Map<number, Map<number, number>>();
  /** "cid:position:player" -> combined ELO before the game, Berlin championship only (best win) */
  private ratingAt = new Map<string, number>();

  private championship: ChampionshipMatcher | null;

  /** championship: competition names of the championship (see BM_NAME), null if there is none */
  constructor(dbPath: string, wrappedYears: number[] = WRAPPED_YEARS, championship: ChampionshipMatcher | null = BM_NAME) {
    this.championship = championship;
    const db = new Database(dbPath, { readonly: true });
    try {
      for (const p of db.prepare('SELECT id, firstName, lastName FROM players').all() as any[]) {
        this.names.set(p.id, { firstName: p.firstName, lastName: p.lastName });
      }
      this.latestYear = (db.prepare('SELECT MAX(year) y FROM competitions').get() as any)?.y ?? 0;
      for (const e of db.prepare('SELECT player_id, combined FROM elo_current').all() as any[]) {
        this.currentElo.set(e.player_id, e.combined);
      }
      for (const g of db
        .prepare(
          `SELECT pm.player_id pid, c.year year, COUNT(*) n
           FROM played_matches pm
           JOIN matches m ON m.id = pm.match_id
           JOIN competitions c ON c.id = m.competition_id
           GROUP BY pm.player_id, c.year`
        )
        .all() as any[]) {
        let m = this.gamesPerYear.get(g.pid);
        if (!m) this.gamesPerYear.set(g.pid, (m = new Map()));
        m.set(g.year, g.n);
        let r = this.ratedPerYear.get(g.pid);
        if (!r) this.ratedPerYear.set(g.pid, (r = new Map()));
        r.set(g.year, g.n);
      }

      const hasUnrated = !!db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'unrated_matches'")
        .get();
      const unratedFor = (pids: number[]) => pids.filter((id) => id > 0);
      if (hasUnrated) {
        for (const u of db
          .prepare(
            `SELECT u.p1, u.p2, u.p11, u.p22, c.year FROM unrated_matches u JOIN competitions c ON c.id = u.competition_id`
          )
          .all() as any[]) {
          for (const pid of unratedFor([u.p1, u.p2, u.p11, u.p22])) {
            let m = this.gamesPerYear.get(pid);
            if (!m) this.gamesPerYear.set(pid, (m = new Map()));
            m.set(u.year, (m.get(u.year) ?? 0) + 1);
          }
        }
      }

      const hasPlacements = !!db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'placements'")
        .get();
      if (hasPlacements) {
        for (const p of db
          .prepare(
            `SELECT p.competition_id cid, p.place, p.player_id pid FROM placements p
             JOIN competitions c ON c.id = p.competition_id
             WHERE c.year IN (${wrappedYears.map(() => '?').join(',') || 'NULL'})`
          )
          .all(...wrappedYears) as any[]) {
          let m = this.places.get(p.cid);
          if (!m) this.places.set(p.cid, (m = new Map()));
          m.set(p.pid, p.place);
        }
      }

      const needed = new Set<number>();
      for (const y of wrappedYears) {
        needed.add(y);
        needed.add(y - TIME_MACHINE_YEARS);
      }
      const stmt = db.prepare(
        `SELECT pm.id pmid, pm.player_id pid, m.position,
                m.type mtype, m.score1, m.score2, m.p1, m.p2, m.p11, m.p22,
                c.type ctype, c.name, c.id cid, c.year, c.month, c.day,
                ec.rating, ec.change
         FROM played_matches pm
         JOIN matches m ON m.id = pm.match_id
         JOIN competitions c ON c.id = m.competition_id
         LEFT JOIN elo_combined ec ON ec.played_match_id = pm.id
         WHERE c.year = ?
         ORDER BY pm.id`
      );
      const unratedStmt = hasUnrated
        ? db.prepare(
            `SELECT u.rowid, u.position, u.type mtype, u.score1, u.score2, u.p1, u.p2, u.p11, u.p22,
                    u.n1, u.n2, u.n11, u.n22,
                    c.type ctype, c.name, c.id cid, c.year, c.month, c.day
             FROM unrated_matches u JOIN competitions c ON c.id = u.competition_id
             WHERE c.year = ?`
          )
        : null;
      for (const y of needed) {
        const byPlayer = new Map<number, Row[]>();
        const add = (r: Row) => {
          let list = byPlayer.get(r.pid);
          if (!list) byPlayer.set(r.pid, (list = []));
          list.push(r);
        };
        for (const r of stmt.all(y) as Row[]) {
          add(r);
          if (r.rating != null && r.name && this.championship?.test(r.name)) this.ratingAt.set(`${r.cid}:${r.position}:${r.pid}`, r.rating);
        }
        for (const u of (unratedStmt?.all(y) ?? []) as any[]) {
          // unknown players (id 0) get a pseudo id per name
          const id = (pid: number, name: string | null) => (pid > 0 ? pid : name ? this.unknown(name) : 0);
          const ids = { p1: id(u.p1, u.n1), p2: id(u.p2, u.n2), p11: id(u.p11, u.n11), p22: id(u.p22, u.n22) };
          for (const pid of unratedFor([u.p1, u.p2, u.p11, u.p22])) {
            add({ ...u, ...ids, pid, pmid: -u.rowid, rating: null, change: null });
          }
        }
        for (const list of byPlayer.values()) list.sort(order);
        this.years.set(y, byPlayer);
      }
    } finally {
      db.close();
    }
  }

  private unknown(name: string): number {
    let id = this.unknownIds.get(name);
    if (id === undefined) {
      id = -(this.unknownIds.size + 1);
      this.unknownIds.set(name, id);
      const i = name.lastIndexOf(' ');
      this.names.set(id, { firstName: i < 0 ? '' : name.slice(0, i), lastName: i < 0 ? name : name.slice(i + 1) });
    }
    return id;
  }

  /** Player ids with at least one game in the year, sorted by id. */
  activePlayers(year: number): number[] {
    return [...(this.years.get(year)?.keys() ?? [])].sort((a, b) => a - b);
  }

  isActive(playerId: number, year: number): boolean {
    return this.years.get(year)?.has(playerId) ?? false;
  }

  private name(id: number): string {
    const n = this.names.get(id);
    return n ? `${n.firstName} ${n.lastName}`.trim() : `#${id}`;
  }

  private ref(id: number): PersonRef {
    return { id, name: this.name(id) };
  }

  private match(r: Row): WrappedMatch {
    const team1 = r.p1 === r.pid || r.p11 === r.pid;
    const own = team1 ? r.score1 : r.score2;
    const opp = team1 ? r.score2 : r.score1;
    const double = r.mtype !== 1;
    let partner: number | null = null;
    let opponents: number[];
    if (!double) opponents = [team1 ? r.p2 : r.p1];
    else if (team1) {
      partner = r.p1 === r.pid ? r.p11 : r.p1;
      opponents = [r.p2, r.p22];
    } else {
      partner = r.p2 === r.pid ? r.p22 : r.p2;
      opponents = [r.p1, r.p11];
    }
    const tournament = r.ctype === TOURNAMENT;
    return {
      id: r.pmid,
      date: iso(r.year, r.month, r.day),
      competition: r.name ?? `Wettbewerb ${r.cid}`,
      tournament,
      double,
      score: tournament ? null : [own, opp],
      result: own > opp ? 'W' : own < opp ? 'L' : 'D',
      partner: partner != null && partner !== 0 ? this.ref(partner) : null,
      rated: r.pmid > 0,
      opponents: opponents.filter((id) => id !== 0).map((id) => this.ref(id)),
    };
  }

  /**
   * Combined ELO after the last rated game of the year for everyone active in it.
   * For the newest year this is the current ELO as shown in the ranking.
   */
  private yearEndElo(year: number): Map<number, number> {
    let result = this.yearEnd.get(year);
    if (result) return result;
    result = new Map();
    for (const [pid, rows] of this.years.get(year) ?? []) {
      if (year === this.latestYear && rows.some((r) => r.rating != null) && this.currentElo.has(pid)) {
        result.set(pid, this.currentElo.get(pid)!);
        continue;
      }
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i];
        if (r.rating != null) {
          result.set(pid, Math.round(r.rating + (r.change ?? 0)));
          break;
        }
      }
    }
    this.yearEnd.set(year, result);
    return result;
  }

  /**
   * The person with the highest `key` count. Ties: more games together
   * (as opponents; for partners: as partners or opponents), then higher
   * current ELO, then name.
   */
  private pickMost(counters: Map<number, Counter>, key: keyof Counter): CountedPerson | null {
    const together = (c: Counter) => (key === 'partner' ? c.games + c.partner : c.games);
    let best: { id: number; c: Counter } | null = null;
    for (const [id, c] of counters) {
      if (c[key] <= 0) continue;
      if (!best) {
        best = { id, c };
        continue;
      }
      const diff =
        c[key] - best.c[key] ||
        together(c) - together(best.c) ||
        (this.currentElo.get(id) ?? 0) - (this.currentElo.get(best.id) ?? 0) ||
        this.name(best.id).localeCompare(this.name(id), 'de');
      if (diff > 0) best = { id, c };
    }
    if (!best) return null;
    return { ...this.ref(best.id), count: best.c[key], games: together(best.c) };
  }

  summary(playerId: number, year: number): YearSummary | null {
    const cacheKey = `${playerId}:${year}`;
    const cached = this.summaries.get(cacheKey);
    if (cached !== undefined) return cached;
    const rows = this.years.get(year)?.get(playerId);
    if (!rows || rows.length === 0) return null;

    let wins = 0, losses = 0, draws = 0, singles = 0, doubles = 0;
    let firstWin: Row | null = null, firstLoss: Row | null = null;
    const days = new Set<string>();
    const competitions = new Set<number>();
    const counters = new Map<number, Counter>();
    const counter = (id: number) => {
      let c = counters.get(id);
      if (!c) counters.set(id, (c = { wins: 0, losses: 0, games: 0, partner: 0 }));
      return c;
    };

    for (const r of rows) {
      const m = this.match(r);
      days.add(m.date);
      competitions.add(r.cid);
      if (m.double) doubles++;
      else singles++;
      if (m.result === 'W') {
        wins++;
        firstWin ??= r;
      } else if (m.result === 'L') {
        losses++;
        firstLoss ??= r;
      } else draws++;
      for (const o of m.opponents) {
        const c = counter(o.id);
        c.games++;
        if (m.result === 'W') c.wins++;
        if (m.result === 'L') c.losses++;
      }
      if (m.partner) {
        const c = counter(m.partner.id);
        c.partner++;
      }
    }
    // ELO per day (rated games only)
    const byDay = new Map<string, EloDay>();
    for (const r of rows) {
      if (r.rating == null) continue;
      const m = this.match(r);
      let d = byDay.get(m.date);
      if (!d) byDay.set(m.date, (d = { date: m.date, change: 0, competitions: [], wins: 0, losses: 0, draws: 0 }));
      d.change += r.change ?? 0;
      if (!d.competitions.includes(m.competition)) d.competitions.push(m.competition);
      if (m.result === 'W') d.wins++;
      else if (m.result === 'L') d.losses++;
      else d.draws++;
    }
    let bestDay: EloDay | null = null, worstDay: EloDay | null = null;
    for (const d of byDay.values()) {
      if (d.change > 0 && (!bestDay || d.change > bestDay.change)) bestDay = d;
      if (d.change < 0 && (!worstDay || d.change < worstDay.change)) worstDay = d;
    }

    const ends = this.yearEndElo(year);
    const eloEnd = ends.get(playerId) ?? null;
    const firstRated = rows.find((r) => r.rating != null);
    const summary: YearSummary = {
      year,
      games: rows.length,
      wins,
      losses,
      draws,
      singles,
      doubles,
      days: days.size,
      competitions: competitions.size,
      first: {
        game: this.match(rows[0]),
        win: firstWin ? this.match(firstWin) : null,
        loss: firstLoss ? this.match(firstLoss) : null,
      },
      most: {
        winsAgainst: this.pickMost(counters, 'wins'),
        lossesAgainst: this.pickMost(counters, 'losses'),
        partner: this.pickMost(counters, 'partner'),
        opponent: this.pickMost(counters, 'games'),
      },
      ratedGames: rows.filter((r) => r.rating != null).length,
      bestDay,
      worstDay,
      eloEnd,
      eloStart: firstRated?.rating != null ? Math.round(firstRated.rating) : null,
      rank: eloEnd != null ? rankOf(eloEnd, [...ends.values()]) : null,
      activePlayers: ends.size,
    };
    this.summaries.set(cacheKey, summary);
    return summary;
  }

  private rated(playerId: number, test: (year: number) => boolean): number {
    let n = 0;
    for (const [y, g] of this.ratedPerYear.get(playerId) ?? []) if (test(y)) n += g;
    return n;
  }

  /** ELO gain of the year, or null if the player does not qualify for "most improved". */
  private gain(playerId: number, year: number): number | null {
    const s = this.summary(playerId, year);
    if (!s || s.eloStart == null || s.eloEnd == null) return null;
    if (this.rated(playerId, (y) => y === year) < MIN_IMPROVED_GAMES) return null;
    if (this.rated(playerId, (y) => y < year) < MIN_IMPROVED_GAMES) return null;
    return s.eloEnd - s.eloStart;
  }

  private topValues = new Map<number, { gains: { id: number; gain: number; games: number }[]; games: number[]; wins: number[] }>();

  private yearValues(year: number) {
    let v = this.topValues.get(year);
    if (v) return v;
    v = { gains: [], games: [], wins: [] };
    for (const pid of this.activePlayers(year)) {
      const s = this.summary(pid, year)!;
      const g = this.gain(pid, year);
      if (g != null) v.gains.push({ id: pid, gain: g, games: s.ratedGames });
      v.games.push(s.games);
      v.wins.push(s.wins);
    }
    v.gains.sort((a, b) => b.gain - a.gain || b.games - a.games || this.name(a.id).localeCompare(this.name(b.id), 'de'));
    this.topValues.set(year, v);
    return v;
  }

  /** The player's Berlin championship of the year, or null. */
  bm(playerId: number, year: number): BmSummary | null {
    const rows = (this.years.get(year)?.get(playerId) ?? []).filter((r) => {
      const m = r.name && this.championship ? this.championship.exec(r.name) : null;
      // a year in the event name must be the wrapped year ("Berliner Meisterschaften 2026")
      const named = m?.[1].match(/\b(\d{4})\b/);
      return !!m && r.year === year && (!named || Number(named[1]) === year);
    });
    if (rows.length === 0) return null;
    const title = this.championship!.exec(rows[0].name!)![1].trim();
    // several championships in the year (the one rating): the first one only
    const own = rows.filter((r) => this.championship!.exec(r.name!)![1].trim() === title);
    rows.length = 0;
    rows.push(...own);

    const disciplines = new Map<number, BmDiscipline & { partners: Map<number, number> }>();
    let wins = 0, losses = 0;
    let best: BmBestWin | null = null;
    for (const r of rows) {
      const m = this.match(r);
      let d = disciplines.get(r.cid);
      if (!d) {
        const standings = this.places.get(r.cid);
        disciplines.set(r.cid, (d = {
          name: this.championship!.exec(r.name!)![2].trim(),
          date: m.date,
          place: standings?.get(playerId) ?? null,
          of: standings ? Math.max(...standings.values()) : null,
          partner: null,
          games: 0,
          wins: 0,
          losses: 0,
          partners: new Map(),
        }));
      }
      d.games++;
      if (m.result === 'W') { d.wins++; wins++; }
      if (m.result === 'L') { d.losses++; losses++; }
      if (m.partner) d.partners.set(m.partner.id, (d.partners.get(m.partner.id) ?? 0) + 1);
      if (m.result === 'W' && m.rated) {
        const elos = m.opponents.map((o) => this.ratingAt.get(`${r.cid}:${r.position}:${o.id}`));
        if (elos.length && elos.every((e) => e != null)) {
          const avg = Math.round(elos.reduce((a, b) => a! + b!, 0)! / elos.length);
          if (!best || avg > best.opponentElo) best = { match: m, opponentElo: avg };
        }
      }
    }
    const list = [...disciplines.values()].map(({ partners, ...d }) => {
      let partner: number | null = null;
      for (const [id, n] of partners) if (partner == null || n > partners.get(partner)!) partner = id;
      return { ...d, partner: partner != null ? this.ref(partner) : null };
    });
    // per day: the common preliminary round first, then the final disciplines
    const prelim = (d: BmDiscipline) => (/vorrunde/i.test(d.name) ? 0 : 1);
    list.sort((a, b) => a.date.localeCompare(b.date) || prelim(a) - prelim(b) || a.name.localeCompare(b.name, 'de'));

    const rated = rows.filter((r) => r.rating != null);
    const last = rated[rated.length - 1];
    return {
      title,
      days: [...new Set(list.map((d) => d.date))].sort(),
      disciplines: list,
      games: rows.length,
      wins,
      losses,
      eloBefore: rated.length ? Math.round(rated[0].rating!) : null,
      eloAfter: last ? Math.round(last.rating! + (last.change ?? 0)) : null,
      bestWin: best,
    };
  }

  build(playerId: number, year: number): Wrapped | null {
    const summary = this.summary(playerId, year);
    const n = this.names.get(playerId);
    if (!summary || !n) return null;
    const v = this.yearValues(year);
    const gains = v.gains.map((g) => g.gain);
    const own = this.gain(playerId, year);
    return {
      player: { id: playerId, firstName: n.firstName, lastName: n.lastName },
      year,
      summary,
      top: {
        eloGain: own != null ? topStat(own, gains) : null,
        games: topStat(summary.games, v.games),
        wins: topStat(summary.wins, v.wins),
      },
      improved: {
        top: v.gains.slice(0, 5).map((g) => ({ ...this.ref(g.id), gain: g.gain })),
        rank: own != null ? rankOf(own, gains) : null,
        of: gains.length,
        minGames: MIN_IMPROVED_GAMES,
      },
      timeMachine: this.summary(playerId, year - TIME_MACHINE_YEARS),
      bm: this.bm(playerId, year),
    };
  }
}

const cache = new Map<string, WrappedData>();

/** One shared instance per database file and build. */
export function wrappedData(dbPath = './db-tfvb.sqlite', championship: ChampionshipMatcher | null = BM_NAME): WrappedData {
  let d = cache.get(dbPath);
  if (!d) cache.set(dbPath, (d = new WrappedData(dbPath, WRAPPED_YEARS, championship)));
  return d;
}
