import { z } from "zod";
import vi from "zod/v4/locales/vi.js";
import { TIERS } from "../ports";
import { V1Error } from "./errors";

// Thông báo lỗi tiếng Việt, chỉ cho API này (không đổi cấu hình zod toàn cục).
const { localeError } = vi();

const natural = z.number().int().min(0);
const params = z.record(z.string(), z.number().int());

const move = z.strictObject({ action: z.string().min(1).max(64), args: params.optional() });
const entry = z.strictObject({
  move: z.union([z.string().min(1).max(64), move], { error: "cần mã nước hoặc object Move" }),
  seat: natural.optional(),
});

const position = {
  revision: natural.default(0),
  ply: natural,
};
const moves = z.array(entry).max(512);

export const CreateSchema = z
  .strictObject({
    game: z.string().optional(),
    preset: z.string().optional(),
    params: params.optional(),
    players: z.number().int().min(1).optional(),
    transcript: z.string().max(65536).optional(),
  })
  .refine((b) => (b.game === undefined) !== (b.transcript === undefined), { error: "cần đúng một trong hai: game hoặc transcript" })
  .refine((b) => b.transcript === undefined || (b.preset ?? b.params ?? b.players) === undefined, {
    error: "transcript không đi kèm preset, params, players",
  });

export const MovesSchema = z.strictObject({ ...position, moves });
export const SuggestSchema = z.strictObject({
  ...position,
  moves,
  tier: z.enum(TIERS).optional(),
  bot: z.string().regex(/^\d{1,3}\.\d{1,3}$/, "phiên bản bot có dạng số.số").optional(),
  top: z.number().int().min(1).max(20).default(3),
}).refine((b) => b.tier === undefined || b.bot === undefined, { error: "chỉ gửi một trong hai: tier hoặc bot" });
export const RewindSchema = z.strictObject(position);

export type MoveEntry = z.infer<typeof entry>;

export async function readBody<S extends z.ZodType>(request: { text(): Promise<string> }, schema: S): Promise<z.infer<S>> {
  let body: unknown;
  const text = await request.text();
  try {
    body = JSON.parse(text);
  } catch {
    throw new V1Error(400, "invalid_json", "Body không phải JSON hợp lệ.");
  }
  const parsed = schema.safeParse(body, { error: localeError });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join(".");
    throw new V1Error(400, "invalid_request", `${path ? `${path}: ` : ""}${issue?.message ?? "sai định dạng"}`);
  }
  return parsed.data;
}
