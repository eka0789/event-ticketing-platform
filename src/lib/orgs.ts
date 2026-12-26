import { randomUUID } from "crypto";
import type { AppDb } from "./db";
import { getDb, nowIso } from "./db";
import { ALL_PERMISSIONS, type Permission } from "./permissions";
import { audit, isPlatformAdmin, isOrgOwnerOrAdmin, parsePermissions } from "./rbac";

export class OrgError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export type OrgMemberView = { userId: string; email: string; name: string; role: "owner" | "staff"; permissions: string[]; createdAt: string };

export function listOrgMembers(db: AppDb, orgId: string): OrgMemberView[] {
  return db.all<{ user_id: string; email: string; name: string; role: "owner" | "staff"; permissions: string; created_at: string }>(
    `select m.user_id, u.email, u.name, m.role, m.permissions, m.created_at
       from org_members m join users u on u.id = m.user_id where m.org_id = ? order by m.role, u.name`, orgId,
  ).map((r) => ({ userId: r.user_id, email: r.email, name: r.name, role: r.role, permissions: parsePermissions(r.permissions), createdAt: r.created_at }));
}

const VALID_PERMS = new Set<string>(ALL_PERMISSIONS);

function cleanPermissions(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const list = [...new Set(input.filter((p): p is string => typeof p === "string" && VALID_PERMS.has(p)))];
  return list;
}

/** Owner/admin adds an existing user to the organization as staff with an explicit permission set.
 *  Owners always have the full tenant permission set; staff never gain permissions implicitly. */
export function upsertStaff(input: { orgId: string; actorUserId: string; email: string; permissions: unknown }, db: AppDb = getDb()): OrgMemberView {
  if (!isOrgOwnerOrAdmin(db, input.actorUserId, input.orgId)) throw new OrgError("Hanya owner organisasi yang dapat mengelola staff", 403);
  const email = (input.email ?? "").trim().toLowerCase();
  const user = db.get<{ id: string; email: string; name: string }>("select id, email, name from users where email = ?", email);
  if (!user) throw new OrgError("Pengguna dengan email itu belum terdaftar. Minta mereka mendaftar dulu.", 404);
  const perms = cleanPermissions(input.permissions);
  const existing = db.get<{ role: string }>("select role from org_members where org_id = ? and user_id = ?", input.orgId, user.id);
  if (existing?.role === "owner") throw new OrgError("Pemilik organisasi tidak bisa diubah menjadi staff", 409);
  return db.tx(() => {
    const now = nowIso();
    if (existing) db.run("update org_members set permissions = ? where org_id = ? and user_id = ?", JSON.stringify(perms), input.orgId, user.id);
    else db.run("insert into org_members (org_id, user_id, role, permissions, created_at) values (?, ?, 'staff', ?, ?)", input.orgId, user.id, JSON.stringify(perms), now);
    audit(db, { actorUserId: input.actorUserId, actorRole: isPlatformAdmin(db, input.actorUserId) ? "platform_admin" : "owner", action: existing ? "org_staff.updated" : "org_staff.added", targetType: "organization", targetId: input.orgId, meta: { userId: user.id, permissions: perms } });
    return { userId: user.id, email: user.email, name: user.name, role: "staff", permissions: perms, createdAt: now };
  });
}

export function removeStaff(input: { orgId: string; actorUserId: string; userId: string }, db: AppDb = getDb()): void {
  if (!isOrgOwnerOrAdmin(db, input.actorUserId, input.orgId)) throw new OrgError("Hanya owner organisasi yang dapat mengelola staff", 403);
  const target = db.get<{ role: string }>("select role from org_members where org_id = ? and user_id = ?", input.orgId, input.userId);
  if (!target) throw new OrgError("Staff tidak ditemukan", 404);
  if (target.role === "owner") throw new OrgError("Owner tidak bisa dihapus dari organisasi", 409);
  db.tx(() => {
    db.run("delete from org_members where org_id = ? and user_id = ?", input.orgId, input.userId);
    db.run("delete from event_staff where user_id = ? and event_id in (select id from events where org_id = ?)", input.userId, input.orgId);
    audit(db, { actorUserId: input.actorUserId, actorRole: "owner", action: "org_staff.removed", targetType: "organization", targetId: input.orgId, meta: { userId: input.userId } });
  });
}

export type EventStaffView = { eventId: string; eventTitle: string; userId: string; email: string; name: string; permissions: string[]; createdAt: string };

export function listEventStaff(db: AppDb, orgId: string): EventStaffView[] {
  return db.all<{ event_id: string; event_title: string; user_id: string; email: string; name: string; permissions: string; created_at: string }>(
    `select s.event_id, e.title as event_title, s.user_id, u.email, u.name, s.permissions, s.created_at
       from event_staff s
       join events e on e.id = s.event_id
       join users u on u.id = s.user_id
      where e.org_id = ?
      order by e.title, u.name`,
    orgId,
  ).map((r) => ({
    eventId: r.event_id,
    eventTitle: r.event_title,
    userId: r.user_id,
    email: r.email,
    name: r.name,
    permissions: parsePermissions(r.permissions),
    createdAt: r.created_at,
  }));
}

/** Assign a registered user as check-in staff for one event (event-scoped, no tenant-wide access). */
export function assignEventStaff(input: { eventId: string; actorUserId: string; email: string }, db: AppDb = getDb()): { eventId: string; userId: string } {
  const ev = db.get<{ id: string; org_id: string }>("select id, org_id from events where id = ?", input.eventId);
  if (!ev) throw new OrgError("Event tidak ditemukan", 404);
  if (!isOrgOwnerOrAdmin(db, input.actorUserId, ev.org_id)) throw new OrgError("Hanya owner organisasi yang dapat menugaskan staff event", 403);
  const user = db.get<{ id: string }>("select id from users where email = ?", (input.email ?? "").trim().toLowerCase());
  if (!user) throw new OrgError("Pengguna dengan email itu belum terdaftar", 404);
  db.tx(() => {
    const now = nowIso();
    db.run("insert into event_staff (event_id, user_id, permissions, created_at) values (?, ?, ?, ?) on conflict(event_id, user_id) do update set permissions = excluded.permissions", ev.id, user.id, JSON.stringify(["checkin.validate"]), now);
    audit(db, { actorUserId: input.actorUserId, actorRole: "owner", action: "event_staff.assigned", targetType: "event", targetId: ev.id, meta: { userId: user.id } });
  });
  return { eventId: ev.id, userId: user.id };
}

export function removeEventStaff(input: { eventId: string; actorUserId: string; userId: string }, db: AppDb = getDb()): void {
  const ev = db.get<{ id: string; org_id: string }>("select id, org_id from events where id = ?", input.eventId);
  if (!ev) throw new OrgError("Event tidak ditemukan", 404);
  if (!isOrgOwnerOrAdmin(db, input.actorUserId, ev.org_id)) throw new OrgError("Hanya owner organisasi yang dapat menghapus staff event", 403);
  db.tx(() => {
    const r = db.run("delete from event_staff where event_id = ? and user_id = ?", ev.id, input.userId);
    if (r.changes === 0) throw new OrgError("Penugasan staff event tidak ditemukan", 404);
    audit(db, { actorUserId: input.actorUserId, actorRole: isPlatformAdmin(db, input.actorUserId) ? "platform_admin" : "owner", action: "event_staff.removed", targetType: "event", targetId: ev.id, meta: { userId: input.userId } });
  });
}

export function randomOrgId() {
  return `org-${randomUUID()}`;
}

export type { Permission };
