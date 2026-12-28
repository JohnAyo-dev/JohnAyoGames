import { supabase, isSupabaseConfigured } from './supabase-client.js';

const form = document.getElementById('loginForm');
const alertBox = document.getElementById('loginAlert');
const btn = document.getElementById('loginBtn');
function show(msg) {
  alertBox.innerHTML = msg ? `<div class="alert error">${String(msg).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</div>` : '';
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  show('');
  if (!isSupabaseConfigured) return show('Supabase is not configured yet. Set SUPABASE_URL and SUPABASE_ANON_KEY in config.js.');
  btn.disabled = true;
  btn.textContent = 'SIGNING IN...';
  const email = form.elements['email'].value.trim();
  const password = form.elements['password'].value;
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) { show(error.message); btn.disabled = false; btn.textContent = 'SIGN IN →'; return; }
  window.location.href = '/dashboard.html';
});
