-- Đánh lại số major của phiên bản bot theo năm ra đời thuật toán (games/bots.json), giữ số minor:
--   MCTS 1→9, tìm kiếm có hàm đánh giá 2→11, lý thuyết 3→1, tham lam 4→3, alpha-beta 5→4; ngẫu nhiên giữ 0.
-- Số cũ và số mới dùng chung một dải nên mỗi cột đổi trong một câu lệnh. Chạy đúng một lần (wrangler ghi lại file đã áp):
-- chạy lại sẽ đổi số thêm lần nữa.

-- Phiên bản ghi ở từng ghế của sổ kết quả.
UPDATE game_master_match_result_seats SET bot_version = CASE substr(bot_version, 1, 2)
  WHEN '1.' THEN '9.' || substr(bot_version, 3)
  WHEN '2.' THEN '11.' || substr(bot_version, 3)
  WHEN '3.' THEN '1.' || substr(bot_version, 3)
  WHEN '4.' THEN '3.' || substr(bot_version, 3)
  WHEN '5.' THEN '4.' || substr(bot_version, 3)
  ELSE bot_version END
WHERE bot_version IS NOT NULL;

-- Ghế của ván đã ghi và ván lưu: JSON do Worker ghi bằng JSON.stringify, khoá "botVersion".
UPDATE game_master_games SET seats = replace(replace(replace(replace(replace(replace(seats, '"botVersion":"1.', '"botVersion":"n9.'), '"botVersion":"2.', '"botVersion":"n11.'), '"botVersion":"3.', '"botVersion":"n1.'), '"botVersion":"4.', '"botVersion":"n3.'), '"botVersion":"5.', '"botVersion":"n4.'), '"botVersion":"n', '"botVersion":"')
WHERE seats LIKE '%"botVersion"%';

UPDATE game_master_archived_games SET seats = replace(replace(replace(replace(replace(replace(seats, '"botVersion":"1.', '"botVersion":"n9.'), '"botVersion":"2.', '"botVersion":"n11.'), '"botVersion":"3.', '"botVersion":"n1.'), '"botVersion":"4.', '"botVersion":"n3.'), '"botVersion":"5.', '"botVersion":"n4.'), '"botVersion":"n', '"botVersion":"')
WHERE seats LIKE '%"botVersion"%';

-- Cấu hình mức bot của trang quản trị và nhật ký các lần đổi nó.
UPDATE game_master_app_config SET value = replace(replace(replace(replace(replace(replace(value, '"version":"1.', '"version":"n9.'), '"version":"2.', '"version":"n11.'), '"version":"3.', '"version":"n1.'), '"version":"4.', '"version":"n3.'), '"version":"5.', '"version":"n4.'), '"version":"n', '"version":"')
WHERE key = 'bots';

UPDATE game_master_admin_audit SET details = replace(replace(replace(replace(replace(replace(details, '"version":"1.', '"version":"n9.'), '"version":"2.', '"version":"n11.'), '"version":"3.', '"version":"n1.'), '"version":"4.', '"version":"n3.'), '"version":"5.', '"version":"n4.'), '"version":"n', '"version":"')
WHERE action = 'bots.update' AND details IS NOT NULL;
