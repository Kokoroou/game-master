/**
 * Nhật ký thay đổi của API tích hợp, hiện ở `/developers`.
 *
 * Cách thêm mục:
 * - Chỉ ghi thay đổi người tích hợp nhận thấy (endpoint, trường, mã lỗi, hạn mức); bỏ qua việc nội bộ.
 * - Đối chiếu `git log -- apps/api/src docs/api apps/api/migrations`; `date` là ngày của commit (YYYY-MM-DD).
 * - Mục mới đứng đầu; thay đổi cùng ngày gộp vào một mục. `vi` và `en` cùng số dòng, dòng sau dịch dòng trước,
 *   phần `mã` giống nhau.
 */
export interface ApiChange {
  date: string;
  vi: readonly string[];
  en: readonly string[];
}

export const API_CHANGELOG: readonly ApiChange[] = [
  {
    date: '2026-12-28',
    vi: [
      'Tier `realtime` chạy bot ở những game đã mở; phản hồi của `suggest` có thêm trường `bot`. Gợi ý bằng bot nhận tối đa 2 nước mới.',
      'Gọi đúng một bot bằng trường `bot` của `suggest`; xem các phiên bản ở `GET /api/v1/games/{id}/bots`.',
      'Bot chỉ được nạp khi cần: lần gọi đầu sau một lúc nghỉ có thể gồm thời gian khởi động, ngoài thời gian cam kết của tier.',
    ],
    en: [
      'The `realtime` tier runs a bot for the games where it is open; `suggest` responses have a new `bot` field. Bot suggestions take at most 2 new moves.',
      'Call one exact bot with the `bot` field of `suggest`; list versions with `GET /api/v1/games/{id}/bots`.',
      'Bots are loaded on demand: the first call after an idle period may include warm-up time on top of the tier’s committed time.',
    ],
  },
  {
    date: '2026-12-23',
    vi: [
      'Đổi tên khoá bằng `PATCH /api/me/api-keys/{id}`.',
      'Thông tin khoá có thêm `lastUsedAt`: lần gọi `/api/v1` gần nhất, ghi không dày hơn mỗi phút.',
      'Xem hạn mức và mức đã dùng những ngày gần đây bằng `GET /api/me/api-usage`.',
      'Xem và xoá phiên còn hạn bằng `GET /api/me/api-sessions` và `DELETE /api/me/api-sessions/{id}`.',
      'Các đường dẫn `/api/me/...` dùng phiên đăng nhập trên web, không dùng khoá API.',
      'Nới hạn mức: bàn tối đa 625 ô (trước là 400); số nước mới mỗi request là `4500 / (size + 55)`.',
      'Hạ trần: trên bàn từ 256 ô, `transcript` nhận tối đa `3500 / (size + 60)` nước (trước là `5000 / (size + 60)`).',
    ],
    en: [
      'Rename a key with `PATCH /api/me/api-keys/{id}`.',
      'Key details now include `lastUsedAt`: the latest `/api/v1` call, recorded at most once a minute.',
      'Read your limits and recent usage with `GET /api/me/api-usage`.',
      'List and delete live sessions with `GET /api/me/api-sessions` and `DELETE /api/me/api-sessions/{id}`.',
      'The `/api/me/...` paths use your web sign-in session, not an API key.',
      'Higher limits: boards of up to 625 cells (was 400); new moves per request are `4500 / (size + 55)`.',
      'Lower limit: on boards of 256 cells or more, a `transcript` takes up to `3500 / (size + 60)` moves (was `5000 / (size + 60)`).',
    ],
  },
  {
    date: '2026-12-22',
    vi: [
      'Mở API v1 theo phiên ván dưới `/api/v1`: xem danh mục game, tạo phiên, lấy nước hợp lệ, gửi nước đi, lùi và xoá phiên.',
      'Hỗ trợ game không có yếu tố ngẫu nhiên; gợi ý nước đi chỉ có mức `random`.',
      'Tạo, liệt kê và thu hồi khoá qua `/api/me/api-keys`, tối đa 5 khoá; sau đó có thêm trang `/account/api-keys`.',
      'Hạn mức mỗi tài khoản: 5.000 lần gọi và 1.000 credit mỗi ngày, tối đa 10 phiên.',
      'Số nước mỗi request giới hạn theo cỡ bàn; vượt quá trả `413` `too_large`.',
    ],
    en: [
      'API v1 opened under `/api/v1`, built around game sessions: list games, create a session, get legal moves, send moves, rewind and delete.',
      'Supports games with no chance; move suggestions offer the `random` tier only.',
      'Create, list and revoke keys through `/api/me/api-keys`, at most 5 keys; the `/account/api-keys` page followed.',
      'Limits per account: 5,000 calls and 1,000 credits a day, at most 10 sessions.',
      'Moves per request are capped by board size; going over returns `413` `too_large`.',
    ],
  },
];
