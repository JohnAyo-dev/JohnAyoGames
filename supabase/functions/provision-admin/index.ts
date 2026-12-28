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

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  const responseHeaders = {
    "Access-Control-Allow-Origin": (origin && (allowedOrigins.has(origin) || /^https:\/\/([a-z0-9-]+\.)?vercel\.app$/i.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin))) ? origin : "https://johnayogames.vercel.app",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-provisioning-secret",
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
  const provisioningSecret = Deno.env.get("PROVISIONING_SECRET");
  const initialPassword = Deno.env.get("ADMIN_INITIAL_PASSWORD");
  const adminEmail = Deno.env.get("ADMIN_EMAIL") || "admin@johnayogames.com";
  if (!projectUrl || !serviceRoleKey || !provisioningSecret || !initialPassword) {
    console.error("provision-admin is missing its server-side secrets.");
    return reply(503, { error: "Admin provisioning is not configured." });
  }

  const providedSecret = request.headers.get("x-provisioning-secret") || "";
  if (providedSecret.length !== provisioningSecret.length || providedSecret !== provisioningSecret) {
    return reply(403, { error: "Forbidden." });
  }

  const admin = createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  try {
    const { data: existingAdmin } = await admin
      .from("profiles")
      .select("id")
      .eq("role", "admin")
      .limit(1)
      .maybeSingle();
    if (existingAdmin) return reply(409, { error: "An administrator already exists." });

    const { data: existingUsername } = await admin
      .from("profiles")
      .select("id")
      .eq("username", "admin")
      .maybeSingle();
    if (existingUsername) return reply(409, { error: "The admin username is already taken." });

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: adminEmail,
      password: initialPassword,
      email_confirm: true,
      user_metadata: { full_name: "admin", username: "admin" }
    });
    if (createError || !created.user) {
      throw new Error(createError?.message || "Could not create administrator.");
    }

    const { error: profileError } = await admin.from("profiles").insert({
      id: created.user.id,
      display_name: "admin",
      full_name: "admin",
      username: "admin",
      role: "admin",
      status: "active",
      must_change_password: true,
      country: "Nigeria",
      age_range: "18-24",
      whatsapp_number: "",
      primary_device: "PC",
      timezone: "Africa/Lagos"
    });
    if (profileError) {
      await admin.auth.admin.deleteUser(created.user.id);
      throw new Error(profileError.message || "Could not create administrator profile.");
    }

    const { data: adminProfile } = await admin
      .from("profiles")
      .select("player_id, role, status, must_change_password")
      .eq("id", created.user.id)
      .single();

    return reply(200, {
      success: true,
      player_id: adminProfile?.player_id,
      role: adminProfile?.role,
      must_change_password: adminProfile?.must_change_password
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Admin provisioning failed.";
    console.error("provision-admin error:", message);
    return reply(400, { error: message });
  }
});
