import { supabase, isSupabaseConfigured } from './supabase-client.js';

const alertBox = document.getElementById('adminAlert');
const denied = document.getElementById('adminDenied');
const content = document.getElementById('adminContent');
const playersBody = document.getElementById('playersBody');
const gamesList = document.getElementById('gamesList');
const scorePlayer = document.getElementById('scorePlayer');
const scoreGame = document.getElementById('scoreGame');
let players = [];
let games = [];
let currentUser = null;

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function show(msg, type = 'error') { alertBox.innerHTML = msg ? `<div class="alert ${type}">${esc(msg)}</div>` : ''; }

async function guard() {
  if (!isSupabaseConfigured) { show('Supabase is not configured.'); return false; }
  const { data } = await supabase.auth.getUser();
  if (!data?.user) { window.location.href = '/login.html'; return false; }
  currentUser = data.user;
  const { data: p } = await supabase.from('profiles').select('role').eq('id', data.user.id).single();
  if (p?.role !== 'admin') { denied.style.display = 'block'; return false; }
  content.style.display = 'block';
  return true;
}

async function loadAll() {
  show('');
  const [pRes, gRes] = await Promise.all([
    supabase.from('profiles').select('id,full_name,display_name,username,whatsapp_number,country,age_range,primary_device,is_active,role,created_at').order('created_at', { ascending: true }),
    supabase.from('games').select('id,slug,title,category,day_number,status,max_points').order('day_number', { ascending: true }).order('title')
  ]);
  if (pRes.error) { show(pRes.error.message); return; }
  if (gRes.error) { show(gRes.error.message); return; }
  players = pRes.data || [];
  games = gRes.data || [];
  render();
}

function render() {
  document.getElementById('regCount').textContent = String(players.length);
  playersBody.innerHTML = players.length ? players.map(p => `
    <tr>
      <td>${esc(p.full_name || p.display_name)}</td>
      <td>@${esc(p.username)}</td>
      <td>${esc(p.whatsapp_number || '-')}</td>
      <td>${esc(p.country || '-')}</td>
      <td>${esc(p.age_range || '-')}</td>
      <td>${esc(p.primary_device || '-')}</td>
      <td>${p.role === 'admin' ? 'admin' : (p.is_active ? 'active' : 'inactive')}</td>
      <td>${p.role !== 'admin' ? `<button class="link-btn" data-toggle="${esc(p.id)}" data-active="${p.is_active ? '1' : '0'}">${p.is_active ? 'Deactivate' : 'Activate'}</button>` : ''}</td>
    </tr>`).join('') : '<tr><td colspan="8" style="color:#a99e9b">No registrations yet.</td></tr>';

  scorePlayer.innerHTML = '<option value="">Select player</option>' + players.filter(p => p.role !== 'admin').map(p => `<option value="${esc(p.id)}">@${esc(p.username)} (${esc(p.full_name || p.display_name)})</option>`).join('');
  scoreGame.innerHTML = '<option value="">Select game</option>' + games.map(g => `<option value="${esc(g.id)}">${esc(g.title)} (Day ${g.day_number})</option>`).join('');
  gamesList.innerHTML = games.length ? games.map(g => `<div class="mini-list-item"><span>${esc(g.title)}</span><span class="muted">Day ${g.day_number} · ${esc(g.status)} · ${g.max_points}pts</span></div>`).join('') : '<p class="muted">No games yet.</p>';
}

playersBody.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-toggle]');
  if (!btn) return;
  show('');
  const id = btn.getAttribute('data-toggle');
  const isActive = btn.getAttribute('data-active') === '1';
  const { error } = await supabase.from('profiles').update({ is_active: !isActive }).eq('id', id);
  if (error) return show(error.message);
  show('Player updated.', 'success');
  loadAll();
});

document.getElementById('gameForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  show('');
  const f = e.target;
  const payload = { slug: f.slug.value.trim().toLowerCase(), title: f.title.value.trim(), category: f.category.value.trim(), day_number: Number(f.day_number.value), max_points: Number(f.max_points.value), status: f.status.value };
  const { error } = await supabase.from('games').insert(payload);
  if (error) return show(error.message);
  show('Game created.', 'success');
  f.reset();
  loadAll();
});

document.getElementById('scoreForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  show('');
  const f = e.target;
  const points = Number(f.points.value);
  if (!Number.isInteger(points) || points < 0 || points > 100) return show('Points must be 0-100.');
  const row = { game_id: f.game_id.value, player_id: f.player_id.value, points, placement: f.placement.value ? Number(f.placement.value) : null, notes: f.notes.value || null, verified_by: currentUser.id, verified_at: new Date().toISOString() };
  const { error } = await supabase.from('scores').upsert(row, { onConflict: 'game_id,player_id' });
  if (error) return show(error.message);
  show('Score saved.', 'success');
  f.reset();
});

document.getElementById('refreshBtn').addEventListener('click', loadAll);
document.getElementById('signOutBtn').addEventListener('click', async () => { await supabase.auth.signOut(); window.location.href = '/'; });

(async () => { if (await guard()) loadAll(); })();
