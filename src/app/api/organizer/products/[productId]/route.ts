import { NextResponse } from "next/server";
import { z } from "zod";
import { CatalogError, updateProduct } from "@/lib/catalog";
import { getDb } from "@/lib/db";
import { hasOrgPerm } from "@/lib/rbac";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const Schema = z.object({
  name: z.string().min(2).max(160).optional(),
  category: z.string().max(60).optional(),
  price: z.number().int().min(0).max(1_000_000_000).optional(),
  stock: z.number().int().min(0).max(1_000_000).optional(),
  emoji: z.string().max(16).optional(),
  description: z.string().max(1000).optional(),
  active: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ productId: string }> },
) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");

  const { productId } = await context.params;
  if (!productId || productId.length > 80) return apiError(422, "INVALID_INPUT", "ID produk tidak valid");

  const db = getDb();
  const prod = db.get<{ id: string; org_id: string }>("select id, org_id from products where id = ?", productId);
  if (!prod) return apiError(404, "NOT_FOUND", "Produk tidak ditemukan");
  if (!hasOrgPerm(db, user.id, prod.org_id, "catalog.manage")) {
    return apiError(403, "FORBIDDEN", "Anda tidak memiliki izin mengelola merchandise di organisasi ini");
  }

  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data pembaruan produk tidak valid");

  try {
    const product = updateProduct(productId, prod.org_id, user.id, parsed.data, db);
    return NextResponse.json({ product });
  } catch (err) {
    if (err instanceof CatalogError) return apiError(422, "INVALID_PRODUCT", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal memperbarui produk");
  }
}
