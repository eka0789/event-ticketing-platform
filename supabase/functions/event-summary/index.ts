import { createClient } from "npm:@supabase/supabase-js@2";

function buildCorsHeaders(req: Request): Record<string, string> {
  const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN")?.trim();
  const reqOrigin = req.headers.get("Origin")?.trim();
  const origin = allowedOrigin
    ? reqOrigin === allowedOrigin
      ? allowedOrigin
      : allowedOrigin
    : "*";

  const headers: Record<string, string> = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };
  if (allowedOrigin) {
    headers.Vary = "Origin";
  }
  return headers;
}

function jsonResponse(
  req: Request,
  body: Record<string, unknown>,
  status = 200
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(req),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: buildCorsHeaders(req) });
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return jsonResponse(req, { ok: false, error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim();
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")?.trim();

  if (!supabaseUrl || !anonKey) {
    return jsonResponse(
      req,
      { ok: false, error: "Function environment is not configured" },
      500
    );
  }

  // Always construct the catalog client with the server's anon key; never trust caller apikey.
  const anonClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const [eventsResult, productsResult] = await Promise.all([
      anonClient
        .from("events")
        .select("id", { count: "exact", head: true })
        .eq("status", "published"),
      anonClient
        .from("products")
        .select("id", { count: "exact", head: true })
        .eq("active", true),
    ]);

    if (eventsResult.error || productsResult.error) {
      return jsonResponse(
        req,
        { ok: false, error: "Catalog summary temporarily unavailable" },
        503
      );
    }

    let authenticated = false;
    let userId: string | null = null;
    const authHeader = req.headers.get("Authorization")?.trim();
    if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
      const token = authHeader.slice(7).trim();
      if (token) {
        const { data: userData, error: authErr } = await anonClient.auth.getUser(token);
        if (!authErr && userData.user) {
          authenticated = true;
          userId = userData.user.id;
        }
      }
    }

    return jsonResponse(req, {
      ok: true,
      service: "event-summary",
      publishedEventsCount: eventsResult.count ?? 0,
      activeProductsCount: productsResult.count ?? 0,
      authenticated,
      userId,
      timestamp: new Date().toISOString(),
    });
  } catch {
    return jsonResponse(
      req,
      { ok: false, error: "Unexpected error while computing event summary" },
      500
    );
  }
});
