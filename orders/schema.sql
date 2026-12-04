CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_key TEXT UNIQUE NOT NULL,
  request_hash TEXT NOT NULL,
  day TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  total_cents INTEGER NOT NULL,
  data TEXT NOT NULL,
  UNIQUE (day, sequence)
);
