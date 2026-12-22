import type { Clock, Random } from "../ports";
import { randomToken } from "../../crypto";

/** `Clock` và `Random` bằng Web API chuẩn, dùng được trên mọi nền tảng. */
export const webClock: Clock = { now: () => Date.now() };

export const webRandom: Random = {
  token: randomToken,
  below(n) {
    if (n <= 1) return 0;
    // Bỏ phần dư để phân bố đều.
    const limit = 2 ** 32 - (2 ** 32 % n);
    const buffer = new Uint32Array(1);
    do crypto.getRandomValues(buffer);
    while (buffer[0]! >= limit);
    return buffer[0]! % n;
  },
};
