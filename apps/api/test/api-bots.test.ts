import { describe, expect, it } from "vitest";
import { apiBots, ApiBotConfigSchema, defaultApiBotConfig, runnableBot } from "../src/admin/apiBotConfig";

describe("bot của API", () => {
  it("chỉ bot đủ nhẹ mới chạy được, và chỉ trên bàn không lớn hơn bàn đã đo", () => {
    expect(runnableBot("kalah", "11.1", 14)).toMatchObject({ bot: "guided:100" });
    expect(runnableBot("kalah", "11.3", 14)).toBeNull();
    expect(runnableBot("kalah", "11.1", 10_000)).toBeNull();
    expect(runnableBot("mnk", "9.1", 9)).toBeNull();
    expect(apiBots("ludo")).toEqual([]);
  });

  it("cấu hình chỉ nhận bản chạy được; mặc định tắt hết", () => {
    expect(ApiBotConfigSchema.safeParse(defaultApiBotConfig()).success).toBe(true);
    expect(ApiBotConfigSchema.safeParse({ games: { kalah: { realtime: "11.1" } } }).success).toBe(true);
    for (const games of [{ kalah: { realtime: "11.3" } }, { ludo: { realtime: "9.1" } }, { kalah: { deep: "11.1" } }]) {
      expect(ApiBotConfigSchema.safeParse({ games }).success).toBe(false);
    }
  });
});
