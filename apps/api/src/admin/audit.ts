/** Câu lệnh ghi nhật ký hành động admin (bảng `admin_audit`, chỉ ghi thêm). */
export function auditStmt(
  db: D1Database,
  admin: { userId: string; email: string },
  action: string,
  target: { type: string; id: string } | null,
  details: unknown,
  now: number,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO game_master_admin_audit (admin_user_id, admin_email, action, target_type, target_id, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(admin.userId, admin.email, action, target?.type ?? null, target?.id ?? null, details === undefined ? null : JSON.stringify(details), now);
}
