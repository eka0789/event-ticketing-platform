import { randomUUID } from "crypto";
import type { AppDb } from "./db";
import { EVENTS, PRODUCTS, COUPONS } from "./data";
import { hashPassword } from "./password";

/** Contributors of the demo catalog. Each ticket type / product belongs to exactly one org. */
export const SEED_ORGS = [
  { id: "org-aktifkoding", slug: "aktifkoding", name: "AktifKoding Events", fee_bps: 500 },
  { id: "org-nusalive", slug: "nusalive", name: "NusaLive", fee_bps: 500 },
  { id: "org-runid", slug: "runid", name: "RunID", fee_bps: 500 },
  { id: "org-rasa", slug: "rasa-events", name: "Rasa Events", fee_bps: 500 },
  { id: "org-nomad", slug: "nomad-collective", name: "Nomad Collective", fee_bps: 500 },
] as const;

const EVENT_ORG: Record<string, string> = {
  "jakarta-tech-summit-2026": "org-aktifkoding",
  "workshop-nextjs-masterclass": "org-aktifkoding",
  "nusantara-music-fest": "org-nusalive",
  "jakarta-food-festival": "org-rasa",
  "surabaya-marathon-2026": "org-runid",
  "bali-digital-nomad-meetup": "org-nomad",
};

const PRODUCT_ORG: Record<string, string> = {
  p1: "org-aktifkoding",
  p2: "org-aktifkoding",
  p3: "org-nusalive",
  p4: "org-aktifkoding",
  p5: "org-aktifkoding",
  p6: "org-runid",
};

export const eventIdFor = (slug: string) => `evt-${slug}`;

/** Demo accounts, seeded only outside production (or when RUANG_SEED_DEMO=1 explicitly). */
export const DEMO_USERS = [
  { email: "admin@ruang.local", name: "Admin Ruang", password: "Admin#2026", platformAdmin: true },
  { email: "owner@ruang.local", name: "Aktif Owner", password: "Owner#2026", platformAdmin: false },
  { email: "owner2@ruang.local", name: "RunID Owner", password: "Owner#2026", platformAdmin: false },
  { email: "staff@ruang.local", name: "Aktif Staff", password: "Staff#2026", platformAdmin: false },
  { email: "customer@ruang.local", name: "Rina Customer", password: "Customer#2026", platformAdmin: false },
] as const;

const STAFF_PERMS = ["events.manage", "catalog.manage", "attendees.read", "reports.read", "checkin.validate"];

export function seedDatabase(db: AppDb) {
  const demo = process.env.NODE_ENV !== "production" || process.env.RUANG_SEED_DEMO === "1";
  db.tx(() => {
    seedCatalog(db);
    if (demo) seedDemoUsers(db);
    else seedBootstrapAdmin(db);
  });
}

function seedCatalog(db: AppDb) {
  const now = new Date().toISOString();
  const orgCount = db.get<{ c: number }>("select count(*) as c from organizations")?.c ?? 0;
  if (orgCount > 0) return;

  for (const o of SEED_ORGS) {
    db.run("insert into organizations (id, slug, name, status, fee_bps, created_at) values (?, ?, ?, 'active', ?, ?)", o.id, o.slug, o.name, o.fee_bps, now);
  }

  for (const e of EVENTS) {
    db.run(
      `insert into events (id, org_id, slug, title, category, city, venue, starts_at, description, emoji, color, organizer_name, rating, attendees, status, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?)`,
      eventIdFor(e.slug), EVENT_ORG[e.slug] ?? "org-aktifkoding", e.slug, e.title, e.category, e.city, e.venue, e.date, e.desc, e.emoji, e.color, e.organizer, e.rating, e.attendees, now,
    );
    e.tickets.forEach((t, i) => {
      db.run(
        "insert into ticket_types (id, event_id, name, price, quota, sold, reserved, description, sort) values (?, ?, ?, ?, ?, ?, 0, ?, ?)",
        t.id, eventIdFor(e.slug), t.name, t.price, t.quota, t.sold, t.desc, i,
      );
    });
  }

  PRODUCTS.forEach((p, i) => {
    db.run(
      "insert into products (id, org_id, name, category, price, stock, reserved, emoji, description, active, sort) values (?, ?, ?, ?, ?, ?, 0, ?, ?, 1, ?)",
      p.id, PRODUCT_ORG[p.id] ?? "org-aktifkoding", p.name, p.category, p.price, p.stock, p.emoji, p.desc, i,
    );
  });

  for (const [code, c] of Object.entries(COUPONS)) {
    db.run("insert into coupons (code, kind, value, max_discount, active, max_redemptions) values (?, ?, ?, ?, 1, ?)", code, c.kind, c.value, c.maxDiscount ?? null, code === "HEMAT10" ? null : 500);
  }
}

function insertUser(db: AppDb, email: string, name: string, password: string, platformAdmin: boolean, now: string) {
  const id = `usr-${randomUUID()}`;
  db.run("insert into users (id, email, name, password_hash, is_platform_admin, created_at) values (?, ?, ?, ?, ?, ?)", id, email, name, hashPassword(password), platformAdmin ? 1 : 0, now);
  return id;
}

function seedDemoUsers(db: AppDb) {
  const userCount = db.get<{ c: number }>("select count(*) as c from users")?.c ?? 0;
  if (userCount > 0) return;
  const now = new Date().toISOString();
  const ids: Record<string, string> = {};
  for (const u of DEMO_USERS) ids[u.email] = insertUser(db, u.email, u.name, u.password, u.platformAdmin, now);

  db.run("insert into org_members (org_id, user_id, role, permissions, created_at) values (?, ?, 'owner', '[]', ?)", "org-aktifkoding", ids["owner@ruang.local"], now);
  db.run("insert into org_members (org_id, user_id, role, permissions, created_at) values (?, ?, 'owner', '[]', ?)", "org-runid", ids["owner2@ruang.local"], now);
  db.run("insert into org_members (org_id, user_id, role, permissions, created_at) values (?, ?, 'staff', ?, ?)", "org-aktifkoding", ids["staff@ruang.local"], JSON.stringify(STAFF_PERMS), now);
  db.run("insert into event_staff (event_id, user_id, permissions, created_at) values (?, ?, ?, ?)", eventIdFor("jakarta-tech-summit-2026"), ids["staff@ruang.local"], JSON.stringify(["checkin.validate"]), now);
}

/** Production first-run: create one platform admin from env, never a hard-coded password. */
function seedBootstrapAdmin(db: AppDb) {
  const userCount = db.get<{ c: number }>("select count(*) as c from users")?.c ?? 0;
  if (userCount > 0) return;
  const email = process.env.RUANG_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.RUANG_BOOTSTRAP_ADMIN_PASSWORD;
  if (!email || !password) return;
  insertUser(db, email, "Platform Admin", password, true, new Date().toISOString());
}
