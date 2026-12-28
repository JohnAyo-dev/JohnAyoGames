import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://johnayogames.vercel.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  "http://localhost:4177",
  "http://127.0.0.1:4177",
  "http://localhost:4178",
  "http://127.0.0.1:4178"
]);

const projectVercelOrigin = /^https:\/\/johnayogames(-[a-z0-9-]+)?-johnayookeyode-9425s-projects\.vercel\.app$/i;
const localOrigin = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

function isAllowedOrigin(origin: string | null): origin is string {
  return Boolean(
    origin && (allowedOrigins.has(origin) || projectVercelOrigin.test(origin) || localOrigin.test(origin))
  );
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  const originAllowed = isAllowedOrigin(origin);
  const responseHeaders = {
    "Access-Control-Allow-Origin": originAllowed ? origin : "https://johnayogames.vercel.app",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  };
  const reply = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...responseHeaders, "Content-Type": "application/json" }
    });
  const invalidCredentials = () => reply(401, {
    error: "We couldn't verify those details. Check your name, username and password, then try again."
  });

  if (origin && !originAllowed) return reply(403, { error: "Origin not allowed." });
  if (request.method === "OPTIONS") return new Response("ok", { headers: responseHeaders });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." });

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const passwordPepper = Deno.env.get("PASSWORD_PEPPER") || "";
  const publishableKey = request.headers.get("apikey");
  if (!projectUrl || !serviceRoleKey || !publishableKey) {
    console.error("Login function is missing its Supabase runtime configuration.");
    return reply(503, { error: "Sign-in is temporarily unavailable. Please try again later." });
  }

  try {
    const body = await request.json();
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const username = typeof body?.username === "string" ? body.username.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!name || name.length > 120 || !/^[A-Za-z0-9_.?¿]{2,30}$/.test(username) || !password || password.length > 1024) {
      return invalidCredentials();
    }

    const admin = createClient(projectUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
    // ILIKE treats '_' and '%' as pattern operators. Escape them so official
    // roster usernames are matched literally while remaining case-insensitive.
    const escapedUsername = username.replace(/[\\%_]/g, "\\$&");
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("id,username,full_name,display_name,role,player_id,status,must_change_password")
      .ilike("username", escapedUsername)
      .maybeSingle();

    const savedName = String(profile?.full_name || profile?.display_name || "").trim();
    if (
      profileError ||
      !profile ||
      profile.status !== "active" ||
      savedName.toLocaleLowerCase() !== name.toLocaleLowerCase()
    ) {
      return invalidCredentials();
    }

    const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(profile.id);
    const email = authUser?.user?.email;
    if (authUserError || !email) return invalidCredentials();

    const authResponse = await fetch(`${projectUrl.replace(/\/$/, "")}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": publishableKey
      },
      body: JSON.stringify({ email, password: `${password}${passwordPepper}` })
    });
    if (!authResponse.ok) return invalidCredentials();

    const session = await authResponse.json();
    if (typeof session?.access_token !== "string" || typeof session?.refresh_token !== "string") {
      return invalidCredentials();
    }

    return reply(200, {
      session,
      profile: {
        role: profile.role,
        player_id: profile.player_id,
        status: profile.status,
        must_change_password: Boolean(profile.must_change_password),
        full_name: savedName,
        username: profile.username
      }
    });
  } catch {
    return reply(400, { error: "Sign-in could not be completed. Please try again." });
  }
});
