/* auth.js — connexion avec le compte d'entreprise (Microsoft Entra ID ou Google Workspace) via Supabase.
   Le MFA est imposé par le fournisseur d'identité de l'entreprise (accès conditionnel Entra ID, validation en deux étapes Google).
   Sans configuration (config.js vide), ce fichier ne fait rien et l'outil garde son fonctionnement local. */
'use strict';
{
const C = window.OMR_CONFIG || {};
if (C.url && C.key) {
  const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let sb = null, user = null, member = null;

  function loadSdk() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = SDK;
      s.onload = () => res(); s.onerror = () => rej(new Error('Impossible de charger le module de connexion'));
      document.head.appendChild(s);
    });
  }

  const LABELS = {
    azure: ['Se connecter avec Microsoft', '<svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>'],
    google: ['Se connecter avec Google', '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285f4" d="M45 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.7-2.1 5-4.4 6.6v5.5h7.1c4.2-3.8 6.5-9.5 6.5-16.1z"/><path fill="#34a853" d="M24 46c5.9 0 10.9-2 14.5-5.4l-7.1-5.5c-2 1.3-4.5 2.1-7.4 2.1-5.7 0-10.5-3.8-12.2-9H4.5v5.7C8.1 41.1 15.5 46 24 46z"/><path fill="#fbbc05" d="M11.8 28.2c-.4-1.3-.7-2.7-.7-4.2s.3-2.9.7-4.2v-5.7H4.5C3 17.1 2 20.4 2 24s1 6.9 2.5 9.9l7.3-5.7z"/><path fill="#ea4335" d="M24 10.8c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3C34.9 4.2 29.9 2 24 2 15.5 2 8.1 6.9 4.5 14.1l7.3 5.7c1.7-5.2 6.5-9 12.2-9z"/></svg>']
  };

  function screen(html) {
    let o = document.getElementById('omrLogin');
    if (!o) {
      o = document.createElement('div'); o.id = 'omrLogin';
      o.style.cssText = 'position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:20px;background:var(--navy,#05336a)';
      document.body.appendChild(o);
    }
    o.innerHTML = '<div style="background:var(--bg,#fff);color:var(--ink,#152132);border-radius:16px;box-shadow:0 20px 50px rgb(0 0 0/.25);padding:36px 32px;width:min(420px,100%);font-family:var(--ff,system-ui)">' +
      '<div style="display:flex;align-items:center;gap:10px;font-weight:700;font-size:20px;margin-bottom:18px"><svg width="32" height="32" viewBox="0 0 30 30" aria-hidden="true"><rect x="2" y="2" width="26" height="26" rx="7" fill="#0875e1"/><path d="M9 15.5l4 4 8-9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="24" cy="6" r="4" fill="#f38b00"/></svg>OnMyReview</div>' +
      html + '</div>';
    return o;
  }
  function hideScreen() { const o = document.getElementById('omrLogin'); if (o) o.remove(); }

  function loginScreen(msg) {
    const btn = 'display:flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:12px 14px;margin-top:10px;border:1px solid var(--line2,#d3dbe5);border-radius:10px;background:var(--bg,#fff);color:var(--ink,#152132);font:600 15px var(--ff,system-ui);cursor:pointer';
    const o = screen('<h1 style="font-size:18px;margin:0 0 6px">Connexion</h1><p style="margin:0 0 14px;color:var(--mute,#5b6879);font-size:14px;line-height:1.5">Connectez-vous avec votre compte professionnel. La validation en deux étapes (MFA) de votre entreprise vous sera demandée.</p>' +
      (msg ? '<p role="alert" style="background:var(--or-l,#fff4e5);color:var(--or-d,#a85700);border-radius:8px;padding:10px 12px;font-size:14px;margin:0 0 6px">' + esc(msg) + '</p>' : '') +
      (C.providers || ['azure']).filter(p => LABELS[p]).map(p => '<button type="button" data-p="' + p + '" style="' + btn + '">' + LABELS[p][1] + LABELS[p][0] + '</button>').join(''));
    o.querySelectorAll('button[data-p]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      const p = b.dataset.p;
      const { error } = await sb.auth.signInWithOAuth({
        provider: p,
        options: {
          redirectTo: location.origin + location.pathname,
          scopes: p === 'azure' ? 'openid email profile' : undefined,
          queryParams: { prompt: 'select_account' }
        }
      });
      if (error) { b.disabled = false; loginScreen('Connexion impossible : ' + error.message); }
    });
  }

  function deniedScreen(email) {
    const o = screen('<h1 style="font-size:18px;margin:0 0 6px">Accès non autorisé</h1><p style="margin:0 0 16px;color:var(--mute,#5b6879);font-size:14px;line-height:1.5">Le compte <b>' + esc(email) + '</b> est bien reconnu par votre entreprise, mais il n’a pas encore accès à OnMyReview. Demandez à l’administrateur IAM de vous ajouter dans Paramètres &gt; Utilisateurs autorisés.</p><button type="button" id="omrOut" style="padding:10px 16px;border-radius:10px;border:0;background:#0875e1;color:#fff;font:600 14px var(--ff,system-ui);cursor:pointer">Changer de compte</button>');
    o.querySelector('#omrOut').onclick = () => signOut();
  }

  /* Adaptateur de stockage : même interface que le stockage partagé de la version Claude (doc().get/set/onSnapshot). */
  function makeDb() {
    return {
      doc(path) {
        return {
          async get() {
            const { data, error } = await sb.from('ws_docs').select('data').eq('path', path).maybeSingle();
            if (error) throw error;
            return { exists: !!data, data: () => data && data.data, metadata: {} };
          },
          async set(v) {
            const { error } = await sb.from('ws_docs').upsert({ path, data: v, updated_by: user.email, updated_at: new Date().toISOString() });
            if (error) throw error;
          },
          onSnapshot(cb) {
            sb.channel('ws-' + path).on('postgres_changes', { event: '*', schema: 'public', table: 'ws_docs', filter: 'path=eq.' + path },
              p => { if (p.new && p.new.data) cb({ exists: true, data: () => p.new.data }); }).subscribe();
          }
        };
      }
    };
  }

  async function signOut() { try { await sb.auth.signOut(); } catch (e) {} location.reload(); }

  async function start() {
    screen('<p style="margin:0;color:var(--mute,#5b6879)">Vérification de la connexion…</p>');
    await loadSdk();
    sb = window.supabase.createClient(C.url, C.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } });
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { loginScreen(new URLSearchParams(location.search).get('error_description') || ''); return new Promise(() => {}); }
    user = session.user;
    if (location.search.includes('code=')) history.replaceState(null, '', location.pathname + location.hash);
    const { data, error } = await sb.rpc('my_membership');
    member = !error && data && data[0];
    if (!member) { deniedScreen(user.email); return new Promise(() => {}); }
    sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') location.reload(); });
    hideScreen();
    return { db: makeDb(), member, email: (user.email || '').toLowerCase(), name: (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || user.email };
  }

  /* Gestion des utilisateurs autorisés (réservée aux administrateurs, contrôlé aussi par la base). */
  async function listMembers() { const { data, error } = await sb.from('members').select('*').order('email'); if (error) throw error; return data; }
  async function saveMember(m) { const { error } = await sb.from('members').upsert(m); if (error) throw error; }
  async function removeMember(email) { const { error } = await sb.from('members').delete().eq('email', email); if (error) throw error; }

  window.OMR_AUTH = { start, signOut, listMembers, saveMember, removeMember };
}
}
