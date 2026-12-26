import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const apiKey = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY");

  if (!supabaseUrl || !apiKey) {
    return jsonResponse(
      { ok: false, error: "Missing Supabase URL or API key configuration" },
      500
    );
  }

  const authHeader = req.headers.get("Authorization");
  const globalHeaders: Record<string, string> = {};
  if (authHeader) {
    globalHeaders.Authorization = authHeader;
  }

  const supabase = createClient(supabaseUrl, apiKey, {
    global: { headers: globalHeaders },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const [eventsResult, productsResult] = await Promise.all([
      supabase
        .from("events")
        .select("id", { count: "exact", head: true })
        .eq("status", "published"),
      supabase
        .from("products")
        .select("id", { count: "exact", head: true })
        .eq("active", true),
    ]);

    if (eventsResult.error) {
      return jsonResponse(
        { ok: false, error: "Failed to query events summary" },
        503
      );
    }

    if (productsResult.error) {
      return jsonResponse(
        { ok: false, error: "Failed to query products summary" },
        503
      );
    }

    let authenticated = false;
    let userId: string | null = null;
    if (authHeader) {
      const { data: userData } = await supabase.auth.getUser();
      if (userData.user) {
        authenticated = true;
        userId = userData.user.id;
      }
    }

    return jsonResponse({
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
      { ok: false, error: "Unexpected error while computing event summary" },
      500
    );
  }
});
