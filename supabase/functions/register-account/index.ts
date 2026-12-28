import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://johnayogames.vercel.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173"
]);

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  const responseHeaders = {
    "Access-Control-Allow-Origin": (origin && (allowedOrigins.has(origin) || /^https:\/\/([a-z0-9-]+\.)?vercel\.app$/i.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin))) ? origin : "https://johnayogames.vercel.app",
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

  const originAllowed = origin && (allowedOrigins.has(origin) || /^https:\/\/([a-z0-9-]+\.)?vercel\.app$/i.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin));
  if (origin && !originAllowed) return reply(403, { error: "Origin not allowed." });
  if (request.method === "OPTIONS") return new Response("ok", { headers: responseHeaders });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." });

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!projectUrl || !serviceRoleKey) {
    console.error("Registration function is missing its Supabase runtime configuration.");
    return reply(503, { error: "Registration is temporarily unavailable. Please try again later." });
  }

  try {
    const body = await request.json();
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const username = typeof body?.username === "string" ? body.username.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";

    if (!name || name.length > 120) return reply(400, { error: "Please enter your name." });
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
      return reply(400, { error: "Username must be 3-20 letters, numbers or underscores." });
    }
    if (username.toLowerCase() === "admin") {
      return reply(400, { error: "That username is reserved." });
    }
    if (password.length < 8 || password.length > 1024) {
      return reply(400, { error: "Password must be at least 8 characters." });
    }

    const admin = createClient(projectUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    const { count: playerCount } = await admin.from("profiles")
      .select("id", { count: "exact", head: true }).eq("role", "player");
    if ((playerCount ?? 0) >= 24) {
      return reply(409, { error: "Registration is closed: the 24-player cap has been reached." });
    }

    const { data: existing } = await admin.from("profiles")
      .select("id").eq("username", username).maybeSingle();
    if (existing) return reply(409, { error: "That username is already taken." });

    const email = `${username.toLowerCase()}@players.johnayogames.local`;
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: name, username }
    });
    if (createError || !created.user) {
      const msg = createError?.message || "Could not create player account.";
      if (msg.toLowerCase().includes("already") || msg.toLowerCase().includes("exists")) {
        return reply(409, { error: "That username is already taken." });
      }
      throw new Error(msg);
    }

    const { error: profileError } = await admin.from("profiles").insert({
      id: created.user.id,
      display_name: name,
      full_name: name,
      username,
      age_range: "18-24",
      country: "",
      whatsapp_number: "",
      primary_device: "Smartphone",
      timezone: "Africa/Lagos",
      role: "player",
      is_active: true
    });
    if (profileError) {
      await admin.auth.admin.deleteUser(created.user.id);
      if (profileError.message.includes("duplicate key") && profileError.message.includes("username")) {
        return reply(409, { error: "That username is already taken." });
      }
      throw new Error(profileError.message || "Could not complete registration.");
    }

    return reply(200, { success: true, user_id: created.user.id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Registration failed.";
    console.error("register-account error:", message);
    return reply(400, { error: message });
  }
});
