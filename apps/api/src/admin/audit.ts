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

/** Như `auditStmt` nhưng chỉ ghi khi `exists` (câu SELECT hằng, tham số qua `?`) còn trả về dòng. */
export function auditIfStmt(
  db: D1Database,
  admin: { userId: string; email: string },
  action: string,
  target: { type: string; id: string },
  details: unknown,
  now: number,
  exists: { sql: string; binds: unknown[] },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO game_master_admin_audit (admin_user_id, admin_email, action, target_type, target_id, details, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (${exists.sql})`,
    )
    .bind(admin.userId, admin.email, action, target.type, target.id, JSON.stringify(details), now, ...exists.binds);
}
