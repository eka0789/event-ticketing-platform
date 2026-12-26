import type { AppDb } from "./db";
import { getDb } from "./db";
import { audit, isPlatformAdmin } from "./rbac";

export class AdminError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export type OrganizationAdminView = {
  id: string;
  name: string;
  slug: string;
  feeBps: number;
  status: "active" | "suspended";
  createdAt: string;
};

export type CouponView = {
  code: string;
  kind: "percent" | "fixed";
  value: number;
  maxDiscount: number | null;
  active: boolean;
  maxRedemptions: number | null;
  redemptions: number;
  expiresAt: string | null;
};

export function updateOrganization(
  db: AppDb,
  adminUserId: string,
  input: { orgId: string; status?: "active" | "suspended"; feeBps?: number },
): OrganizationAdminView {
  if (!isPlatformAdmin(db, adminUserId)) {
    throw new AdminError("Hanya admin platform yang dapat mengubah pengaturan organisasi", 403);
  }
  const existing = db.get<{ id: string; name: string; slug: string; fee_bps: number; status: "active" | "suspended"; created_at: string }>(
    "select id, name, slug, fee_bps, status, created_at from organizations where id = ?",
    input.orgId,
  );
  if (!existing) throw new AdminError("Organisasi tidak ditemukan", 404);

  const nextStatus = input.status ?? existing.status;
  if (nextStatus !== "active" && nextStatus !== "suspended") {
    throw new AdminError("Status organisasi harus active atau suspended", 422);
  }
  const nextFeeBps = input.feeBps ?? existing.fee_bps;
  if (!Number.isInteger(nextFeeBps) || nextFeeBps < 0 || nextFeeBps > 3000) {
    throw new AdminError("Komisi platform (feeBps) harus bilangan bulat 0 sampai 3000 (0%-30%)", 422);
  }

  return db.tx(() => {
    db.run(
      "update organizations set status = ?, fee_bps = ? where id = ?",
      nextStatus,
      nextFeeBps,
      existing.id,
    );
    audit(db, {
      actorUserId: adminUserId,
      actorRole: "platform_admin",
      action: "organization.updated",
      targetType: "organization",
      targetId: existing.id,
      meta: { fromStatus: existing.status, status: nextStatus, fromFeeBps: existing.fee_bps, feeBps: nextFeeBps },
    });
    return {
      id: existing.id,
      name: existing.name,
      slug: existing.slug,
      feeBps: nextFeeBps,
      status: nextStatus,
      createdAt: existing.created_at,
    };
  });
}

type CouponRow = {
  code: string;
  kind: "percent" | "fixed";
  value: number;
  max_discount: number | null;
  active: number;
  max_redemptions: number | null;
  redemptions: number;
  expires_at: string | null;
};

function rowToCoupon(r: CouponRow): CouponView {
  return {
    code: r.code,
    kind: r.kind,
    value: r.value,
    maxDiscount: r.max_discount,
    active: r.active === 1,
    maxRedemptions: r.max_redemptions,
    redemptions: r.redemptions,
    expiresAt: r.expires_at,
  };
}

export function listCoupons(db: AppDb = getDb()): CouponView[] {
  return db.all<CouponRow>("select * from coupons order by active desc, code asc").map(rowToCoupon);
}

export function createCoupon(
  db: AppDb,
  adminUserId: string,
  input: {
    code: string;
    kind: "percent" | "fixed";
    value: number;
    maxDiscount?: number | null;
    maxRedemptions?: number | null;
    expiresAt?: string | null;
  },
): CouponView {
  if (!isPlatformAdmin(db, adminUserId)) {
    throw new AdminError("Hanya admin platform yang dapat membuat kupon", 403);
  }
  const code = (input.code ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,24}$/.test(code)) {
    throw new AdminError("Kode kupon harus 3-24 karakter huruf kapital, angka, _ atau -", 422);
  }
  if (input.kind === "percent") {
    if (!Number.isInteger(input.value) || input.value < 1 || input.value > 100) {
      throw new AdminError("Nilai kupon persen harus 1 sampai 100", 422);
    }
  } else if (input.kind === "fixed") {
    if (!Number.isInteger(input.value) || input.value < 1000 || input.value > 100_000_000) {
      throw new AdminError("Nilai kupon nominal harus Rp1.000 sampai Rp100.000.000", 422);
    }
  } else {
    throw new AdminError("Jenis kupon harus percent atau fixed", 422);
  }
  const maxDiscount = input.maxDiscount ?? null;
  if (maxDiscount !== null && (!Number.isInteger(maxDiscount) || maxDiscount < 1)) {
    throw new AdminError("Batas diskon maksimal tidak valid", 422);
  }
  const maxRedemptions = input.maxRedemptions ?? null;
  if (maxRedemptions !== null && (!Number.isInteger(maxRedemptions) || maxRedemptions < 1)) {
    throw new AdminError("Batas pemakaian kupon tidak valid", 422);
  }
  const expiresAt = input.expiresAt?.trim() || null;
  if (expiresAt && Number.isNaN(Date.parse(expiresAt))) {
    throw new AdminError("Tanggal kedaluwarsa kupon tidak valid", 422);
  }

  return db.tx(() => {
    if (db.get("select 1 as x from coupons where code = ?", code)) {
      throw new AdminError(`Kode kupon ${code} sudah ada`, 409);
    }
    db.run(
      "insert into coupons (code, kind, value, max_discount, active, max_redemptions, redemptions, expires_at) values (?, ?, ?, ?, 1, ?, 0, ?)",
      code,
      input.kind,
      input.value,
      maxDiscount,
      maxRedemptions,
      expiresAt,
    );
    audit(db, {
      actorUserId: adminUserId,
      actorRole: "platform_admin",
      action: "coupon.created",
      targetType: "coupon",
      targetId: code,
      meta: { kind: input.kind, value: input.value, maxDiscount, maxRedemptions, expiresAt },
    });
    return rowToCoupon(db.get<CouponRow>("select * from coupons where code = ?", code)!);
  });
}

export function updateCoupon(
  db: AppDb,
  adminUserId: string,
  input: { code: string; active: boolean },
): CouponView {
  if (!isPlatformAdmin(db, adminUserId)) {
    throw new AdminError("Hanya admin platform yang dapat mengubah kupon", 403);
  }
  const code = (input.code ?? "").trim().toUpperCase();
  const existing = db.get<CouponRow>("select * from coupons where code = ?", code);
  if (!existing) throw new AdminError("Kupon tidak ditemukan", 404);
  return db.tx(() => {
    db.run("update coupons set active = ? where code = ?", input.active ? 1 : 0, code);
    audit(db, {
      actorUserId: adminUserId,
      actorRole: "platform_admin",
      action: "coupon.updated",
      targetType: "coupon",
      targetId: code,
      meta: { active: input.active },
    });
    return rowToCoupon(db.get<CouponRow>("select * from coupons where code = ?", code)!);
  });
}
