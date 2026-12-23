import { KickerEloDatabase } from '../database/sqlite';
import { buildPlayerHistory } from '../database/player-history';
import type { Region } from '../regions';

export const playerIds = (region: Region) => {
  const db = new KickerEloDatabase(region.db);
  const players = db.getAllPlayers();
  db.close();
  return players.map((p) => p.id);
};

// Complete history. The player page renders the newest 10 competitions itself and skips them here;
// the Telegram bot needs all of them for head-to-head questions.
export const historyResponse = (region: Region, id: number) => {
  const db = new KickerEloDatabase(region.db);
  const history = buildPlayerHistory(db, id);
  db.close();
  return new Response(JSON.stringify(history), { headers: { 'Content-Type': 'application/json' } });
};

export const allPlayers = (region: Region) => {
  const db = new KickerEloDatabase(region.db);
  const players = db.getAllPlayers();
  db.close();
  return players;
};
