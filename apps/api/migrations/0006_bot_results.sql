-- Sổ kết quả đấu bot: một dòng mỗi ván, chỉ thêm, không sửa. Nguồn để tính lại điểm khi đổi cách xếp hạng.

CREATE TABLE game_master_bot_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scale TEXT NOT NULL,            -- thang điểm, ví dụ tictactoe
  game TEXT NOT NULL,
  preset TEXT,
  spec_hash TEXT NOT NULL,
  seed INTEGER NOT NULL,          -- seed của kế hoạch đấu
  bot_a TEXT NOT NULL,            -- cấu hình, ví dụ mcts:100
  bot_b TEXT NOT NULL,
  game_index INTEGER NOT NULL,    -- số thứ tự ván của cặp; cùng seed của kế hoạch thì đấu lại ra cùng ván
  first_seat TEXT NOT NULL CHECK (first_seat IN ('a', 'b')),
  result TEXT NOT NULL CHECK (result IN ('a', 'b', 'd', 't')),  -- a/b thắng, d hoà, t chạm giới hạn nước
  recorded_at INTEGER NOT NULL,
  UNIQUE (scale, spec_hash, seed, bot_a, bot_b, game_index)
);
