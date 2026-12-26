import { NextResponse } from "next/server";
import { z } from "zod";
import { CatalogError, createProduct } from "@/lib/catalog";
import { getDb } from "@/lib/db";
import { hasOrgPerm } from "@/lib/rbac";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const Schema = z.object({
  orgId: z.string().min(1).max(80),
  name: z.string().min(2).max(160),
  category: z.string().max(60).optional(),
  price: z.number().int().min(0).max(1_000_000_000),
  stock: z.number().int().min(0).max(1_000_000),
  emoji: z.string().max(16).optional(),
  description: z.string().max(1000).optional(),
});

export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");

  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data produk tidak valid");
  if (!hasOrgPerm(getDb(), user.id, parsed.data.orgId, "catalog.manage")) {
    return apiError(403, "FORBIDDEN", "Anda tidak memiliki izin mengelola merchandise di organisasi ini");
  }

  try {
    const product = createProduct(parsed.data.orgId, user.id, {
      name: parsed.data.name,
      category: parsed.data.category,
      price: parsed.data.price,
      stock: parsed.data.stock,
      emoji: parsed.data.emoji,
      description: parsed.data.description,
    });
    return NextResponse.json({ product }, { status: 201 });
  } catch (err) {
    if (err instanceof CatalogError) return apiError(422, "INVALID_PRODUCT", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal membuat produk");
  }
}
