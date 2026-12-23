-- Studio: luật do người dùng tải lên, bản nháp Rule Spec (AI đề xuất, engine kiểm), hàng đợi đánh giá cân bằng và credit
-- theo ngày (UTC). Nội dung là của riêng người tải. Chỉ thêm bảng.
CREATE TABLE game_master_studio_drafts (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  rules      TEXT NOT NULL,
  mode       TEXT NOT NULL CHECK (mode IN ('variant', 'new')),
  base_game  TEXT,
  status     TEXT NOT NULL CHECK (status IN ('converting', 'valid', 'invalid', 'failed')),
  spec       TEXT,                 -- JSON spec đầy đủ (đã áp diff nếu là biến thể)
  check_json TEXT,                 -- kết quả engine kiểm: {errors, warnings, info, notes}
  model      TEXT,
  attempts   INTEGER NOT NULL DEFAULT 0,
  credit_day INTEGER NOT NULL,     -- ngày đã trừ credit, để hoàn đúng ngày
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX game_master_studio_drafts_user ON game_master_studio_drafts (user_id, updated_at);
CREATE INDEX game_master_studio_drafts_expires ON game_master_studio_drafts (expires_at);

-- Một việc giữ bản sao spec của nó: sửa hay xoá bản nháp không đổi việc đã xếp hàng.
CREATE TABLE game_master_studio_jobs (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  draft_id    TEXT,
  title       TEXT NOT NULL,
  spec        TEXT NOT NULL,
  spec_hash   TEXT NOT NULL,
  cells       INTEGER NOT NULL,
  players     INTEGER NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
  credits     INTEGER NOT NULL,
  credit_day  INTEGER NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  lease       TEXT,
  worker      TEXT,
  lease_until INTEGER,
  report      TEXT,
  error       TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  finished_at INTEGER,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX game_master_studio_jobs_queue ON game_master_studio_jobs (status, created_at);
CREATE INDEX game_master_studio_jobs_user ON game_master_studio_jobs (user_id, created_at);
CREATE INDEX game_master_studio_jobs_expires ON game_master_studio_jobs (expires_at);

CREATE TABLE game_master_studio_credits (
  user_id TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  day     INTEGER NOT NULL,
  used    INTEGER NOT NULL CHECK (used >= 0),
  PRIMARY KEY (user_id, day)
) WITHOUT ROWID;

-- Số lượt chuyển đổi bằng AI của cả hệ thống mỗi ngày, để chặn chi phí. Không gắn với người dùng.
CREATE TABLE game_master_studio_ai_days (
  day   INTEGER PRIMARY KEY,
  calls INTEGER NOT NULL
);
