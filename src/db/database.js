import fs from 'node:fs/promises';
import path from 'node:path';
import { open } from 'sqlite';
import sqlite3 from 'sqlite3';

const dataDir = path.resolve(process.cwd(), 'data');
const dbPath = path.join(dataDir, 'bot.sqlite');

async function ensureDataDir() {
  await fs.mkdir(dataDir, { recursive: true });
}

export async function createDatabase() {
  await ensureDataDir();

  const db = await open({
    filename: dbPath,
    driver: sqlite3.Database,
  });

  await db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      telegram_user_id TEXT NOT NULL,
      telegram_username TEXT,
      side TEXT NOT NULL,
      status TEXT NOT NULL,
      receive_address TEXT NOT NULL,
      payment_address TEXT NOT NULL,
      expected_payment_asset TEXT NOT NULL,
      expected_payment_amount REAL NOT NULL,
      payout_asset TEXT NOT NULL,
      payout_amount REAL NOT NULL,
      submitted_tx_hash TEXT,
      payout_tx_hash TEXT,
      notes TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(telegram_user_id);

    CREATE TABLE IF NOT EXISTS swaps (
      id TEXT PRIMARY KEY,
      incoming_tx_hash TEXT NOT NULL UNIQUE,
      incoming_asset TEXT NOT NULL,
      incoming_amount REAL NOT NULL,
      sender_address TEXT NOT NULL,
      merchant_address TEXT NOT NULL,
      payout_asset TEXT NOT NULL,
      payout_amount REAL NOT NULL,
      market_price REAL NOT NULL,
      applied_trx_to_usdt REAL NOT NULL,
      applied_usdt_to_trx REAL NOT NULL,
      premium_percent REAL NOT NULL,
      rate_source TEXT NOT NULL,
      incoming_timestamp INTEGER NOT NULL,
      incoming_block_number INTEGER,
      incoming_confirmations INTEGER NOT NULL DEFAULT 0,
      payout_tx_hash TEXT,
      status TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_swaps_status ON swaps(status);
    CREATE INDEX IF NOT EXISTS idx_swaps_sender ON swaps(sender_address);

    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  return db;
}
