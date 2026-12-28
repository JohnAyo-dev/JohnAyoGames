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

function generatedPassword(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return "Jag!" + Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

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

  if (origin && !originAllowed) return reply(403, { error: "Origin not allowed." });
  if (request.method === "OPTIONS") return new Response("ok", { headers: responseHeaders });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." });

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const passwordPepper = Deno.env.get("PASSWORD_PEPPER") || "";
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
  if (callerError || !caller || caller.status !== "active") {
    return reply(403, { error: "An active account is required." });
  }

  try {
    const body = await request.json();
    const action = typeof body?.action === "string" ? body.action : "";

    // Every active account may change its own password. Other account actions
    // remain restricted to an active administrator.
    if (action === "change_own_password") {
      const newPassword = typeof body?.password === "string" ? body.password : "";
      if (newPassword.length < 8 || newPassword.length > 1024) {
        return reply(400, { error: "Password must be at least 8 characters." });
      }
      const { error: pwError } = await admin.auth.admin.updateUserById(caller.id, {
        password: `${newPassword}${passwordPepper}`
      });
      if (pwError) throw new Error(pwError.message);
      const { error: flagError } = await admin
        .from("profiles")
        .update({ must_change_password: false })
        .eq("id", caller.id);
      if (flagError) throw new Error(flagError.message);
      return reply(200, { success: true });
    }

    if (caller.role !== "admin") return reply(403, { error: "Administrator access required." });

    if (action === "create") {
      return reply(403, { error: "Season 01 accounts are fixed to the official roster. New accounts cannot be created." });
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

      const { error: flagError } = await admin
        .from("profiles")
        .update({ must_change_password: true })
        .eq("id", targetId);
      if (flagError) throw new Error(flagError.message);
      const { error: pwError } = await admin.auth.admin.updateUserById(targetId, { password: `${newPassword}${passwordPepper}` });
      if (pwError) throw new Error(pwError.message);
      return reply(200, {
        success: true,
        ...(typeof body?.password === "string" ? {} : { temporary_password: newPassword })
      });
    }

    return reply(400, { error: "Unsupported action." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Administration failed.";
    console.error("admin-players error:", message);
    return reply(400, { error: message });
  }
});
