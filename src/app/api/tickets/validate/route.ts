import { NextResponse } from "next/server";
import { z } from "zod";
import { validateTicket } from "@/lib/store";

export async function POST(req: Request) {
  const parsed = z.object({ token: z.string().min(8).max(300) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Kode tiket tidak valid" }, { status: 422 });
  const { result, ticket } = await validateTicket(parsed.data.token);
  return NextResponse.json({ result, ticket: ticket ? { title: ticket.title, category: ticket.category, checkedInAt: ticket.checkedInAt } : null });
}
