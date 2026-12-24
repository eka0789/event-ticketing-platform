import { NextResponse } from "next/server";
export function GET() { return NextResponse.json({ status: "ok", service: "tiketku-pro", time: new Date().toISOString() }); }
