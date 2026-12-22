import { env } from "cloudflare:workers";
import { cloudflarePorts } from "../../src/v1/adapters/cloudflare";
import { clearDb, insertUser } from "../helpers";
import { contractSuite } from "./contract";

contractSuite("workerd, D1", async (clock) => {
  await clearDb();
  for (const id of ["alice", "bob"]) await insertUser(id);
  return {
    ports: cloudflarePorts(env.DB, clock),
    async addKey(userId, keyHash) {
      await env.DB.prepare("INSERT INTO game_master_api_keys (id, user_id, key_hash, hint, name, created_at) VALUES (?, ?, ?, '', '', 0)")
        .bind(crypto.randomUUID(), userId, keyHash)
        .run();
    },
    async lock(userId) {
      await env.DB.prepare("INSERT INTO game_master_user_bans (user_id, created_at) VALUES (?, 0)").bind(userId).run();
    },
    async setUsage(userId, day, calls, credits) {
      await env.DB.prepare("INSERT OR REPLACE INTO game_master_api_usage (user_id, day, calls, credits) VALUES (?, ?, ?, ?)")
        .bind(userId, day, calls, credits)
        .run();
    },
  };
});
