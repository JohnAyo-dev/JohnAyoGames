import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function sha256Hex(value: string) {
  const bytes = new TextEncoder().encode(value.trim().toUpperCase());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
}

function getClientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-real-ip") ||
    "unknown";
}

async function verifyTurnstile(token: string, ip: string) {
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  // If no secret is configured, skip verification (allows local/dev setup) but log.
  if (!secret) {
    console.warn("TURNSTILE_SECRET_KEY not set; CAPTCHA verification skipped.");
    return { ok: true, skipped: true };
  }
  if (!token) return { ok: false, error: "CAPTCHA verification is required." };
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret, response: token, remoteip: ip })
  });
  const data = await res.json();
  if (!data.success) return { ok: false, error: "CAPTCHA verification failed. Please try again." };
  return { ok: true, skipped: false };
}

const AGE_RANGES = new Set(["13-15", "16-17", "18-24", "25-34", "35+"]);
const EXPERIENCE = new Set(["yes_a_lot", "yes_some", "not_really"]);
const YES_NO = new Set(["yes", "no"]);
const YES_SOMETIMES_NO = new Set(["yes", "sometimes", "no"]);
const DEVICES = new Set(["PC", "Laptop", "Mobile", "Console", "Browser only"]);
const AVATAR_CHOICES = new Set(["initials", "default", "whatsapp_photo"]);
const STRENGTHS = new Set(["Reflexes", "Strategy", "Speed", "Teamwork", "Puzzle solving"]);
const GAMES = new Set(["Shooter", "Racing", "Fighting", "Sports", "Strategy", "Arena survival", "Stealth / heist", "Other"]);
const AVAILABILITY = new Set(["Morning", "Afternoon", "Evening", "Late night", "Weekends only"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });

  const ip = getClientIp(req);

  try {
    const body = await req.json();
    const {
      full_name, username, email, password, age_range, country, city,
      whatsapp_number, timezone, primary_device, availability, experience,
      internet_reliability, live_session_availability, games_of_interest,
      team_preference, strongest_area, favourite_game, competitiveness,
      avatar_choice, photo_consent, invite_code, captcha_token,
      agreements
    } = body;

    // Required fields
    const requiredStrings: Record<string, unknown> = {
      full_name, username, email, password, age_range, country, whatsapp_number,
      timezone, primary_device, experience, internet_reliability,
      live_session_availability, team_preference, strongest_area, favourite_game, invite_code
    };
    for (const [k, v] of Object.entries(requiredStrings)) {
      if (typeof v !== "string" || !v.trim()) throw new Error(`Please complete all required fields (${k}).`);
    }

    if (String(password).length < 8) throw new Error("Password must be at least 8 characters.");
    if (!/^[A-Za-z0-9_]{3,20}$/.test(String(username))) throw new Error("Username must be 3–20 letters, numbers or underscores.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) throw new Error("Please enter a valid email address.");
    if (!AGE_RANGES.has(String(age_range))) throw new Error("Please select a valid age range.");
    if (!EXPERIENCE.has(String(experience))) throw new Error("Please select a valid experience option.");
    if (!YES_SOMETIMES_NO.has(String(internet_reliability))) throw new Error("Please select a valid internet reliability option.");
    if (!DEVICES.has(String(primary_device))) throw new Error("Please select a valid primary device.");
    if (!YES_NO.has(String(live_session_availability))) throw new Error("Please select live session availability.");
    if (!YES_NO.has(String(team_preference))) throw new Error("Please select team preference.");
    if (!STRENGTHS.has(String(strongest_area))) throw new Error("Please select a valid strongest area.");
    if (!Number.isInteger(Number(competitiveness)) || Number(competitiveness) < 1 || Number(competitiveness) > 5) {
      throw new Error("Please select a competitiveness rating from 1 to 5.");
    }
    if (String(whatsapp_number).trim().length < 7) throw new Error("Please enter a valid WhatsApp number with country code.");
    if (String(favourite_game).trim().length < 2) throw new Error("Please enter the game you are particularly good at.");

    const avail = Array.isArray(availability) ? availability.filter((v: unknown) => typeof v === "string") : [];
    if (avail.length === 0) throw new Error("Please select at least one availability option.");
    if (!avail.every((v: string) => AVAILABILITY.has(v))) throw new Error("Invalid availability option.");

    const interests = Array.isArray(games_of_interest) ? games_of_interest.filter((v: unknown) => typeof v === "string") : [];
    if (interests.length === 0) throw new Error("Please select at least one game interest.");
    if (!interests.every((v: string) => GAMES.has(v))) throw new Error("Invalid game interest option.");

    const ag = agreements && typeof agreements === "object" ? agreements as Record<string, unknown> : {};
    if (!ag.rules || !ag.cheating || !ag.respect || !ag.leaderboard) {
      throw new Error("You must agree to all four tournament rules before registering.");
    }

    const avatarChoice = AVATAR_CHOICES.has(String(avatar_choice || "")) ? String(avatar_choice) : "initials";
    const photoConsentVal = photo_consent === true;

    // CAPTCHA (Turnstile) verification
    const captcha = await verifyTurnstile(String(captcha_token || ""), ip);
    if (!captcha.ok) return json(400, { error: captcha.error });

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
      return json(500, { error: "Registration service is not configured. Please contact the organiser." });
    }
    const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

    // Simple rate limit: max 5 registration attempts per IP per 10 minutes (DB-backed)
    try {
      const windowStart = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const ipHash = await sha256Hex(`reg:${ip}`);
      const { count } = await admin.from("registration_attempts").select("id", { count: "exact", head: true })
        .eq("ip_hash", ipHash).gte("created_at", windowStart);
      if ((count ?? 0) >= 5) {
        return json(429, { error: "Too many registration attempts. Please wait a few minutes and try again." });
      }
      // Record attempt (best-effort; table may not exist yet on older setups)
      await admin.from("registration_attempts").insert({ ip_hash: ipHash });
    } catch (rlErr) {
      // If rate-limit table doesn't exist, don't block registration; log only.
      console.warn("Rate limit check skipped:", rlErr?.message || rlErr);
    }

    // Pre-check player cap for a friendly error (DB function also enforces atomically)
    const { count: playerCount } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "player");
    if ((playerCount ?? 0) >= 24) {
      return json(409, { error: "Registration is closed: the 24-player cap has been reached." });
    }

    const codeHash = await sha256Hex(String(invite_code));

    // Pre-validate invite code for a clear error (function also enforces atomically)
    const { data: invite, error: inviteError } = await admin
      .from("invite_codes").select("id, expires_at, used_at, is_active")
      .eq("code_hash", codeHash).maybeSingle();
    if (inviteError) throw inviteError;
    if (!invite || !invite.is_active) {
      return json(400, { error: "That invitation code is invalid." });
    }
    if (invite.used_at) {
      return json(400, { error: "That invitation code has already been used." });
    }
    if (invite.expires_at && new Date(invite.expires_at) <= new Date()) {
      return json(400, { error: "That invitation code has expired." });
    }

    // Create auth user
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: String(email).trim().toLowerCase(),
      password: String(password),
      email_confirm: true,
      user_metadata: { full_name: String(full_name).trim(), username: String(username).trim() }
    });
    if (createError || !created.user) {
      const msg = createError?.message || "Could not create player account.";
      // Friendly duplicate email message
      if (msg.toLowerCase().includes("already") || msg.toLowerCase().includes("exists")) {
        return json(409, { error: "An account with this email already exists. Try signing in." });
      }
      throw new Error(msg);
    }

    const { error: claimError } = await admin.rpc("claim_invite_and_create_profile", {
      p_code_hash: codeHash,
      p_user_id: created.user.id,
      p_full_name: String(full_name).trim(),
      p_username: String(username).trim(),
      p_age_range: String(age_range),
      p_country: String(country).trim(),
      p_city: String(city || "").trim(),
      p_whatsapp_number: String(whatsapp_number).trim(),
      p_timezone: String(timezone || "Africa/Lagos"),
      p_primary_device: String(primary_device),
      p_availability: avail,
      p_experience: String(experience),
      p_internet_reliability: String(internet_reliability),
      p_live_session_availability: String(live_session_availability),
      p_games_of_interest: interests,
      p_team_preference: String(team_preference),
      p_strongest_area: String(strongest_area),
      p_favourite_game: String(favourite_game).trim(),
      p_competitiveness: Number(competitiveness),
      p_avatar_choice: avatarChoice,
      p_photo_consent: photoConsentVal
    });

    if (claimError) {
      await admin.auth.admin.deleteUser(created.user.id);
      const m = claimError.message || "";
      if (m.includes("duplicate key") && m.includes("username")) {
        return json(409, { error: "That username is already taken." });
      }
      if (m.includes("24-player cap")) {
        return json(409, { error: "Registration is closed: the 24-player cap has been reached." });
      }
      if (m.includes("invalid, expired, or already used")) {
        return json(400, { error: "That invitation code is invalid, expired, or already used." });
      }
      throw new Error(m || "Could not complete registration.");
    }

    return json(200, { success: true, user_id: created.user.id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Registration failed.";
    console.error("register-player error:", message);
    return json(400, { error: message });
  }
});