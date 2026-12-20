import { describe, expect, it } from "vitest";
import { normalizeDisplayName, normalizeHandle, safeNextPath, suggestHandle } from "../src/account";

describe("chuẩn hoá tài khoản", () => {
  it("tên hiển thị: gộp khoảng trắng, bỏ ký tự điều khiển, giới hạn 40 ký tự", () => {
    expect(normalizeDisplayName("  Nguyễn\u0000  An\u202e ")).toBe("Nguyễn An");
    expect(() => normalizeDisplayName("")).toThrow();
    expect(() => normalizeDisplayName(42)).toThrow();
    expect(normalizeDisplayName("ă".repeat(40))).toHaveLength(40);
    expect(() => normalizeDisplayName("ă".repeat(41))).toThrow();
  });

  it("handle: chữ thường, bỏ @, rỗng là không đặt, chặn tên dành riêng", () => {
    expect(normalizeHandle("@Kokoro_01")).toBe("kokoro_01");
    expect(normalizeHandle("")).toBeNull();
    expect(normalizeHandle(null)).toBeNull();
    expect(() => normalizeHandle("ab")).toThrow();
    expect(() => normalizeHandle("có dấu")).toThrow();
    expect(() => normalizeHandle("a".repeat(21))).toThrow();
    expect(() => normalizeHandle("Admin")).toThrow();
  });

  it("gợi ý handle từ email hoặc tên tiếng Việt", () => {
    expect(suggestHandle("X", "le.thi-hoa@x.com")).toBe("le_thi_hoa");
    expect(suggestHandle("Đặng Văn Đức", null)).toBe("dang_van_duc");
    expect(suggestHandle("An", null)).toBe("nguoichoi_an");
    expect(suggestHandle("★", null)).toBe("nguoichoi");
    expect(suggestHandle("admin", null)).toBe("nguoichoi_admin");
    for (const h of [suggestHandle("Một cái tên rất rất dài của người chơi", null), suggestHandle("a", "b@c")]) {
      expect(() => normalizeHandle(h)).not.toThrow();
    }
  });

  it("next chỉ nhận đường dẫn tương đối cùng origin", () => {
    expect(safeNextPath("/play?game=ludo")).toBe("/play?game=ludo");
    expect(safeNextPath("/en/play?game=ludo")).toBe("/en/play?game=ludo");
    for (const bad of ["//evil.com", "https://evil.com", "/\\evil.com", "play", "/api/me", "/login?x", "/en/login?x", "/a\nb", null, ""]) {
      expect(safeNextPath(bad)).toBeNull();
    }
  });
});
