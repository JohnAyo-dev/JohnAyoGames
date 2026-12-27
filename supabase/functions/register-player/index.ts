import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

async function sha256Hex(value: string) {
  const bytes = new TextEncoder().encode(value.trim().toUpperCase());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed." }), {
    status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" }
  });

  try {
    const body = await req.json();
    const {
      display_name, username, email, password, age, country,
      timezone, device, availability, invite_code
    } = body;

    if (!display_name || !username || !email || !password || !age || !country || !invite_code) {
      throw new Error("Please complete all required fields.");
    }
    if (String(password).length < 8) throw new Error("Password must be at least 8 characters.");
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) throw new Error("Username must be 3–20 letters, numbers or underscores.");
    if (!Number.isInteger(Number(age)) || Number(age) < 13 || Number(age) > 110) throw new Error("Please enter a valid age (13 or older).");

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

    const codeHash = await sha256Hex(invite_code);
    const { data: invite, error: inviteError } = await admin
      .from("invite_codes").select("id")
      .eq("code_hash", codeHash).eq("is_active", true).is("used_at", null)
      .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`).maybeSingle();

    if (inviteError || !invite) throw new Error("That invitation code is invalid, expired or already used.");

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: String(email).trim().toLowerCase(),
      password: String(password),
      email_confirm: true,
      user_metadata: { display_name, username }
    });
    if (createError || !created.user) throw new Error(createError?.message || "Could not create player account.");

    const { error: claimError } = await admin.rpc("claim_invite_and_create_profile", {
      p_code_hash: codeHash,
      p_user_id: created.user.id,
      p_display_name: String(display_name).trim(),
      p_username: String(username).trim(),
      p_age: Number(age),
      p_country: String(country).trim(),
      p_timezone: String(timezone || "Africa/Lagos"),
      p_device: String(device || "Smartphone"),
      p_availability: Array.isArray(availability) ? availability : []
    });

    if (claimError) {
      await admin.auth.admin.deleteUser(created.user.id);
      throw new Error(claimError.message.includes("duplicate key")
        ? "That username is already taken."
        : claimError.message);
    }

    return new Response(JSON.stringify({ success: true, user_id: created.user.id }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message || "Registration failed." }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }
});