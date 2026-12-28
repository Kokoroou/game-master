-- Dữ liệu đấu bot nặng chuyển sang R2 (docs/adr/0015-bot-data-r2.md). CHỈ THÊM bảng: workflow deploy tự áp mọi file trong
-- thư mục này, nên việc xoá dữ liệu cũ không bao giờ nằm ở đây mà ở script chạy tay (scripts/r2/cleanup.mjs).

-- Con trỏ tới object R2 đang dùng: sổ kết quả ('ledger', theo seed + thang + bộ luật), thời gian đi nước ('timing', theo
-- seed + thang, spec_hash rỗng) và một dòng 'heartbeat' do cron của Worker ghi khi đọc được bucket.
CREATE TABLE game_master_bot_objects (
  kind TEXT NOT NULL CHECK (kind IN ('ledger', 'timing', 'heartbeat')),
  seed INTEGER NOT NULL,
  scale TEXT NOT NULL,
  spec_hash TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  items INTEGER NOT NULL,         -- số ván (ledger) hoặc số lượt đo (timing)
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (kind, seed, scale, spec_hash)
);

-- Tổng thắng, hoà, thua của từng cặp bot: đủ cho đối đầu ở trang chi tiết bot mà không cần đọc R2.
CREATE TABLE game_master_bot_pair_stats (
  scale TEXT NOT NULL,
  spec_hash TEXT NOT NULL,
  seed INTEGER NOT NULL,
  bot_a TEXT NOT NULL,
  bot_b TEXT NOT NULL,
  game TEXT NOT NULL,
  preset TEXT,
  a_wins INTEGER NOT NULL,
  draws INTEGER NOT NULL,
  b_wins INTEGER NOT NULL,
  truncated INTEGER NOT NULL,     -- chạm giới hạn nước, không tính trong draws
  last_at INTEGER NOT NULL,
  PRIMARY KEY (scale, spec_hash, seed, bot_a, bot_b)
);

-- Mỗi bản tải lên: JSON gốc nằm ở R2. ref là 'legacy:<id trong game_master_bot_ratings>' hoặc 'up:<uuid>'.
CREATE TABLE game_master_bot_uploads (
  ref TEXT NOT NULL PRIMARY KEY,
  uploaded_by TEXT NOT NULL,      -- id admin, rỗng khi tài khoản đã xoá
  created_at INTEGER NOT NULL,
  seed INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  games INTEGER NOT NULL
);
CREATE INDEX game_master_bot_uploads_created ON game_master_bot_uploads (created_at);

-- Điểm (Elo, OpenSkill) và tốc độ đi nước của từng bot trong mỗi bản tải lên.
CREATE TABLE game_master_bot_scores (
  ref TEXT NOT NULL,
  scale TEXT NOT NULL,
  bot TEXT NOT NULL,
  spec_hash TEXT NOT NULL,
  elo REAL,
  bound TEXT,
  games INTEGER NOT NULL,
  mu REAL,
  sigma REAL,
  ordinal REAL,
  status TEXT,
  median_ms REAL,
  p90_ms REAL,
  moves INTEGER NOT NULL,
  PRIMARY KEY (scale, bot, ref)
);
