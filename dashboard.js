import { supabase, isSupabaseConfigured } from './supabase-client.js';

const nameEl = document.getElementById('playerName');
const handleEl = document.getElementById('playerHandle');
const adminLink = document.getElementById('adminLink');
const alertBox = document.getElementById('dashAlert');
function esc(s){ return String(s||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

async function load(){
  if (!isSupabaseConfigured) { alertBox.innerHTML = '<div class="alert error">Supabase is not configured.</div>'; return; }
  const { data } = await supabase.auth.getUser();
  if (!data?.user) { window.location.href = '/login.html'; return; }
  const { data: p } = await supabase.from('profiles').select('display_name,full_name,username,role').eq('id', data.user.id).single();
  nameEl.textContent = p?.display_name || p?.full_name || 'Player';
  handleEl.textContent = '@' + (p?.username || data.user.email);
  if (p?.role === 'admin') adminLink.style.display = 'inline-flex';
}

document.getElementById('signOutBtn').addEventListener('click', async () => { await supabase.auth.signOut(); window.location.href = '/'; });
load();