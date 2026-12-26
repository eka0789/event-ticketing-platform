import { NextResponse, type NextRequest } from "next/server";
import { sanitizeRedirectPath } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";

function trustedOrigin(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      /* fallback to request origin */
    }
  }
  return new URL(request.url).origin;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const origin = trustedOrigin(request);
  const code = searchParams.get("code");
  const next = sanitizeRedirectPath(searchParams.get("next"));

  if (!code) {
    return NextResponse.redirect(`${origin}/supabase-demo?auth_error=missing_code`);
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return NextResponse.redirect(`${origin}/supabase-demo?auth_error=callback_failed`);
    }
    return NextResponse.redirect(`${origin}${next}`);
  } catch {
    return NextResponse.redirect(`${origin}/supabase-demo?auth_error=callback_failed`);
  }
}
