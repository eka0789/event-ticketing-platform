import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, getDb } from "../src/lib/db";
import { AuthError, signIn, signOut, signUp, userForSessionToken } from "../src/lib/auth";
import { canCheckinEvent, checkinEventsFor, getMemberships, hasOrgPerm, isPlatformAdmin, orgPermissions } from "../src/lib/rbac";
import { assignEventStaff, OrgError, removeStaff, upsertStaff } from "../src/lib/orgs";
import { eventIdFor } from "../src/lib/seed";
import { PASSWORD } from "./helpers";

const JTS = eventIdFor("jakarta-tech-summit-2026");
const NMF = eventIdFor("nusantara-music-fest");
const WS = eventIdFor("workshop-nextjs-masterclass");

beforeEach(() => {
  freshDb();
});

describe("authentication", () => {
  it("signs up, normalizes email, stores only a scrypt hash and creates a working session", () => {
    const result = signUp({ email: "  New.User@Example.com ", name: "New User", password: PASSWORD });
    expect(result.user.email).toBe("new.user@example.com");
    expect(result.token.length).toBeGreaterThan(20);
    expect(userForSessionToken(result.token)?.id).toBe(result.user.id);
    const row = getDb().get<{ password_hash: string }>("select password_hash from users where id = ?", result.user.id)!;
    expect(row.password_hash.startsWith("scrypt$")).toBe(true);
    expect(row.password_hash).not.toContain(PASSWORD);
  });

  it("rejects duplicate emails and weak passwords", () => {
    signUp({ email: "dup@example.com", name: "First", password: PASSWORD });
    expect(() => signUp({ email: "DUP@example.com", name: "Second", password: PASSWORD })).toThrow(AuthError);
    expect(() => signUp({ email: "weak@example.com", name: "Weak", password: "short" })).toThrow(/minimal 8/);
    expect(() => signUp({ email: "weak2@example.com", name: "Weak", password: "onlyletters" })).toThrow(/huruf dan angka/);
  });

  it("signs in seeded accounts with the right password and rejects wrong ones", () => {
    const customer = signIn({ email: "customer@ruang.local", password: "Customer#2026" });
    expect(customer.user.email).toBe("customer@ruang.local");
    expect(() => signIn({ email: "customer@ruang.local", password: "wrong-pass-1" })).toThrow(AuthError);
    expect(() => signIn({ email: "nobody@ruang.local", password: "Customer#2026" })).toThrow(AuthError);
    const admin = signIn({ email: "admin@ruang.local", password: "Admin#2026" });
    expect(isPlatformAdmin(getDb(), admin.user.id)).toBe(true);
  });

  it("invalidates a session on sign out", () => {
    const result = signUp({ email: "logout@example.com", name: "Logout User", password: PASSWORD });
    expect(userForSessionToken(result.token)).not.toBeNull();
    signOut(result.token);
    expect(userForSessionToken(result.token)).toBeNull();
  });

  it("expires stale sessions", () => {
    const result = signUp({ email: "expired@example.com", name: "Expired User", password: PASSWORD });
    getDb().run("update sessions set expires_at = ? where user_id = ?", "2000-01-01T00:00:00.000Z", result.user.id);
    expect(userForSessionToken(result.token)).toBeNull();
  });

  it("signing up as organizer creates a tenant owned by the new user", () => {
    const result = signUp({ email: "boss@example.com", name: "Boss Organizer", password: PASSWORD, organizer: true });
    const memberships = getMemberships(getDb(), result.user.id);
    expect(memberships).toHaveLength(1);
    expect(memberships[0].role).toBe("owner");
    expect(memberships[0].orgName).toContain("Boss Organizer");
  });
});

