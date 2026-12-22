import { describe, expect, it } from "vitest";
import { MAX_REQUEST_BODY_BYTES } from "../src/limits";
import { ORIGIN, makeApp } from "./helpers";

describe("giới hạn body", () => {
  it("từ chối body vượt trần chung bằng 413 too_large trước khi route đọc body", async () => {
    const { fetchApp } = makeApp();
    const res = await fetchApp("/api/games", {
      method: "POST",
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: "x".repeat(MAX_REQUEST_BODY_BYTES + 1),
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "too_large" } });
  });

  it("body nhỏ vẫn tới route (chưa đăng nhập → 401)", async () => {
    const { fetchApp } = makeApp();
    const res = await fetchApp("/api/games", {
      method: "POST",
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(401);
  });
});
