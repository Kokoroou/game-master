-- Trang theo dõi hỏi các lô đang giữ liên tục: index riêng để không quét cả các lô đã xong.
CREATE INDEX game_master_bot_lots_claimed ON game_master_bot_lots (id) WHERE state = 'claimed';