describe("RBAC and tenant isolation", () => {
  it("gives platform admins every tenant permission and denies unrelated customers", () => {
    const db = getDb();
    const admin = signIn({ email: "admin@ruang.local", password: "Admin#2026" }).user;
    const customer = signIn({ email: "customer@ruang.local", password: "Customer#2026" }).user;
    expect(orgPermissions(db, admin.id, "org-nusalive")?.has("team.manage")).toBe(true);
    expect(orgPermissions(db, customer.id, "org-aktifkoding")).toBeNull();
    expect(hasOrgPerm(db, customer.id, "org-aktifkoding", "events.manage")).toBe(false);
  });

  it("scopes owners to their own organization", () => {
    const db = getDb();
    const owner = signIn({ email: "owner@ruang.local", password: "Owner#2026" }).user;
    expect(hasOrgPerm(db, owner.id, "org-aktifkoding", "finance.manage")).toBe(true);
    expect(hasOrgPerm(db, owner.id, "org-nusalive", "events.manage")).toBe(false);
    expect(orgPermissions(db, owner.id, "org-runid")).toBeNull();
  });

  it("gives staff only explicitly granted permissions", () => {
    const db = getDb();
    const staff = signIn({ email: "staff@ruang.local", password: "Staff#2026" }).user;
    expect(hasOrgPerm(db, staff.id, "org-aktifkoding", "attendees.read")).toBe(true);
    expect(hasOrgPerm(db, staff.id, "org-aktifkoding", "finance.read")).toBe(false);
    expect(hasOrgPerm(db, staff.id, "org-aktifkoding", "team.manage")).toBe(false);
    const customer = signIn({ email: "customer@ruang.local", password: "Customer#2026" }).user;
    upsertStaff({ orgId: "org-aktifkoding", actorUserId: signIn({ email: "owner@ruang.local", password: "Owner#2026" }).user.id, email: customer.email, permissions: ["checkin.validate", "not.a.real.permission"] });
    const perms = [...(orgPermissions(db, customer.id, "org-aktifkoding") ?? [])];
    expect(perms).toEqual(["checkin.validate"]);
  });

  it("forbids an owner from managing staff or events in another tenant", () => {
    const db = getDb();
    const owner = signIn({ email: "owner@ruang.local", password: "Owner#2026" }).user;
    const staff = signIn({ email: "staff@ruang.local", password: "Staff#2026" }).user;
    expect(() => upsertStaff({ orgId: "org-nusalive", actorUserId: owner.id, email: staff.email, permissions: ["events.manage"] })).toThrow(OrgError);
    expect(() => assignEventStaff({ eventId: NMF, actorUserId: owner.id, email: staff.email })).toThrow(OrgError);
    expect(() => removeStaff({ orgId: "org-nusalive", actorUserId: owner.id, userId: staff.id })).toThrow(OrgError);
    expect(db.get("select 1 as x from org_members where org_id = 'org-nusalive' and user_id = ?", staff.id)).toBeUndefined();
  });

  it("scopes check-in authorization to assigned events", () => {
    const db = getDb();
    const staff = signIn({ email: "staff@ruang.local", password: "Staff#2026" }).user;
    const owner = signIn({ email: "owner@ruang.local", password: "Owner#2026" }).user;
    const customer = signIn({ email: "customer@ruang.local", password: "Customer#2026" }).user;
    expect(canCheckinEvent(db, staff.id, JTS)).toBe(true);
    expect(canCheckinEvent(db, staff.id, NMF)).toBe(false);
    expect(canCheckinEvent(db, owner.id, JTS)).toBe(true);
    expect(canCheckinEvent(db, owner.id, NMF)).toBe(false);
    expect(canCheckinEvent(db, customer.id, JTS)).toBe(false);
    expect(checkinEventsFor(db, staff.id).map((e) => e.id)).toEqual([JTS, WS]);
    expect(checkinEventsFor(db, customer.id)).toEqual([]);
  });

  it("grants event-scoped check-in without granting tenant permissions", () => {
    const db = getDb();
    const owner = signIn({ email: "owner@ruang.local", password: "Owner#2026" }).user;
    const helper = signUp({ email: "helper@example.com", name: "Scanner Helper", password: PASSWORD }).user;
    assignEventStaff({ eventId: WS, actorUserId: owner.id, email: "helper@example.com" });
    expect(canCheckinEvent(db, helper.id, WS)).toBe(true);
    expect(canCheckinEvent(db, helper.id, JTS)).toBe(false);
    expect(orgPermissions(db, helper.id, "org-aktifkoding")).toBeNull();
    expect(checkinEventsFor(db, helper.id).map((e) => e.id)).toEqual([WS]);
  });

  it("removes staff access when the owner removes them", () => {
    const db = getDb();
    const owner = signIn({ email: "owner@ruang.local", password: "Owner#2026" }).user;
    const staff = signIn({ email: "staff@ruang.local", password: "Staff#2026" }).user;
    removeStaff({ orgId: "org-aktifkoding", actorUserId: owner.id, userId: staff.id });
    expect(orgPermissions(db, staff.id, "org-aktifkoding")).toBeNull();
    expect(canCheckinEvent(db, staff.id, JTS)).toBe(false);
  });
});
