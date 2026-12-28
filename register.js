import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY, isSupabaseConfigured } from './supabase-client.js';
import { TURNSTILE_SITE_KEY } from './config.js';

const STEPS = [
  { id: 'A', label: 'Personal information' },
  { id: 'B', label: 'Player identity' },
  { id: 'C', label: 'Device & availability' },
  { id: 'D', label: 'Gaming preferences' },
  { id: 'E', label: 'Tournament agreement' }
];
const AGE_RANGE_MAP = { '13-15': '13-15', '16-17': '16-17', '18-24': '18-24', '25-34': '25-34', '35 or older': '35+' };

let step = 0;
const form = document.getElementById('regForm');
const backBtn = document.getElementById('backBtn');
const nextBtn = document.getElementById('nextBtn');
const submitBtn = document.getElementById('submitBtn');
const alertBox = document.getElementById('formAlert');

function showAlert(msg, type = 'error') {
  alertBox.innerHTML = msg ? `<div class="alert ${type}">${escapeHtml(msg)}</div>` : '';
}
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function v(name) { const el = form.elements[name]; return el ? el.value.trim() : ''; }
function checkedValues(name) { return [...form.querySelectorAll(`[name="${name}"]:checked`)].map(i => i.value); }
function radioValue(name) { const el = form.querySelector(`[name="${name}"]:checked`); return el ? el.value : ''; }

function setStep(n) {
  step = Math.max(0, Math.min(4, n));
  document.querySelectorAll('.form-step').forEach(s => { s.hidden = Number(s.dataset.step) !== step; });
  document.querySelectorAll('.step-item').forEach((el, i) => {
    el.classList.toggle('active', i === step);
    el.classList.toggle('done', i < step);
  });
  document.getElementById('stepTitle').textContent = `SECTION ${STEPS[step].id} / ${STEPS[step].label.toUpperCase()}`;
  document.getElementById('stepCount').textContent = `STEP ${step + 1} OF 5`;
  document.getElementById('stepBar').style.width = ((step + 1) / 5 * 100) + '%';
  backBtn.style.visibility = step === 0 ? 'hidden' : 'visible';
  nextBtn.hidden = step === 4;
  submitBtn.hidden = step !== 4;
  const photo = form.elements['photo'].files[0];
  document.getElementById('photoConsentWrap').hidden = !photo;
  const hasTs = Boolean(TURNSTILE_SITE_KEY);
  document.getElementById('turnstileWrap').hidden = !hasTs;
  document.getElementById('turnstileNote').hidden = hasTs;
  if (hasTs && step === 4) renderTurnstile();
  showAlert('');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

let turnstileWidgetId = null;
function renderTurnstile() {
  if (!TURNSTILE_SITE_KEY || !window.turnstile) return;
  const el = document.getElementById('turnstileWidget');
  if (!el || turnstileWidgetId !== null) return;
  try { turnstileWidgetId = window.turnstile.render(el, { sitekey: TURNSTILE_SITE_KEY }); } catch { }
}

function validateStep(s) {
  const email = v('email');
  const pass = v('password');
  const photo = form.elements['photo'].files[0];
  if (s === 0) {
    if (!v('full_name')) return 'Please enter your full name.';
    if (!v('age_range')) return 'Please select an age range.';
    if (!v('country')) return 'Please enter your country of residence.';
    if (v('whatsapp_number').length < 7) return 'Please enter your WhatsApp number with country code.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Please enter a valid email address.';
    if (pass.length < 8) return 'Password must be at least 8 characters.';
    if (photo) {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(photo.type)) return 'Profile photo must be PNG, JPG or WebP.';
      if (photo.size > 2 * 1024 * 1024) return 'Profile photo must be 2 MB or smaller.';
    }
  }
  if (s === 1) {
    if (!/^[A-Za-z0-9_]{3,20}$/.test(v('username'))) return 'Username must be 3-20 letters, numbers or underscores.';
    if (!radioValue('experience')) return 'Please select your experience with online games.';
  }
  if (s === 2) {
    if (!v('primary_device')) return 'Please select your primary device.';
    if (!v('internet_reliability')) return 'Please select your internet reliability.';
    if (!v('timezone')) return 'Please select your time zone.';
    if (checkedValues('availability').length === 0) return 'Please select at least one availability option.';
    if (!v('live_session_availability')) return 'Please answer the live session question.';
  }
  if (s === 3) {
    if (checkedValues('games_of_interest').length === 0) return 'Please select at least one game interest.';
    if (!v('team_preference')) return 'Please answer the team preference question.';
    if (!v('strongest_area')) return 'Please select your strongest area.';
    if (!v('favourite_game')) return 'Please enter the game you are particularly good at.';
    if (!radioValue('competitiveness')) return 'Please rate how competitive you are.';
  }
  if (s === 4) {
    if (!v('invite_code')) return 'Please enter your invitation code.';
    const req = ['agree_rules', 'agree_cheating', 'agree_respect', 'agree_leaderboard'];
    if (req.some(n => !form.elements[n].checked)) return 'You must agree to all four tournament rules before registering.';
    if (photo && !radioValue('photo_consent')) return 'Please answer the photo consent question (shown because you uploaded a photo).';
  }
  return '';
}

