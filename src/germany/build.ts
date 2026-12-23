/**
 * Prototype Deutschland-ELO: computes an ELO over all games of the cached DTFB
 * calendar tournaments (see fetch.ts) in which every player has a DTFB license
 * number, and writes the ranking data as JSON.
 *
 * Players are identified by license number ("02-1234"); the two leading digits
 * are the Landesverband. Same engine and k-factors as the Berlin ELO
 * (tournament k = 24, half for "Mini" tournaments).
 *
 *   tsx src/germany/build.ts <cacheDir> <out.json> [berlin.sqlite]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { recomputeElo, type SortableMatch } from '../scraper/elo-engine.js';
import { normName } from '../scraper/kickertool.js';
import type { CalendarEntry } from './fetch.js';

const LICENSE = /^\d\d-\d+$/;
const fileName = (id: string) => `${id.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;

/** yyyymmdd in Berlin */
const dayKey = (iso: string) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(iso));
  const g = (t: string) => p.find(x => x.type === t)!.value;
  return parseInt(`${g('year')}${g('month')}${g('day')}`, 10);
};

interface Player {
  license: string;
  name: string;
  nameDay: number;
  games: number; wins: number; draws: number; losses: number;
  singles: number; doubles: number;
  first: number; last: number;
  pages: Map<string, number>;
}

