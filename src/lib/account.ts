import { createHash } from "crypto";
import type { AppDb } from "./db";
import { getDb, nowIso } from "./db";
import { hashPassword, passwordProblem, verifyPassword } from "./password";
import { audit, type SessionUser } from "./rbac";

export class AccountError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export type SessionSummaryView = {
  id: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
};

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function updateAccountProfile(
  db: AppDb,
  userId: string,
  input: { name: string },
): SessionUser {
  const name = (input.name ?? "").trim();
  if (name.length < 2 || name.length > 120) {
    throw new AccountError("Nama minimal 2 karakter dan maksimal 120 karakter", 422);
  }
  return db.tx(() => {
    const existing = db.get<{ id: string; email: string; name: string; is_platform_admin: number }>(
      "select id, email, name, is_platform_admin from users where id = ?",
      userId,
    );
    if (!existing) throw new AccountError("Pengguna tidak ditemukan", 404);
    db.run("update users set name = ? where id = ?", name, userId);
    audit(db, {
      actorUserId: userId,
      actorRole: existing.is_platform_admin === 1 ? "platform_admin" : "customer",
      action: "account.profile_updated",
      targetType: "user",
      targetId: userId,
      meta: { fromName: existing.name, name },
    });
    return {
      id: existing.id,
      email: existing.email,
      name,
      isPlatformAdmin: existing.is_platform_admin === 1,
    };
  });
}

export function changeAccountPassword(
  db: AppDb,
  userId: string,
  input: { currentPassword: string; newPassword: string; currentToken?: string | null },
): { revokedSessions: number } {
  const problem = passwordProblem(input.newPassword ?? "");
  if (problem) throw new AccountError(problem, 422);
  if ((input.currentPassword ?? "") === (input.newPassword ?? "")) {
    throw new AccountError("Kata sandi baru harus berbeda dari kata sandi saat ini", 422);
  }

  return db.tx(() => {
    const row = db.get<{ id: string; password_hash: string; is_platform_admin: number }>(
      "select id, password_hash, is_platform_admin from users where id = ?",
      userId,
    );
    if (!row) throw new AccountError("Pengguna tidak ditemukan", 404);
    if (!verifyPassword(input.currentPassword ?? "", row.password_hash)) {
      throw new AccountError("Kata sandi saat ini salah", 401);
    }

    db.run("update users set password_hash = ? where id = ?", hashPassword(input.newPassword), userId);

    let revokedSessions = 0;
    if (input.currentToken) {
      const keepHash = hashToken(input.currentToken);
      revokedSessions = db.run(
        "delete from sessions where user_id = ? and token_hash <> ?",
        userId,
        keepHash,
      ).changes;
    } else {
      revokedSessions = db.run("delete from sessions where user_id = ?", userId).changes;
    }

    audit(db, {
      actorUserId: userId,
      actorRole: row.is_platform_admin === 1 ? "platform_admin" : "customer",
      action: "account.password_changed",
      targetType: "user",
      targetId: userId,
      meta: { revokedSessions },
    });
    return { revokedSessions };
  });
}

export function listAccountSessions(
  db: AppDb = getDb(),
  userId: string,
  currentToken?: string | null,
): SessionSummaryView[] {
  const now = nowIso();
  db.run("delete from sessions where user_id = ? and expires_at <= ?", userId, now);
  const currentHash = currentToken ? hashToken(currentToken) : null;
  const rows = db.all<{ token_hash: string; created_at: string; expires_at: string }>(
    "select token_hash, created_at, expires_at from sessions where user_id = ? order by created_at desc",
    userId,
  );
  return rows.map((r) => ({
    id: r.token_hash.slice(0, 12),
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    isCurrent: currentHash !== null && r.token_hash === currentHash,
  }));
}

export function revokeOtherAccountSessions(
  db: AppDb,
  userId: string,
  currentToken?: string | null,
): { revoked: number } {
  return db.tx(() => {
    const res = currentToken
      ? db.run("delete from sessions where user_id = ? and token_hash <> ?", userId, hashToken(currentToken))
      : db.run("delete from sessions where user_id = ?", userId);
    audit(db, {
      actorUserId: userId,
      actorRole: "customer",
      action: "account.sessions_revoked",
      targetType: "user",
      targetId: userId,
      meta: { revoked: res.changes },
    });
    return { revoked: res.changes };
  });
}
