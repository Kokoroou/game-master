/**
 * Bật/tắt tính năng trên giao diện. Tính năng tắt thì không hiện lối vào nào, mã vẫn giữ để bật lại bằng cách đổi
 * thành `true` (API ở `apps/api` không đổi).
 */
export const FEATURES: { readonly online: boolean; readonly ranking: boolean } = {
  /** Chơi với người trực tuyến: thẻ chế độ trên /play, `?mode=online`, link mời `?match=`. */
  online: false,
  /** Điểm xếp hạng: cột và dòng xếp hạng trong trang quản trị. */
  ranking: false,
};