function main() {
  const [dir, out, berlinDb] = process.argv.slice(2);
  if (!dir || !out) throw new Error('usage: build.ts <cacheDir> <out.json> [berlin.sqlite]');
  const calendar: CalendarEntry[] = JSON.parse(readFileSync(join(dir, 'calendar.json'), 'utf-8'));

  const ids = new Map<string, number>();
  const players: Player[] = [];
  const pid = (license: string) => {
    let i = ids.get(license);
    if (i == null) {
      i = players.length + 1;
      ids.set(license, i);
      players.push({ license, name: license, nameDay: 0, games: 0, wins: 0, draws: 0, losses: 0, singles: 0, doubles: 0,
        first: 99999999, last: 0, pages: new Map() });
    }
    return i;
  };

  const matches: SortableMatch[] = [];
  const stats = { tournaments: 0, games: 0, rated: 0, skippedShape: 0, pages: new Set<string>(), draws: 0 };
  const pageNames = new Map<string, string>();
  const tournaments = calendar
    .filter(t => existsSync(join(dir, 't', fileName(t._id))))
    .sort((a, b) => a.date.localeCompare(b.date));

  tournaments.forEach((cal, ti) => {
    const json = JSON.parse(readFileSync(join(dir, 't', fileName(cal._id)), 'utf-8'));
    const t = json?.tournaments?.[0];
    const played = (json?.matches ?? []).filter((m: any) => m.state === 'played' && m.entries?.length === 2);
    if (!t || played.length === 0) return;
    stats.tournaments++;
    const slug = cal.resultPage?.slug ?? '?';
    if (cal.resultPage) pageNames.set(slug, cal.resultPage.name);
    stats.pages.add(slug);

    const entries = new Map<string, any>((json.entries ?? []).map((e: any) => [e._id, e]));
    const side = (x: any): string[] => {
      if (Array.isArray(x)) return x.flatMap(side);
      const e = entries.get(x);
      if (e?.type === 'team') return (e.players ?? []).map(String);
      return [String(x)];
    };
    const start = played.map((m: any) => m.startTime).filter(Boolean).sort()[0] ?? t.startTime ?? cal.date;
    const day = dayKey(start);
    // names: the newest spelling wins
    for (const e of json.entries ?? []) {
      if (e.type !== 'player' || !LICENSE.test(e._id)) continue;
      const p = players[pid(e._id) - 1];
      if (day >= p.nameDay) { p.name = `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() || p.name; p.nameDay = day; }
    }
    const stageOrder = new Map<string, number>((json.stages ?? []).map((s: any) => [s._id, s.order ?? 0]));
    const key = (m: any) => [m.startTime ?? '', String(stageOrder.get(m.stageId) ?? 0).padStart(4, '0'),
      String(m.roundOrder ?? 0).padStart(4, '0'), String(m.order ?? 0).padStart(4, '0')].join('|');
    played.sort((a: any, b: any) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));

    played.forEach((m: any, pos: number) => {
      stats.games++;
      const a = side(m.entries[0]), b = side(m.entries[1]);
      const type = a.length === 1 && b.length === 1 ? 1 : a.length === 2 && b.length === 2 ? 2 : 0;
      if (!type) { stats.skippedShape++; return; }
      if (![...a, ...b].every(x => LICENSE.test(x))) return;
      if (new Set([...a, ...b]).size !== a.length + b.length) return;
      const draw = !!m.draw || m.winner === -1;
      if (!draw && m.winner !== 0 && m.winner !== 1) return;
      stats.rated++;
      if (draw) stats.draws++;
      const [s1, s2] = draw ? [1, 1] : m.winner === 0 ? [1, 0] : [0, 1];
      const [p1, p11] = a.map(pid), [p2, p22] = b.map(pid);
      matches.push({ id: matches.length + 1, type, score1: s1, score2: s2, p1, p2, p11: p11 ?? 0, p22: p22 ?? 0,
        isTournament: true, competitionName: String(t.name ?? ''), competitionId: ti + 1, position: pos, dateKey: day });
      a.concat(b).forEach((lic, i) => {
        const p = players[ids.get(lic)! - 1];
        const res = draw ? 0.5 : (i < a.length) === (m.winner === 0) ? 1 : 0;
        p.games++; if (res === 1) p.wins++; else if (res === 0) p.losses++; else p.draws++;
        if (type === 1) p.singles++; else p.doubles++;
        p.first = Math.min(p.first, day); p.last = Math.max(p.last, day);
        p.pages.set(slug, (p.pages.get(slug) ?? 0) + 1);
      });
    });
  });

  const r = recomputeElo(matches, players.map((_, i) => i + 1), { kLeague: 18, kTournament: 24 });
  const elo = new Map(r.current.map(c => [c.playerId, c]));

  // Berlin ELO of LV 02 players with a unique name in the Berlin DB (only for comparison)
  const berlin = new Map<string, { id: number; combined: number }>();
  if (berlinDb) {
    const db = new Database(berlinDb, { readonly: true });
    const rows = db.prepare(`SELECT p.id, p.firstName, p.lastName, e.combined FROM players p JOIN elo_current e ON e.player_id = p.id`).all() as any[];
    const count = new Map<string, number>();
    for (const x of rows) { const k = normName(`${x.firstName} ${x.lastName}`); count.set(k, (count.get(k) ?? 0) + 1); }
    for (const x of rows) { const k = normName(`${x.firstName} ${x.lastName}`); if (count.get(k) === 1) berlin.set(k, { id: x.id, combined: x.combined }); }
    db.close();
  }

  const rated = players.filter(p => p.games > 0);
  // per Landesverband: where its players play most (helps to name the codes)
  const lvPages = new Map<string, Map<string, number>>();
  for (const p of rated) {
    const lv = p.license.slice(0, 2);
    const m = lvPages.get(lv) ?? lvPages.set(lv, new Map()).get(lv)!;
    for (const [s, n] of p.pages) m.set(s, (m.get(s) ?? 0) + n);
  }
  const lvs = [...lvPages].map(([lv, m]) => ({
    lv, players: rated.filter(p => p.license.startsWith(lv + '-')).length,
    pages: [...m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s]) => pageNames.get(s) ?? s),
  })).sort((a, b) => a.lv.localeCompare(b.lv));

  const data = {
    generated: new Date().toISOString(),
    stats: { tournaments: stats.tournaments, pages: stats.pages.size, games: stats.games, rated: stats.rated,
      draws: stats.draws, skippedShape: stats.skippedShape, players: rated.length,
      from: Math.min(...rated.map(p => p.first)), to: Math.max(...rated.map(p => p.last)) },
    lvs,
    players: rated.map(p => {
      const i = ids.get(p.license)!; const e = elo.get(i)!;
      const b = p.license.startsWith('02-') ? berlin.get(normName(p.name)) : undefined;
      return [p.name, p.license, e.combined, e.single, e.double, p.games, p.wins, p.draws, p.losses, p.singles, p.doubles,
        p.last, b?.combined ?? null, b?.id ?? null];
    }).sort((x: any, y: any) => y[2] - x[2]),
  };
  writeFileSync(out, JSON.stringify(data));
  console.log(JSON.stringify(data.stats), 'LVs:', lvs.map(l => `${l.lv}:${l.players}`).join(' '));
}

main();
