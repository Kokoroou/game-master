import { useSyncExternalStore } from 'react';

/** Đủ chỗ cho ba cột (chọn game, xem trước, cấu hình). Cùng ngưỡng với `setup.css`. */
const WIDE = '(min-width: 64rem)';

function subscribe(onChange: () => void) {
  const m = matchMedia(WIDE);
  m.addEventListener('change', onChange);
  return () => m.removeEventListener('change', onChange);
}

export function useWide(): boolean {
  return useSyncExternalStore(subscribe, () => matchMedia(WIDE).matches, () => false);
}
