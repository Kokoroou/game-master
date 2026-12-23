-- Mã công khai của phiên đăng nhập, để người dùng chọn phiên cần đăng xuất mà không lộ mã băm của token.
-- Điền lười khi người dùng mở danh sách phiên (src/routes/my-data.ts). Chỉ thêm cột.
ALTER TABLE game_master_sessions ADD COLUMN public_id TEXT;
