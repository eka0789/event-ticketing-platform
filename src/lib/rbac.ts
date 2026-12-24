import { randomUUID } from "crypto";
import type { AppDb } from "./db";
import { getDb, nowIso } from "./db";

export type SessionUser = { id: string; email: string; name: string; isPlatformAdmin: boolean };

export type Membership = {
  orgId: string;
  orgName: string;
  orgSlug: string;
  role: "owner" | "staff";
  permissions: string[];
  feeBps: number;
};

export function parsePermissions(raw: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(raw ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string") : [];
  } catch {
    return [];
  }
}

export function isPlatformAdmin(db: AppDb, userId: string): boolean {
  const row = db.get<{ is_platform_admin: number }>("select is_platform_admin from users where id = ?", userId);
  return row?.is_platform_admin === 1;
}

export function getMemberships(db: AppDb, userId: string): Membership[] {
  const rows = db.all<{ org_id: string; org_name: string; org_slug: string; role: "owner" | "staff"; permissions: string; fee_bps: number; status: string }>(
    `select m.org_id, o.name as org_name, o.slug as org_slug, m.role, m.permissions, o.fee_bps, o.status
       from org_members m join organizations o on o.id = m.org_id
      where m.user_id = ? order by o.name`,
    userId,
  );
  return rows.map((r) => ({
    orgId: r.org_id,
    orgName: r.org_name,
    orgSlug: r.org_slug,
    role: r.role,
    permissions: parsePermissions(r.permissions),
    feeBps: r.fee_bps,
  }));
}

export function getMembership(db: AppDb, userId: string, orgId: string): Membership | null {
  return getMemberships(db, userId).find((m) => m.orgId === orgId) ?? null;
}

/** Effective tenant permissions. null = no relationship with that organization at all. */
export function orgPermissions(db: AppDb, userId: string, orgId: string): Set<string> | null {
  if (isPlatformAdmin(db, userId)) {
    return new Set(["events.manage", "catalog.manage", "attendees.read", "reports.read", "finance.read", "finance.manage", "checkin.validate", "team.manage"]);
  }
  const m = getMembership(db, userId, orgId);
  if (!m) return null;
  if (m.role === "owner") {
    return new Set(["events.manage", "catalog.manage", "attendees.read", "reports.read", "finance.read", "finance.manage", "checkin.validate", "team.manage"]);
  }
  return new Set(m.permissions);
}

export function hasOrgPerm(db: AppDb, userId: string, orgId: string, perm: string): boolean {
  return orgPermissions(db, userId, orgId)?.has(perm) ?? false;
}

export function orgOfEvent(db: AppDb, eventId: string): string | null {
  return db.get<{ org_id: string }>("select org_id from events where id = ?", eventId)?.org_id ?? null;
}

/** Event-scoped check-in authorization: platform admin, org owner, org staff with checkin.validate,
 *  or an explicit event_staff assignment. Never inferred from the client. */
export function canCheckinEvent(db: AppDb, userId: string, eventId: string): boolean {
  const orgId = orgOfEvent(db, eventId);
  if (!orgId) return false;
  if (hasOrgPerm(db, userId, orgId, "checkin.validate")) return true;
  const assigned = db.get<{ permissions: string }>("select permissions from event_staff where event_id = ? and user_id = ?", eventId, userId);
  return !!assigned && parsePermissions(assigned.permissions).includes("checkin.validate");
}

export function checkinEventsFor(db: AppDb, userId: string): { id: string; title: string; slug: string }[] {
  return db.all<{ id: string; title: string; slug: string }>(
    `select distinct e.id, e.title, e.slug
       from events e
       left join org_members m on m.org_id = e.org_id and m.user_id = ?
       left join event_staff s on s.event_id = e.id and s.user_id = ?
       left join users u on u.id = ? and u.is_platform_admin = 1
      where u.id is not null
         or m.role = 'owner'
         or (m.role = 'staff' and exists (select 1 from json_each(m.permissions) jp where jp.value = 'checkin.validate'))
         or (s.user_id is not null and exists (select 1 from json_each(s.permissions) js where js.value = 'checkin.validate'))
      order by e.title`,
    userId, userId, userId,
  );
}

export function isOrgOwnerOrAdmin(db: AppDb, userId: string, orgId: string): boolean {
  return isPlatformAdmin(db, userId) || getMembership(db, userId, orgId)?.role === "owner";
}

export function audit(db: AppDb, entry: { actorUserId?: string | null; actorRole?: string | null; action: string; targetType: string; targetId: string; meta?: Record<string, unknown> }) {
  db.run(
    "insert into audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, meta, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)",
    randomUUID(), entry.actorUserId ?? null, entry.actorRole ?? "system", entry.action, entry.targetType, entry.targetId, JSON.stringify(entry.meta ?? {}), nowIso(),
  );
}

export function enqueueOutbox(db: AppDb, topic: string, payload: Record<string, unknown>) {
  db.run("insert into outbox (id, topic, payload, status, attempts, created_at) values (?, ?, ?, 'pending', 0, ?)", randomUUID(), topic, JSON.stringify(payload), nowIso());
}

export const dbNow = () => getDb();
