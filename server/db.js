import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const db = new DatabaseSync(path.join(__dirname, 'real_territory.db'));

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    color TEXT NOT NULL,
    total_area_m2 REAL DEFAULT 0,
    total_steps INTEGER DEFAULT 0,
    today_steps INTEGER DEFAULT 0,
    today_date TEXT DEFAULT '',
    total_meters REAL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    title TEXT NOT NULL,
    wager_title TEXT DEFAULT '',
    mode TEXT DEFAULT 'territory', -- territory | vs
    max_players INTEGER DEFAULT 10,
    is_public INTEGER DEFAULT 1,
    host_id TEXT NOT NULL,
    status TEXT DEFAULT 'waiting', -- waiting, countdown, active
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS room_players (
    room_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    ready INTEGER DEFAULT 0,
    online INTEGER DEFAULT 0,
    eliminated INTEGER DEFAULT 0,
    spectator INTEGER DEFAULT 0,
    steps INTEGER DEFAULT 0,
    meters REAL DEFAULT 0,
    last_lat REAL,
    last_lng REAL,
    last_move_at INTEGER,
    last_seen INTEGER,
    PRIMARY KEY (room_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS territories (
    room_id TEXT NOT NULL,
    cell_id TEXT NOT NULL,
    lat_idx INTEGER NOT NULL,
    lng_idx INTEGER NOT NULL,
    owner_id TEXT NOT NULL,
    captured_at INTEGER NOT NULL,
    PRIMARY KEY (room_id, cell_id)
  );

  CREATE TABLE IF NOT EXISTS room_polygons (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    coords_json TEXT NOT NULL,
    area_m2 REAL NOT NULL,
    captured_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS player_trails (
    room_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    coords_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (room_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    room_id TEXT NOT NULL,
    type TEXT NOT NULL,
    message TEXT NOT NULL,
    attacker_name TEXT,
    read INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS duel_history (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    cell_id TEXT NOT NULL,
    attacker_id TEXT NOT NULL,
    defender_id TEXT NOT NULL,
    attacker_meters REAL NOT NULL,
    defender_meters REAL NOT NULL,
    winner_id TEXT,
    outcome TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
`);

// Safe migrations for existing databases
const migrations = [
  'ALTER TABLE users ADD COLUMN total_steps INTEGER DEFAULT 0',
  'ALTER TABLE users ADD COLUMN today_steps INTEGER DEFAULT 0',
  "ALTER TABLE users ADD COLUMN today_date TEXT DEFAULT ''",
  'ALTER TABLE users ADD COLUMN total_meters REAL DEFAULT 0',
  "ALTER TABLE rooms ADD COLUMN mode TEXT DEFAULT 'territory'",
  'ALTER TABLE room_players ADD COLUMN eliminated INTEGER DEFAULT 0',
  'ALTER TABLE room_players ADD COLUMN spectator INTEGER DEFAULT 0',
  'ALTER TABLE room_players ADD COLUMN steps INTEGER DEFAULT 0',
  'ALTER TABLE room_players ADD COLUMN meters REAL DEFAULT 0',
  'ALTER TABLE room_players ADD COLUMN last_move_at INTEGER',
];
for (const sql of migrations) {
  try {
    db.exec(sql);
  } catch {}
}

export default db;
