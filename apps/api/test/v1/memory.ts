/** Kho trong bộ nhớ: chạy `core` mà không có gì của Cloudflare. */
import type { KeyStore, Session, SessionStore, UsageStore } from "../../src/v1/ports";

export function memoryStores() {
  const rows = new Map<string, Session>();
  const usage = new Map<string, { calls: number; credits: number }>();
  const owners = new Map<string, { userId: string; locked: boolean; quota?: { calls?: number | null; credits?: number | null } }>();
  const live = (id: string, userId: string, now: number) => {
    const s = rows.get(id);
    return s && s.userId === userId && s.expiresAt > now ? s : null;
  };
  const day = (userId: string, d: number) => {
    const key = `${userId}:${d}`;
    if (!usage.has(key)) usage.set(key, { calls: 0, credits: 0 });
    return usage.get(key)!;
  };

  const sessions: SessionStore = {
    async create(s, max, now) {
      if ([...rows.values()].filter((r) => r.userId === s.userId && r.expiresAt > now).length >= max) return false;
      rows.set(s.id, structuredClone(s));
      return true;
    },
    get: async (id, userId, now) => structuredClone(live(id, userId, now)),
    list: async (userId, now) =>
      [...rows.values()]
        .filter((s) => live(s.id, userId, now))
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((s) => ({ ...s, ply: s.history.length })),
    async update(s, expected) {
      if (rows.get(s.id)?.version !== expected) return false;
      rows.set(s.id, structuredClone(s));
      return true;
    },
    async extend(id, _userId, expiresAt) {
      rows.get(id)!.expiresAt = expiresAt;
    },
    delete: async (id, userId, now) => live(id, userId, now) !== null && rows.delete(id),
    async purge(now) {
      const dead = [...rows.values()].filter((s) => s.expiresAt <= now);
      dead.forEach((s) => rows.delete(s.id));
      return dead.length;
    },
  };
  const keys: KeyStore = { findOwner: async (hash) => owners.get(hash) ?? null, markUsed: async () => {} };
  const usageStore: UsageStore = {
    async countCall(userId, d, limit) {
      const u = day(userId, d);
      if (u.calls >= limit) return null;
      u.calls++;
      return { ...u };
    },
    async chargeCredits(userId, d, amount, limit) {
      const u = day(userId, d);
      if (amount > 0 && u.credits + amount > limit) return null;
      return (u.credits = Math.max(0, u.credits + amount));
    },
    async purge(before) {
      const old = [...usage.keys()].filter((k) => Number(k.split(":")[1]) < before);
      old.forEach((k) => usage.delete(k));
      return old.length;
    },
  };
  return { sessions, keys, usage: usageStore, owners, day };
}
