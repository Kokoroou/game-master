-- Chia việc đấu bot cho nhiều máy: tiến độ từng cặp, lô đang giữ và thời gian nước đi theo lượt chạy.

-- Bản build đang được giao cho một kế hoạch đấu (seed): khác mã thì cùng seed không còn ra cùng ván.
CREATE TABLE game_master_bot_campaigns (
  seed INTEGER PRIMARY KEY,
  build TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE game_master_bot_pairs (
  seed INTEGER NOT NULL,
  scale TEXT NOT NULL,
  bot_a TEXT NOT NULL,
  bot_b TEXT NOT NULL,
  game TEXT NOT NULL,
  preset TEXT,
  spec_hash TEXT NOT NULL,
  results TEXT NOT NULL,          -- một ký tự mỗi ván: a, b, d, t; '-' chưa đấu
  ms REAL,                        -- ước lượng ms mỗi ván trên một luồng, từ lô nộp gần nhất
  position INTEGER NOT NULL,      -- thứ tự trong kế hoạch
  PRIMARY KEY (seed, scale, bot_a, bot_b)
);

CREATE TABLE game_master_bot_lots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seed INTEGER NOT NULL,
  scale TEXT NOT NULL,
  bot_a TEXT NOT NULL,
  bot_b TEXT NOT NULL,
  spec_hash TEXT NOT NULL,
  from_index INTEGER NOT NULL,
  count INTEGER NOT NULL,
  worker TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'claimed' CHECK (state IN ('claimed', 'done', 'cancelled')),
  claimed_at INTEGER NOT NULL,
  renewed_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,    -- 'claimed' mà quá hạn thì các ván trở về hàng đợi
  done_at INTEGER
);
CREATE INDEX game_master_bot_lots_state ON game_master_bot_lots (seed, state, expires_at);

CREATE TABLE game_master_bot_timing (
  seed INTEGER NOT NULL,
  scale TEXT NOT NULL,
  run TEXT NOT NULL,
  bot TEXT NOT NULL,
  speed REAL NOT NULL,
  moves INTEGER NOT NULL,
  bins TEXT NOT NULL,             -- mảng JSON, cộng dồn của cả lượt chạy
  PRIMARY KEY (seed, scale, run, bot)
);
