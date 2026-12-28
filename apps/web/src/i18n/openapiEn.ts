/**
 * Bản tiếng Anh của câu chữ trong `docs/api/openapi.yaml`, khoá là nguyên văn tiếng Việt (đã gộp khoảng trắng).
 * Nguồn đổi thì câu mới hiện bằng tiếng Việt và `openapi.test.ts` báo thiếu bản dịch.
 */
export const openapiEn: Readonly<Record<string, string>> = {
  'Phiên ván':
    'Game sessions',
  'Phiên ván và danh mục game. Xác thực bằng khoá API.':
    'Game sessions and the game catalogue. Authenticated with an API key.',
  'Liệt kê game':
    'List games',
  'Game, số người, tham số và preset. Cùng nội dung với tool MCP `list_games`.':
    'Games, player counts, parameters and presets. Same content as the MCP tool `list_games`.',
  'Danh mục game.':
    'The game catalogue.',
  'Thiếu khoá, khoá sai hoặc đã thu hồi. Ba trường hợp trả cùng một mã.':
    'Missing, wrong or revoked key. All three return the same code.',
  'Tài khoản sở hữu khoá đang bị khoá.':
    'The account that owns the key is locked.',
  'Đã hết số lần gọi hoặc credit trong ngày.':
    'The daily calls or credits are used up.',
  'Lỗi máy chủ. Gửi lại cùng `ply` là an toàn.':
    'Server error. Resending with the same `ply` is safe.',
  'Liệt kê phiên còn hạn':
    'List live sessions',
  'Tối đa 10 phiên. Dùng để tìm `session_id` cần xoá. Không gia hạn phiên.':
    'At most 10 sessions. Use it to find the `session_id` to delete. Does not extend sessions.',
  'Các phiên còn hạn của tài khoản.':
    'The account’s live sessions.',
  'Tạo phiên':
    'Create a session',
  'Thế đầu ván, hoặc tiếp tục một ván bằng `transcript` (khi đó không gửi `game`, `preset`, `params`, `players`).':
    'The starting position, or continue a game from a `transcript` (then do not send `game`, `preset`, `params`, `players`).',
  'Ván ở ký hiệu GMN1, thay cho bốn trường trên. Số nước có giới hạn theo cỡ bàn.':
    'A game in GMN1 notation, instead of the four fields above. The number of moves is limited by board size.',
  'Phiên mới.':
    'The new session.',
  'Body không phải JSON, hoặc thiếu, thừa, sai kiểu trường.':
    'The body is not JSON, or a field is missing, unexpected or of the wrong type.',
  'Request không khớp trạng thái của phiên.':
    'The request does not match the session’s state.',
  'Body lớn hơn 128 KiB; hoặc `transcript` dài quá, `moves` có quá nhiều nước mới so với cỡ bàn.':
    'The body is larger than 128 KiB; or the `transcript` is too long, or `moves` holds too many new moves for the board size.',
  'Nội dung không dùng được. `error.index` chỉ mục sai trong `moves`.':
    'The content cannot be used. `error.index` points at the bad entry in `moves`.',
  'Đọc thế cờ':
    'Read the position',
  'Không nhận nước đi.':
    'Takes no moves.',
  '`session_id` của phiên.':
    'The session’s `session_id`.',
  'Thế cờ hiện tại.':
    'The current position.',
  'Phiên không tồn tại, đã hết hạn hoặc của tài khoản khác.':
    'The session does not exist, has expired or belongs to another account.',
  'Xoá phiên':
    'Delete a session',
  'Phiên cũng tự hết hạn nếu không xoá.':
    'A session also expires on its own if not deleted.',
  'Đã xoá.':
    'Deleted.',
  'Gửi nước mới, nhận nước hợp lệ':
    'Send new moves, get legal moves',
  'Áp `moves` kể từ `ply` rồi trả thế cờ. `moves` rỗng để chỉ đọc. Không trừ credit.':
    'Applies `moves` from `ply`, then returns the position. Send empty `moves` to only read. Costs no credit.',
  'Số mục lịch sử client đã biết.':
    'Number of history entries the client already knows.',
  'Thế cờ sau khi áp.':
    'The position after applying.',
  'Gửi nước mới, nhận gợi ý':
    'Send new moves, get a suggestion',
  'Áp `moves` rồi gợi ý cho ghế tới lượt. Nước gợi ý **không** được áp. Gọi lại cùng tham số trả cùng kết quả. Gợi ý bằng bot nhận tối đa 2 nước mới trong `moves`. Bot chỉ được nạp khi có request cần tới, nên lần gọi đầu sau một lúc nghỉ có thể lâu hơn thời gian cam kết của tier (thời gian khởi động).':
    'Applies `moves`, then suggests for the seat to move. The suggested move is **not** applied. Calling again with the same parameters returns the same result. Bot suggestions take at most 2 new moves. Bots are loaded only when a request needs them, so the first call after an idle period may take longer than the tier’s committed time (warm-up).',
  'Gợi ý.':
    'The suggestion.',
  'Lùi về một ply':
    'Rewind to a ply',
  'Bỏ mọi mục từ `ply` trở đi và tăng `revision`.':
    'Drops every entry from `ply` on and increments `revision`.',
  'Thế cờ sau khi lùi.':
    'The position after rewinding.',
  'Khoá API':
    'API keys',
  'Quản lý khoá trên web. Xác thực bằng phiên đăng nhập, không dùng khoá API.':
    'Manage keys on the web. Authenticated with the sign-in session, not with an API key.',
  'Liệt kê khoá của tôi':
    'List my keys',
  'Không bao giờ trả lại khoá đầy đủ. Dùng camelCase như các route `/api/me` khác.':
    'The full key is never returned again. Uses camelCase like the other `/api/me` routes.',
  'Các khoá đang có hiệu lực.':
    'The active keys.',
  'Chưa đăng nhập trên web.':
    'Not signed in on the web.',
  'Tạo khoá':
    'Create a key',
  'Khoá đầy đủ chỉ xuất hiện một lần, trong phản hồi này. Máy chủ chỉ lưu mã băm nên không xem lại được. Header `Origin` phải là origin của trang web (chống CSRF).':
    'The full key appears only once, in this response. The server stores only its hash, so it cannot be shown again. The `Origin` header must be the website’s origin (CSRF protection).',
  'Tên để bạn nhận ra khoá.':
    'A name to recognise the key by.',
  'Khoá mới.':
    'The new key.',
  'Khoá đầy đủ, gồm tiền tố `gmk_` và 43 ký tự ngẫu nhiên. Chỉ trả một lần.':
    'The full key: the `gmk_` prefix and 43 random characters. Returned only once.',
  'Header `Origin` không phải origin của trang web.':
    'The `Origin` header is not the website’s origin.',
  'Đã đủ số khoá cho phép.':
    'The maximum number of keys is reached.',
  'Thao tác quá nhanh trên web.':
    'Acting too fast on the web.',
  'Thu hồi khoá':
    'Revoke a key',
  'Khoá ngừng hoạt động ngay từ request kế tiếp và không khôi phục được.':
    'The key stops working from the very next request and cannot be restored.',
  '`id` của khoá trong danh sách, không phải bản thân khoá.':
    'The key’s `id` from the list, not the key itself.',
  'Đã thu hồi.':
    'Revoked.',
  'Bạn không có khoá này.':
    'You do not have this key.',
  'Mã ổn định để chương trình xử lý.':
    'Stable code for programs to handle.',
  'Lời giải thích cho người đọc; có thể đổi, đừng so khớp.':
    'Explanation for people; it may change, so do not match on it.',
  'Vị trí mục sai trong `moves`.':
    'Position of the bad entry in `moves`.',
  '`ply` hiện tại của máy chủ, kèm lỗi 409.':
    'The server’s current `ply`, sent with 409 errors.',
  'Mã nước GMN1 (chuỗi) hoặc object Move.':
    'A GMN1 move code (string) or a Move object.',
  'Tuỳ chọn; lệch ghế tới lượt thì bị từ chối.':
    'Optional; the move is rejected if it is not this seat’s turn.',
  'Các phiên bản bot của một game':
    'Bot versions of a game',
  'Dùng `version` làm trường `bot` của `suggest` để gọi đúng một bot.':
    'Send `version` as the `bot` field of `suggest` to call that exact bot.',
  'Mã game, như ở danh mục.':
    'Game id, as in the catalog.',
  'Danh sách bot.':
    'The bot list.',
  'Phiên bản bot, thay cho `tier`. Xem danh sách ở `GET /api/v1/games/{id}/bots`.':
    'Bot version, instead of `tier`. See the list at `GET /api/v1/games/{id}/bots`.',
  'Họ thuật toán.':
    'Algorithm family.',
  'Máy chủ chạy được bản này trên bàn mặc định của game.':
    'The server can run this version on the game’s default board.',
  'Credit mỗi lần gợi ý bằng bản này.':
    'Credits per suggestion with this version.',
  'Bot chạy ở `realtime` khi quản trị viên đã mở cho game đó; `standard` và `deep` chưa mở. Lần gọi bot đầu sau một lúc nghỉ có thêm thời gian khởi động.':
    'A bot runs for `realtime` once an administrator has opened it for that game; `standard` and `deep` are not open yet. The first bot call after an idle period also includes warm-up time.',
  'Phiên bản bot đã chạy; `null` khi gợi ý ngẫu nhiên.':
    'Version of the bot that ran; `null` for a random suggestion.',
  'Ghế tới lượt; `null` khi ván đã xong.':
    'Seat to move; `null` once the game is over.',
  '`board` và `vars` như State ở ADR 0002, để vẽ bàn.':
    '`board` and `vars` as in State in ADR 0002, for drawing the board.',
  'Lưu lại để khôi phục ván sau khi phiên hết hạn.':
    'Keep it to restore the game after the session expires.',
  'Phần lượt tìm kiếm dành cho nước này.':
    'Share of search visits spent on this move.',
  'Điểm kỳ vọng ước lượng, không phải xác suất thắng.':
    'Estimated expected score, not a win probability.',
  'Tạo phiên được hay chưa.':
    'Whether a session can be created yet.',
  'Chỉ có khi `supported` là `false`.':
    'Present only when `supported` is `false`.',
  'Bốn ký tự cuối của khoá.':
    'Last four characters of the key.',
  'Mốc Unix tính bằng mili giây.':
    'Unix time in milliseconds.',
  '`Authorization: Bearer <khoá>`. Không nhận khoá qua query hay body; cookie đăng nhập không có tác dụng ở `/api/v1`.':
    '`Authorization: Bearer <key>`. Keys are not accepted in the query or body; the sign-in cookie has no effect on `/api/v1`.',
  'Phiên đăng nhập trên web. Khoá API không quản lý được khoá API.':
    'Sign-in session on the web. An API key cannot manage API keys.',
  'Số lần gọi cho phép trong ngày (tính theo giờ UTC), chung cho mọi khoá của tài khoản.':
    'Calls allowed per day (UTC), shared by all keys of the account.',
  'Số lần gọi còn lại trong ngày.':
    'Calls left today.',
  'Số giây tới 0 giờ UTC, lúc hạn mức được tính lại.':
    'Seconds until 00:00 UTC, when the quota resets.',
  'Số giây nên chờ trước khi gọi lại.':
    'Seconds to wait before calling again.',
  'Đổi tên khoá':
    'Rename a key',
  'Chỉ đổi tên; khoá vẫn dùng được như trước.':
    'Changes the name only; the key keeps working.',
  'Khoá sau khi đổi tên.':
    'The key after renaming.',
  'Mức dùng của tôi':
    'My usage',
  'Hạn mức tính theo ngày UTC, chung cho mọi khoá. Máy chủ giữ bộ đếm của vài ngày gần nhất.':
    'Quotas are per UTC day and shared by all keys. The server keeps counters for the last few days.',
  'Hạn mức và mức đã dùng.':
    'Quotas and usage.',
  'Mốc 0 giờ UTC kế tiếp (mili giây).':
    'The next 00:00 UTC (milliseconds).',
  'Hôm nay đứng đầu; ngày không dùng có số 0.':
    'Today comes first; unused days are zero.',
  'Credit đã dùng.':
    'Credits used.',
  'Phiên ván API còn hạn của tôi':
    'My active API game sessions',
  'Phiên còn hạn, mới tạo đứng đầu.':
    'Active sessions, newest first.',
  'Xoá phiên ván':
    'Delete a game session',
  'Lần gọi `/api/v1` gần nhất (mili giây), ghi không dày hơn mỗi phút; `null` nếu chưa dùng.':
    'Latest `/api/v1` call (milliseconds), written at most once a minute; `null` if never used.',
};
