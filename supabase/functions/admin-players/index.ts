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

const usernamePattern = /^[A-Za-z0-9_]{3,20}$/;

function generatedPassword(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return "Jag!" + Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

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
  const publishableKey = request.headers.get("apikey");
  const authHeader = request.headers.get("authorization") || "";
  const accessToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  if (!projectUrl || !serviceRoleKey || !publishableKey || !accessToken) {
    return reply(503, { error: "Administration is temporarily unavailable." });
  }

  const userClient = createClient(projectUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: authResult, error: authError } = await userClient.auth.getUser(accessToken);
  if (authError || !authResult.user) return reply(401, { error: "Sign in required." });

  const admin = createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: caller, error: callerError } = await admin
    .from("profiles")
    .select("id,role,status")
    .eq("id", authResult.user.id)
    .maybeSingle();
  if (callerError || !caller || caller.role !== "admin" || caller.status !== "active") {
    return reply(403, { error: "Administrator access required." });
  }

  try {
    const body = await request.json();
    const action = typeof body?.action === "string" ? body.action : "";

    if (action === "create") {
      const fullName = typeof body?.full_name === "string" ? body.full_name.trim() : "";
      const username = typeof body?.username === "string" ? body.username.trim() : "";
      const requestedPassword = typeof body?.password === "string" ? body.password : "";

      if (!fullName || fullName.length > 120) return reply(400, { error: "Enter a valid full name." });
      if (!usernamePattern.test(username)) {
        return reply(400, { error: "Username must be 3-20 letters, numbers or underscores." });
      }
      if (requestedPassword && (requestedPassword.length < 8 || requestedPassword.length > 1024)) {
        return reply(400, { error: "Password must be at least 8 characters." });
      }

      const { data: existing } = await admin
        .from("profiles")
        .select("id")
        .eq("username", username)
        .maybeSingle();
      if (existing) return reply(409, { error: "That username is already taken." });

      const email = `${username.toLowerCase()}@players.johnayogames.local`;
      const password = requestedPassword || generatedPassword();
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, username }
      });
      if (createError || !created.user) {
        const message = createError?.message || "Could not create player account.";
        if (message.toLowerCase().includes("already") || message.toLowerCase().includes("exists")) {
          return reply(409, { error: "That username is already taken." });
        }
        throw new Error(message);
      }

      const { error: profileError } = await admin.from("profiles").insert({
        id: created.user.id,
        display_name: fullName,
        full_name: fullName,
        username,
        role: "player",
        status: "active",
        must_change_password: true,
        country: "",
        age_range: "18-24",
        whatsapp_number: "",
        primary_device: "Smartphone",
        timezone: "Africa/Lagos"
      });
      if (profileError) {
        await admin.auth.admin.deleteUser(created.user.id);
        if (profileError.message.includes("duplicate key") && profileError.message.includes("username")) {
          return reply(409, { error: "That username is already taken." });
        }
        throw new Error(profileError.message || "Could not create player profile.");
      }

      const { data: profile } = await admin
        .from("profiles")
        .select("id,player_id,full_name,username,role,status,must_change_password")
        .eq("id", created.user.id)
        .single();

      return reply(200, { success: true, player: profile });
    }

    if (action === "set_status") {
      const targetId = typeof body?.player_id === "string" ? body.player_id : "";
      const status = typeof body?.status === "string" ? body.status : "";
      if (!targetId || !["active", "pending", "suspended"].includes(status)) {
        return reply(400, { error: "Provide a player and a valid status." });
      }
      if (targetId === caller.id) return reply(400, { error: "You cannot change your own status." });

      const { data: target, error: findError } = await admin
        .from("profiles")
        .select("id,role")
        .eq("id", targetId)
        .maybeSingle();
      if (findError || !target) return reply(404, { error: "Player not found." });
      if (target.role === "admin") return reply(403, { error: "Administrator accounts cannot be suspended." });

      const { error: updateError } = await admin
        .from("profiles")
        .update({ status })
        .eq("id", targetId);
      if (updateError) throw new Error(updateError.message);
      return reply(200, { success: true });
    }

    if (action === "reset_password") {
      const targetId = typeof body?.player_id === "string" ? body.player_id : "";
      const newPassword = typeof body?.password === "string" ? body.password : generatedPassword();
      if (!targetId) return reply(400, { error: "Provide a player." });
      if (newPassword.length < 8 || newPassword.length > 1024) {
        return reply(400, { error: "Password must be at least 8 characters." });
      }

      const { data: target, error: findError } = await admin
        .from("profiles")
        .select("id,role")
        .eq("id", targetId)
        .maybeSingle();
      if (findError || !target) return reply(404, { error: "Player not found." });
      if (target.role === "admin" && targetId !== caller.id) {
        return reply(403, { error: "Only an administrator can reset another administrator's password." });
      }

      const { error: pwError } = await admin.auth.admin.updateUserById(targetId, { password: newPassword });
      if (pwError) throw new Error(pwError.message);
      const { error: flagError } = await admin
        .from("profiles")
        .update({ must_change_password: true })
        .eq("id", targetId);
      if (flagError) throw new Error(flagError.message);
      return reply(200, { success: true });
    }

    return reply(400, { error: "Unsupported action." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Administration failed.";
    console.error("admin-players error:", message);
    return reply(400, { error: message });
  }
});
