/**
 * Prototype Deutschland-ELO: downloads all finished tournaments of the DTFB
 * calendar (turniere.dtfb.de, Kickertool API) into a cache directory.
 * Only new or changed tournaments are downloaded again.
 *
 *   tsx src/germany/fetch.ts <cacheDir> [fromYear]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Downloader } from '../scraper/downloader.js';
import { KICKERTOOL_API } from '../scraper/kickertool.js';

export interface CalendarEntry {
  _id: string;
  name: string;
  date: string;
  updatedAt: string;
  state: string;
  numPlayers?: number;
  resultPage?: { slug: string; name: string };
}

const fileName = (id: string) => `${id.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;

async function main() {
  const [dir, fromYear = '2025'] = process.argv.slice(2);
  if (!dir) throw new Error('usage: fetch.ts <cacheDir> [fromYear]');
  mkdirSync(join(dir, 't'), { recursive: true });
  const dl = new Downloader(200);
  const now = new Date();
  const list: CalendarEntry[] = [];
  for (let y = parseInt(fromYear, 10); y <= now.getUTCFullYear(); y++) {
    for (let m = 0; m < 12; m++) {
      const from = Date.UTC(y, m, 1), to = Date.UTC(y, m + 1, 1);
      if (from > now.getTime()) break;
      const month: CalendarEntry[] = JSON.parse(await dl.fetchText(`${KICKERTOOL_API}/tournaments?from=${from}&to=${to}&filter=dtfb`));
      list.push(...month);
    }
  }
  const seen = new Set<string>();
  const finished = list.filter(t => t.state === 'finished' && !seen.has(t._id) && seen.add(t._id));
  const indexPath = join(dir, 'calendar.json');
  const old = new Map<string, string>(existsSync(indexPath)
    ? (JSON.parse(readFileSync(indexPath, 'utf-8')) as CalendarEntry[]).map(t => [t._id, t.updatedAt]) : []);
  let fetched = 0, failed = 0;
  for (const t of finished) {
    const path = join(dir, 't', fileName(t._id));
    if (existsSync(path) && old.get(t._id) === t.updatedAt) continue;
    try {
      writeFileSync(path, await dl.fetchText(`${KICKERTOOL_API}/tournaments/${encodeURIComponent(t._id)}`));
      fetched++;
      if (fetched % 100 === 0) console.log(`${fetched} tournaments downloaded`);
    } catch (e) {
      failed++;
      console.error(`${t._id} failed: ${e}`);
    }
  }
  writeFileSync(indexPath, JSON.stringify(finished));
  console.log(`Calendar: ${finished.length} finished tournaments, ${fetched} downloaded, ${failed} failed`);
}

main().catch(e => { console.error(e); process.exit(1); });
