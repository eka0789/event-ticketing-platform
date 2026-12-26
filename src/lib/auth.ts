import { createHash, randomBytes, randomUUID } from "crypto";
import type { AppDb } from "./db";
import { getDb, nowIso } from "./db";
import { hashPassword, verifyPassword, passwordProblem } from "./password";
import { audit, isPlatformAdmin, type SessionUser } from "./rbac";

export const SESSION_COOKIE = "ruang_session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export class AuthError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const hashSessionToken = (token: string) => createHash("sha256").update(token).digest("hex");
const normalizeEmail = (email: string) => email.trim().toLowerCase();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DUMMY_PASSWORD_HASH = hashPassword("dummy-password-placeholder");

export function validateCredentials(email: string, name: string, password: string) {
  if (!EMAIL_RE.test(email)) throw new AuthError("Format email tidak valid", 422);
  if (name.trim().length < 2) throw new AuthError("Nama minimal 2 karakter", 422);
  const problem = passwordProblem(password);
  if (problem) throw new AuthError(problem, 422);
}

function createSession(db: AppDb, userId: string): { token: string; expiresAt: string } {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  db.run("insert into sessions (token_hash, user_id, expires_at, created_at) values (?, ?, ?, ?)", hashSessionToken(token), userId, expiresAt, nowIso());
  return { token, expiresAt };
}

function rowToUser(row: { id: string; email: string; name: string; is_platform_admin: number }): SessionUser {
  return { id: row.id, email: row.email, name: row.name, isPlatformAdmin: row.is_platform_admin === 1 };
}

function uniqueOrgSlug(db: AppDb, base: string): string {
  const clean = base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "organizer";
  let slug = clean;
  while (db.get("select 1 as x from organizations where slug = ?", slug)) slug = `${clean}-${randomBytes(2).toString("hex")}`;
  return slug;
}

/** Register a customer, or an organizer with a fresh tenant they own. */
export function signUp(input: { email: string; name: string; password: string; organizer?: boolean }): { user: SessionUser; token: string; expiresAt: string } {
  const db = getDb();
  const email = normalizeEmail(input.email);
  const name = input.name.trim();
  validateCredentials(email, name, input.password);
  return db.tx(() => {
    if (db.get("select 1 as x from users where email = ?", email)) throw new AuthError("Email sudah terdaftar", 409);
    const userId = `usr-${randomUUID()}`;
    const now = nowIso();
    db.run("insert into users (id, email, name, password_hash, is_platform_admin, created_at) values (?, ?, ?, ?, 0, ?)", userId, email, name, hashPassword(input.password), now);
    if (input.organizer) {
      const orgId = `org-${randomUUID()}`;
      const orgName = `${name} Organizer`;
      db.run("insert into organizations (id, slug, name, status, fee_bps, created_at) values (?, ?, ?, 'active', 500, ?)", orgId, uniqueOrgSlug(db, name), orgName, now);
      db.run("insert into org_members (org_id, user_id, role, permissions, created_at) values (?, ?, 'owner', '[]', ?)", orgId, userId, now);
      audit(db, { actorUserId: userId, actorRole: "owner", action: "organization.created", targetType: "organization", targetId: orgId });
    }
    audit(db, { actorUserId: userId, actorRole: "customer", action: "auth.signed_up", targetType: "user", targetId: userId, meta: { organizer: !!input.organizer } });
    const session = createSession(db, userId);
    return { user: { id: userId, email, name, isPlatformAdmin: false }, token: session.token, expiresAt: session.expiresAt };
  });
}

export function signIn(input: { email: string; password: string }): { user: SessionUser; token: string; expiresAt: string } {
  const db = getDb();
  const email = normalizeEmail(input.email ?? "");
  const row = db.get<{ id: string; email: string; name: string; password_hash: string; is_platform_admin: number }>(
    "select id, email, name, password_hash, is_platform_admin from users where email = ?", email,
  );
  // Always run a hash comparison to keep timing similar for unknown emails.
  const stored = row?.password_hash ?? DUMMY_PASSWORD_HASH;
  const ok = verifyPassword(input.password ?? "", stored);
  if (!row || !ok) throw new AuthError("Email atau kata sandi salah", 401);
  const session = createSession(db, row.id);
  audit(db, { actorUserId: row.id, actorRole: row.is_platform_admin ? "platform_admin" : "customer", action: "auth.signed_in", targetType: "user", targetId: row.id });
  return { user: rowToUser(row), token: session.token, expiresAt: session.expiresAt };
}

export function signOut(token: string | undefined | null) {
  if (!token) return;
  getDb().run("delete from sessions where token_hash = ?", hashSessionToken(token));
}

export function userForSessionToken(token: string | undefined | null): SessionUser | null {
  if (!token) return null;
  const db = getDb();
  const row = db.get<{ id: string; email: string; name: string; is_platform_admin: number; expires_at: string }>(
    `select u.id, u.email, u.name, u.is_platform_admin, s.expires_at
       from sessions s join users u on u.id = s.user_id where s.token_hash = ?`, hashSessionToken(token),
  );
  if (!row) return null;
  if (row.expires_at <= nowIso()) {
    db.run("delete from sessions where token_hash = ?", hashSessionToken(token));
    return null;
  }
  return rowToUser(row);
}

export function userById(db: AppDb, id: string): SessionUser | null {
  const row = db.get<{ id: string; email: string; name: string; is_platform_admin: number }>("select id, email, name, is_platform_admin from users where id = ?", id);
  return row ? rowToUser(row) : null;
}

export function primaryRole(db: AppDb, user: SessionUser): string {
  if (isPlatformAdmin(db, user.id)) return "platform_admin";
  return "customer";
}
