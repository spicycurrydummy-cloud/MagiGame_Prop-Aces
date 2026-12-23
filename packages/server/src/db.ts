import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { RecordRow, Records } from '@prop-aces/shared';

// 戦績。ゲームラボのプレイヤー ID（uid）ごとに、これまでの合計を残す
const SCHEMA = `
CREATE TABLE IF NOT EXISTS records (
  uid TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  games INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  kills INTEGER NOT NULL DEFAULT 0,
  deaths INTEGER NOT NULL DEFAULT 0,
  ground INTEGER NOT NULL DEFAULT 0,
  best INTEGER NOT NULL DEFAULT 0
);
`;

export interface MatchEntry {
  uid: string;
  name: string;
  win: boolean;
  kills: number;
  deaths: number;
  ground: number;
  score: number;
}

/** path に ':memory:' を渡すとテスト用のメモリ上の DB になる。 */
export function openDb(file: string) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.exec(SCHEMA);
  const upsert = db.prepare(
    `INSERT INTO records (uid, name, games, wins, kills, deaths, ground, best) VALUES (?, ?, 1, ?, ?, ?, ?, ?)
     ON CONFLICT(uid) DO UPDATE SET name = excluded.name, games = games + 1, wins = wins + excluded.wins, kills = kills + excluded.kills,
       deaths = deaths + excluded.deaths, ground = ground + excluded.ground, best = max(best, excluded.best)`,
  );
  const cols = 'name, games, wins, kills, deaths, ground, best';
  return {
    saveMatch(entries: MatchEntry[]): void {
      db.transaction(() => {
        for (const e of entries) upsert.run(e.uid, e.name, e.win ? 1 : 0, e.kills, e.deaths, e.ground, e.score);
      })();
    },
    records(uid: string | null): Records {
      const me = uid ? ((db.prepare(`SELECT ${cols} FROM records WHERE uid = ?`).get(uid) as RecordRow | undefined) ?? null) : null;
      const top = db.prepare(`SELECT ${cols} FROM records ORDER BY kills DESC, best DESC LIMIT 10`).all() as RecordRow[];
      return { me, top };
    },
    close: () => db.close(),
  };
}

export type Db = ReturnType<typeof openDb>;
