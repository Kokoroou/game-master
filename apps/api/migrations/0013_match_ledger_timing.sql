-- Sổ kết quả: thêm số nước của từng ghế. Trận trực tuyến: thêm thời điểm từng nước (là lịch sử ván, mất cùng dòng trận khi
-- quá hạn 7 ngày). Chỉ thêm cột và chỉ mục; dòng cũ để NULL.

-- Số nước ghế đó tự đi (không tính nước may rủi và nước bỏ lượt bắt buộc). Trận trực tuyến do máy chủ đếm; ván trình duyệt
-- tự gửi là lời khai như `think_ms`.
ALTER TABLE game_master_match_result_seats ADD COLUMN move_count INTEGER;

-- JSON song song với `moves`: mỗi nước `[thời điểm (ms), ghế | null nếu máy chủ tự đi, thời gian nghĩ (ms)]`.
-- NULL: trận đã đi nước trước khi có cột này.
ALTER TABLE game_master_matches ADD COLUMN move_times TEXT;

CREATE INDEX idx_game_master_match_results_ended ON game_master_match_results(source, ended_at);