backBtn.addEventListener('click', () => setStep(step - 1));
nextBtn.addEventListener('click', () => { const msg = validateStep(step); if (msg) return showAlert(msg); setStep(step + 1); });

form.querySelectorAll('input[name="competitiveness"]').forEach(r => {
  r.addEventListener('change', () => {
    form.querySelectorAll('.scale-option').forEach(o => o.classList.toggle('active', o.querySelector('input').checked));
  });
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = validateStep(4);
  if (msg) return showAlert(msg);
  if (!isSupabaseConfigured) return showAlert('Registration is not connected yet. Set SUPABASE_URL and SUPABASE_ANON_KEY in config.js.');

  let captchaToken = '';
  if (TURNSTILE_SITE_KEY && window.turnstile) {
    try { captchaToken = window.turnstile.getResponse(turnstileWidgetId) || ''; } catch { captchaToken = ''; }
    if (!captchaToken) return showAlert('Please complete the CAPTCHA verification.');
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'SUBMITTING...';
  showAlert('');

  const photo = form.elements['photo'].files[0];
  const payload = {
    full_name: v('full_name'),
    username: v('username'),
    email: v('email').toLowerCase(),
    password: v('password'),
    age_range: AGE_RANGE_MAP[v('age_range')] || v('age_range'),
    country: v('country'),
    city: v('city'),
    whatsapp_number: v('whatsapp_number'),
    timezone: v('timezone'),
    primary_device: v('primary_device'),
    availability: checkedValues('availability'),
    experience: radioValue('experience'),
    internet_reliability: v('internet_reliability'),
    live_session_availability: v('live_session_availability'),
    games_of_interest: checkedValues('games_of_interest'),
    team_preference: v('team_preference'),
    strongest_area: v('strongest_area'),
    favourite_game: v('favourite_game'),
    competitiveness: Number(radioValue('competitiveness') || 3),
    avatar_choice: v('avatar_choice') || 'initials',
    photo_consent: radioValue('photo_consent') === 'yes',
    invite_code: v('invite_code'),
    captcha_token: captchaToken,
    agreements: {
      rules: form.elements['agree_rules'].checked,
      cheating: form.elements['agree_cheating'].checked,
      respect: form.elements['agree_respect'].checked,
      leaderboard: form.elements['agree_leaderboard'].checked
    }
  };

  try {
    const fnUrl = `${SUPABASE_URL}/functions/v1/register-player`;
    let res;
    try {
      res = await fetch(fnUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${SUPABASE_ANON_KEY}` },
        body: JSON.stringify(payload)
      });
    } catch (networkErr) {
      throw new Error("Could not reach the registration service. Check that the 'register-player' Edge Function is deployed and your Supabase URL is correct.");
    }
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      throw new Error(data?.error || (res.status === 404 ? "Registration service not found. The 'register-player' Edge Function may not be deployed yet." : `Registration failed (${res.status}). Please try again.`));
    }
    if (data?.error) throw new Error(data.error);

    if (photo && data?.user_id && supabase) {
      const { data: signIn, error: signInError } = await supabase.auth.signInWithPassword({ email: payload.email, password: payload.password });
      if (!signInError && signIn?.user) {
        const ext = (photo.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
        const path = `${signIn.user.id}/avatar.${ext}`;
        const { error: uploadError } = await supabase.storage.from('avatars').upload(path, photo, { upsert: true, contentType: photo.type });
        if (!uploadError) await supabase.from('profiles').update({ avatar_path: path }).eq('id', signIn.user.id);
        await supabase.auth.signOut();
      }
    }

    showAlert('Your registration has been received. You can now sign in.', 'success');
    form.reset();
    if (window.turnstile && turnstileWidgetId !== null) try { window.turnstile.reset(turnstileWidgetId); } catch { }
    setTimeout(() => { window.location.href = '/login.html'; }, 1600);
  } catch (err) {
    showAlert(err.message || 'Registration failed. Please check your details and invitation code.');
    if (window.turnstile && turnstileWidgetId !== null) try { window.turnstile.reset(turnstileWidgetId); } catch { }
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'SUBMIT REGISTRATION →';
  }
});

setStep(0);
