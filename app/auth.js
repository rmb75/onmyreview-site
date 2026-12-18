/* auth.js — connexion avec le compte d'entreprise (Microsoft Entra ID ou Google Workspace) via Supabase.
   Le MFA est imposé par le fournisseur d'identité de l'entreprise (accès conditionnel Entra ID, validation en deux étapes Google).
   Sans configuration (config.js vide), ce fichier ne fait rien et l'outil garde son fonctionnement local. */
'use strict';
{
const C = window.OMR_CONFIG || {};
if (C.url && C.key) {
  /* Version figée + empreinte (integrity) : le navigateur refuse le fichier s'il a été modifié sur le CDN. */
  const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.min.js';
  const SDK_SRI = 'sha384-V+KTTH5qFQ2FKXkwDJbJkd5KhuoOBeWMCGwL6IS/ahG129RyLqS6OGJVfo2DPCyJ';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let sb = null, user = null, member = null, org = null, orgs = [], superAdmin = false;
  const ORGK = 'omr-org', CONK = 'omr-console';

  function loadSdk() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = SDK; s.integrity = SDK_SRI; s.crossOrigin = 'anonymous';
      s.onload = () => res(); s.onerror = () => rej(new Error('Impossible de charger le module de connexion'));
      document.head.appendChild(s);
    });
  }

  const LABELS = {
    azure: ['Se connecter avec Microsoft', '<svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>'],
    google: ['Se connecter avec Google', '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285f4" d="M45 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.7-2.1 5-4.4 6.6v5.5h7.1c4.2-3.8 6.5-9.5 6.5-16.1z"/><path fill="#34a853" d="M24 46c5.9 0 10.9-2 14.5-5.4l-7.1-5.5c-2 1.3-4.5 2.1-7.4 2.1-5.7 0-10.5-3.8-12.2-9H4.5v5.7C8.1 41.1 15.5 46 24 46z"/><path fill="#fbbc05" d="M11.8 28.2c-.4-1.3-.7-2.7-.7-4.2s.3-2.9.7-4.2v-5.7H4.5C3 17.1 2 20.4 2 24s1 6.9 2.5 9.9l7.3-5.7z"/><path fill="#ea4335" d="M24 10.8c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3C34.9 4.2 29.9 2 24 2 15.5 2 8.1 6.9 4.5 14.1l7.3 5.7c1.7-5.2 6.5-9 12.2-9z"/></svg>']
  };

  const BG_CSS = `
#omrLogin{position:fixed;inset:0;z-index:9999;overflow:hidden;font-family:var(--ff,Inter,system-ui,sans-serif);color:#fff;
  background:radial-gradient(1200px 700px at 12% 18%,rgb(8 117 225/.38),transparent 60%),radial-gradient(900px 600px at 92% 88%,rgb(243 139 0/.12),transparent 60%),linear-gradient(160deg,#04254d 0%,#05336a 55%,#0a3f80 100%)}
#omrLogin .grid{position:absolute;inset:-40px;background-image:linear-gradient(rgb(255 255 255/.045) 1px,transparent 1px),linear-gradient(90deg,rgb(255 255 255/.045) 1px,transparent 1px);background-size:44px 44px;mask-image:radial-gradient(ellipse at 50% 45%,#000 30%,transparent 78%);animation:omrPan 60s linear infinite}
#omrLogin .glow{position:absolute;border-radius:50%;filter:blur(60px);opacity:.5;animation:omrPulse 14s ease-in-out infinite}
#omrLogin .fl{position:absolute;display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:12px;background:rgb(255 255 255/.08);border:1px solid rgb(255 255 255/.14);backdrop-filter:blur(6px);box-shadow:0 10px 30px rgb(0 0 0/.18);font-size:12.5px;line-height:1.35;white-space:nowrap;opacity:.78;animation:omrFloat var(--d,22s) ease-in-out infinite;animation-delay:var(--dl,0s)}
#omrLogin .fl b{font-weight:600;color:#fff}#omrLogin .fl small{display:block;color:rgb(255 255 255/.62);font-size:11.5px}
#omrLogin .av{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:700;background:rgb(255 255 255/.16);flex:none}
#omrLogin .pill{padding:3px 9px;border-radius:99px;font-size:11px;font-weight:600;flex:none}
#omrLogin .ok{background:rgb(95 208 143/.2);color:#8ee6b2}#omrLogin .ko{background:rgb(255 122 97/.2);color:#ffab9a}#omrLogin .wa{background:rgb(243 139 0/.22);color:#ffc277}
#omrLogin .dot{width:8px;height:8px;border-radius:50%;background:#f38b00;box-shadow:0 0 0 4px rgb(243 139 0/.2);flex:none;animation:omrBlink 3s ease-in-out infinite}
#omrLogin .wrap{position:relative;z-index:2;height:100%;overflow:auto;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,440px);align-items:center;gap:56px;max-width:1120px;margin:0 auto;padding:40px 28px}
#omrLogin .pitch h2{font-size:clamp(28px,3.4vw,42px);line-height:1.12;letter-spacing:-.02em;margin:0 0 16px;font-weight:700}
#omrLogin .pitch h2 em{font-style:normal;color:#ffad4a}
#omrLogin .pitch p{color:rgb(255 255 255/.74);font-size:16px;line-height:1.6;margin:0 0 24px;max-width:520px}
#omrLogin .pitch ul{list-style:none;padding:0;margin:0;display:grid;gap:12px}
#omrLogin .pitch li{display:flex;gap:10px;align-items:center;color:rgb(255 255 255/.88);font-size:14.5px}
#omrLogin .pitch li svg{flex:none}
#omrLogin .card{color-scheme:light;--ink:#152132;--mute:#5b6879;--bg:#fff;--line2:#d3dbe5;--or-l:#fff4e5;--or-d:#a85700;background:#fff;color:#152132;border-radius:18px;box-shadow:0 30px 70px rgb(0 0 0/.35),0 0 0 1px rgb(255 255 255/.06);padding:36px 32px}
#omrLogin .foot{margin-top:18px;padding-top:14px;border-top:1px solid #e3e8ef;font-size:12px;color:#5b6879;display:flex;gap:8px;align-items:center}
@keyframes omrFloat{0%,100%{transform:translate(0,0)}33%{transform:translate(10px,-16px)}66%{transform:translate(-8px,-6px)}}
@keyframes omrPulse{0%,100%{transform:scale(1);opacity:.45}50%{transform:scale(1.12);opacity:.6}}
@keyframes omrPan{to{transform:translate(44px,44px)}}
@keyframes omrBlink{0%,100%{opacity:1}50%{opacity:.35}}
@media(max-width:900px){#omrLogin .wrap{grid-template-columns:1fr;max-width:460px}#omrLogin .pitch{display:none}#omrLogin .fl{opacity:.4}#omrLogin .fl:nth-child(2),#omrLogin .fl:nth-child(3),#omrLogin .fl:nth-child(5),#omrLogin .fl:nth-child(6){display:none}}
@media(prefers-reduced-motion:reduce){#omrLogin *{animation:none!important}}`;
  const CHK = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="rgb(243 139 0/.2)"/><path d="M6 10.3l2.6 2.6L14 7.6" stroke="#ffad4a" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ring = p => '<svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="14" fill="none" stroke="rgb(255 255 255/.15)" stroke-width="4"/><circle cx="18" cy="18" r="14" fill="none" stroke="#f38b00" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + (p * 0.88) + ' 88" transform="rotate(-90 18 18)"/></svg>';
  const FLOATS = [
    ['left:4%;top:9%', '24s', '0s', '<span class="av">CM</span><span><b>Jira · jira-administrators</b><small>Camille Martin · revue manager</small></span><span class="pill ok">Maintenu</span>'],
    ['left:30%;top:4%', '28s', '-6s', '<span class="dot"></span><span><b>Compte orphelin détecté</b><small>SAP · j.dupont · parti le 12/10</small></span>'],
    ['right:5%;top:7%', '26s', '-3s', ring(82) + '<span><b>Campagne T4 · 82 %</b><small>214 accès certifiés sur 261</small></span>'],
    ['left:3%;bottom:12%', '30s', '-10s', '<span class="av">LB</span><span><b>Salesforce · Admin système</b><small>Accès inactif depuis 147 jours</small></span><span class="pill ko">Révoqué</span>'],
    ['left:36%;bottom:5%', '22s', '-14s', '<span class="pill wa">Privilégié</span><span><b>AD · Domain Admins</b><small>Validation propriétaire requise</small></span>'],
    ['right:4%;bottom:9%', '27s', '-8s', CHK + '<span><b>Attestation signée</b><small>Manager Ventes · piste d’audit</small></span>']
  ];
  function screen(html) {
    let o = document.getElementById('omrLogin');
    if (!o) {
      if (!document.getElementById('omrCss')) { const st = document.createElement('style'); st.id = 'omrCss'; st.textContent = BG_CSS; document.head.appendChild(st); }
      o = document.createElement('div'); o.id = 'omrLogin';
      const li = t => '<li>' + CHK + '<span>' + t + '</span></li>';
      o.innerHTML = '<div class="grid" aria-hidden="true"></div>' +
        '<div class="glow" aria-hidden="true" style="width:520px;height:520px;left:-120px;top:-140px;background:#0875e1"></div>' +
        '<div class="glow" aria-hidden="true" style="width:420px;height:420px;right:-120px;bottom:-140px;background:#f38b00;animation-delay:-7s;opacity:.2"></div>' +
        '<div aria-hidden="true">' + FLOATS.map(f => '<div class="fl" style="' + f[0] + ';--d:' + f[1] + ';--dl:' + f[2] + '">' + f[3] + '</div>').join('') + '</div>' +
        '<div class="wrap"><div class="pitch"><h2>Chaque accès revu,<br><em>chaque décision tracée.</em></h2>' +
        '<p>Les managers et les propriétaires d’applications certifient qui a accès à quoi. OnMyReview relance, détecte les anomalies et garde la preuve pour l’audit.</p>' +
        '<ul>' + li('Comptes orphelins, inactifs et privilégiés détectés') + li('Relances et escalades automatiques') + li('Preuves prêtes pour DORA, NIS2, ISO 27001 et SOX') + '</ul></div>' +
        '<div class="card" id="omrCard"></div></div>';
      document.body.appendChild(o);
    }
    o.querySelector('.wrap').style.cssText = ''; { const pi = o.querySelector('.pitch'); if (pi) pi.style.display = ''; }
    o.querySelector('#omrCard').innerHTML =
      '<div style="display:flex;align-items:center;gap:10px;font-weight:700;font-size:20px;margin-bottom:18px"><svg width="32" height="32" viewBox="0 0 30 30" aria-hidden="true"><rect x="2" y="2" width="26" height="26" rx="7" fill="#0875e1"/><path d="M9 15.5l4 4 8-9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="24" cy="6" r="4" fill="#f38b00"/></svg>OnMyReview</div>' +
      html + '<div class="foot"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/></svg>Accès réservé · compte de votre entreprise et MFA</div>';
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
      try { if (location.hash) sessionStorage.setItem('omr-hash', location.hash); } catch (e) {}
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

  const PBTN = 'padding:11px 16px;border-radius:10px;border:0;background:#0875e1;color:#fff;font:600 14px var(--ff,system-ui);cursor:pointer';
  const GBTN = 'padding:10px 14px;border-radius:10px;border:1px solid #d3dbe5;background:#fff;color:#152132;font:600 14px var(--ff,system-ui);cursor:pointer';
  const P_ = t => '<p style="margin:0 0 14px;color:var(--mute,#5b6879);font-size:14px;line-height:1.5">' + t + '</p>';
  const ERR = t => t ? '<p role="alert" style="background:#fff4e5;color:#a85700;border-radius:8px;padding:10px 12px;font-size:14px;margin:0 0 12px">' + esc(t) + '</p>' : '';

  function deniedScreen(email) {
    const o = screen('<h1 style="font-size:18px;margin:0 0 6px">Accès non autorisé</h1>' +
      P_('Le compte <b>' + esc(email) + '</b> n’a pas été invité sur OnMyReview.') +
      P_('Contactez l’administrateur IAM de votre entreprise : lui seul peut vous donner accès, depuis Paramètres &gt; Utilisateurs autorisés. Vérifiez aussi que vous utilisez bien votre adresse professionnelle.') +
      P_('Votre entreprise n’utilise pas encore OnMyReview ? <a href="https://onmyreview.com/#demo" style="color:#0875e1;font-weight:600">Demandez une démo</a>.') +
      '<button type="button" id="omrOut" style="' + PBTN + '">Changer de compte</button>');
    o.querySelector('#omrOut').onclick = () => signOut();
  }

  /* Mail d'invitation envoyé par la fonction « relances » (Resend). Renvoie '' si envoyé, sinon la raison. */
  async function sendInvite(orgId, email) {
    try {
      const { error } = await sb.functions.invoke('relances', { body: { mode: 'invite', org: orgId, email, url: location.origin + location.pathname } });
      if (error) { let m = error.message; try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch (e) {} return m || 'envoi impossible'; }
      return '';
    } catch (e) { return e.message || 'envoi impossible'; }
  }
  /* Console du super-administrateur OnMyReview : création des entreprises clientes et de leur premier administrateur IAM.
     Tout est vérifié par la base (fonctions omr_sa_*, voir supabase-v3-acces.sql) : un autre compte ne peut rien y faire. */
  const INP = 'width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d3dbe5;border-radius:10px;font:14px var(--ff,system-ui)';
  const LBL = 'display:block;font-size:13px;font-weight:600;margin:0 0 6px';
  const OK_ = t => t ? '<p role="status" style="background:#e8f6ee;color:#1d6b3f;border-radius:8px;padding:10px 12px;font-size:14px;margin:0 0 12px">' + esc(t) + '</p>' : '';
  const STATUS = { trial: 'Essai', active: 'Abonnement actif', past_due: 'Paiement en retard', canceled: 'Suspendu' };
  const domList = v => String(v || '').split(/[\s,;]+/).map(x => x.trim().toLowerCase().replace(/^.*@/, '')).filter(Boolean);
  function wide(o) {
    const wrap = o.querySelector('.wrap'); wrap.style.gridTemplateColumns = 'minmax(0,1fr)'; wrap.style.maxWidth = '1040px';
    const pitch = o.querySelector('.pitch'); if (pitch) pitch.style.display = 'none';
    return o.querySelector('#omrCard');
  }
  async function consoleScreen(msg, okMsg) {
    wide(screen('<p style="margin:0;color:#5b6879">Chargement de la console…</p>'));
    let list = [], err = msg || '';
    try { const { data, error } = await sb.rpc('omr_sa_orgs'); if (error) throw error; list = data || []; } catch (e) { err = 'Liste indisponible : ' + e.message; }
    const row = x => '<tr style="border-top:1px solid #e3e8ef"><td style="padding:10px 8px;vertical-align:top"><b>' + esc(x.name) + '</b><br><span style="font-size:12px;color:#5b6879">Créée le ' + fdate(x.created_at) + '</span></td>' +
      '<td style="padding:10px 8px;vertical-align:top;font-size:13px">' + esc(STATUS[x.status] || x.status) + (x.status === 'trial' ? '<br><span style="color:#5b6879">jusqu’au ' + fdate(x.trial_ends_at) + '</span>' : '') + '</td>' +
      '<td style="padding:10px 8px;vertical-align:top;font-size:13px">' + (x.admins || []).map(esc).join('<br>') + '<br><span style="color:#5b6879">' + x.members + ' utilisateur(s)' + (x.seats ? ' / ' + x.seats : '') + '</span></td>' +
      '<td style="padding:10px 8px;vertical-align:top;font-size:13px">' + ((x.allowed_domains || []).length ? x.allowed_domains.map(esc).join(', ') : '<span style="color:#a85700">toutes adresses</span>') + '</td>' +
      '<td style="padding:10px 8px;vertical-align:top;text-align:right;white-space:nowrap"><button type="button" data-ed="' + esc(x.id) + '" style="' + GBTN + ';padding:7px 10px;font-size:13px">Modifier</button></td></tr>';
    const card = wide(screen(
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px"><h1 style="font-size:18px;margin:0">Console OnMyReview · super-administrateur</h1>' +
      '<div style="display:flex;gap:8px"><button type="button" id="omrConGo" style="' + PBTN + '">Ouvrir un espace</button><button type="button" id="omrConOut" style="' + GBTN + '">Se déconnecter</button></div></div>' +
      P_('Vous seul pouvez ouvrir l’espace d’une entreprise cliente. Vous y nommez son premier administrateur IAM, qui invite ensuite ses utilisateurs. Un compte qui n’a été invité dans aucune entreprise voit « Accès non autorisé ».') +
      ERR(err) + OK_(okMsg) +
      '<details' + (list.length ? '' : ' open') + ' style="border:1px solid #d3dbe5;border-radius:12px;padding:12px 14px;margin-bottom:16px"><summary style="font-weight:600;cursor:pointer">+ Créer une entreprise cliente</summary>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-top:12px">' +
      '<div><label style="' + LBL + '" for="saN">Nom de l’entreprise</label><input id="saN" maxlength="120" placeholder="ex. Société Exemple" style="' + INP + '"></div>' +
      '<div><label style="' + LBL + '" for="saE">Email de son administrateur IAM</label><input id="saE" type="email" placeholder="prenom.nom@client.fr" style="' + INP + '"></div>' +
      '<div><label style="' + LBL + '" for="saD">Domaines mail autorisés</label><input id="saD" placeholder="client.fr (vide = toutes adresses)" style="' + INP + '"></div>' +
      '<div><label style="' + LBL + '" for="saT">Jours d’essai</label><input id="saT" type="number" min="0" max="365" value="' + (C.trialDays || 30) + '" style="' + INP + '"></div></div>' +
      '<p style="margin:10px 0 12px;font-size:12.5px;color:#5b6879">Conseil : indiquez le domaine de l’entreprise (rempli d’office depuis l’email de l’administrateur). La base refusera alors toute adresse Gmail ou d’un autre domaine dans cet espace.</p>' +
      '<button type="button" id="saGo" style="' + PBTN + '">Créer l’entreprise</button></details>' +
      '<div style="overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:14px"><thead><tr style="text-align:left;font-size:12px;color:#5b6879;text-transform:uppercase;letter-spacing:.03em"><th style="padding:6px 8px">Entreprise</th><th style="padding:6px 8px">Statut</th><th style="padding:6px 8px">Administrateurs</th><th style="padding:6px 8px">Domaines</th><th></th></tr></thead><tbody>' +
      (list.length ? list.map(row).join('') : '<tr><td colspan="5" style="padding:12px 8px;color:#5b6879">Aucune entreprise pour le moment.</td></tr>') + '</tbody></table></div>'));
    return new Promise(resolve => {
      const q = id => card.querySelector(id);
      q('#omrConOut').onclick = () => signOut();
      q('#omrConGo').onclick = () => resolve(null);
      const e = q('#saE'), d = q('#saD');
      e.onchange = () => { if (!d.value.trim() && /@/.test(e.value) && !/@(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|orange|free|sfr|laposte|wanadoo)\./i.test(e.value)) d.value = e.value.trim().toLowerCase().split('@')[1]; };
      q('#saGo').onclick = async () => {
        const name = q('#saN').value.trim(), em = e.value.trim().toLowerCase(), doms = domList(d.value), days = parseInt(q('#saT').value, 10);
        if (name.length < 2) return q('#saN').focus();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return e.focus();
        q('#saGo').disabled = true;
        const { data: oid, error } = await sb.rpc('omr_sa_create_org', { p_name: name, p_admin_email: em, p_domains: doms, p_trial_days: isNaN(days) ? 30 : days });
        if (error) return resolve(consoleScreen('Création impossible : ' + error.message));
        const why = oid ? await sendInvite(oid, em) : 'organisation introuvable';
        resolve(consoleScreen('', 'Entreprise « ' + name + ' » créée. ' + (why ? 'Le mail d’invitation n’est pas parti (' + why + ') : prévenez ' + em + ' vous-même, avec le lien ' + location.origin + location.pathname + '.' : 'Mail d’invitation envoyé à ' + em + '.')));
      };
      card.querySelectorAll('button[data-ed]').forEach(b => b.onclick = () => resolve(editOrgScreen(list.find(x => x.id === b.dataset.ed))));
    });
  }
  function editOrgScreen(x, msg) {
    const toDate = v => v ? new Date(v).toISOString().slice(0, 10) : '';
    const html = '<h1 style="font-size:18px;margin:0 0 6px">' + esc(x.name) + '</h1>' + P_('Créée le ' + fdate(x.created_at) + ' par ' + esc(x.created_by) + '.') + ERR(msg) +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">' +
      '<div><label style="' + LBL + '" for="seS">Statut</label><select id="seS" style="' + INP + '">' + Object.keys(STATUS).map(k => '<option value="' + k + '"' + (k === x.status ? ' selected' : '') + '>' + STATUS[k] + '</option>').join('') + '</select></div>' +
      '<div><label style="' + LBL + '" for="seT">Fin de l’essai</label><input id="seT" type="date" value="' + toDate(x.trial_ends_at) + '" style="' + INP + '"></div>' +
      '<div><label style="' + LBL + '" for="seD">Domaines mail autorisés</label><input id="seD" value="' + esc((x.allowed_domains || []).join(', ')) + '" placeholder="vide = toutes adresses" style="' + INP + '"></div>' +
      '<div><label style="' + LBL + '" for="seP">Places (vide = illimité)</label><input id="seP" type="number" min="1" value="' + (x.seats || '') + '" style="' + INP + '"></div>' +
      '<div><label style="' + LBL + '" for="seA">Ajouter un administrateur IAM</label><input id="seA" type="email" placeholder="prenom.nom@client.fr" style="' + INP + '"></div></div>' +
      '<p style="margin:10px 0 12px;font-size:12.5px;color:#5b6879">« Suspendu » met l’espace en lecture seule. Administrateurs actuels : ' + ((x.admins || []).map(esc).join(', ') || 'aucun') + '.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" id="seGo" style="' + PBTN + '">Enregistrer</button><button type="button" id="seBack" style="' + GBTN + '">Retour</button></div>';
    const card = wide(screen(html));
    return new Promise(resolve => {
      const q = id => card.querySelector(id);
      q('#seBack').onclick = () => resolve(consoleScreen());
      q('#seGo').onclick = async () => {
        q('#seGo').disabled = true;
        const seats = parseInt(q('#seP').value, 10), t = q('#seT').value;
        const { error } = await sb.rpc('omr_sa_update_org', { p_org: x.id, p_status: q('#seS').value, p_trial_ends_at: t ? new Date(t + 'T23:59:59').toISOString() : null,
          p_domains: domList(q('#seD').value), p_seats: isNaN(seats) ? null : seats, p_clear_seats: isNaN(seats) });
        if (error) return resolve(editOrgScreen(x, 'Enregistrement impossible : ' + error.message));
        const adm = q('#seA').value.trim().toLowerCase();
        let extra = '';
        if (adm) { const r = await sb.rpc('omr_sa_add_admin', { p_org: x.id, p_email: adm }); if (r.error) return resolve(editOrgScreen(x, 'Administrateur non ajouté : ' + r.error.message));
          const why = await sendInvite(x.id, adm); extra = why ? ' Le mail d’invitation à ' + adm + ' n’est pas parti (' + why + ') : prévenez-le vous-même.' : ' Mail d’invitation envoyé à ' + adm + '.'; }
        resolve(consoleScreen('', 'Entreprise « ' + x.name + ' » mise à jour.' + extra));
      };
    });
  }

  /* Choix des données de départ d'une organisation neuve (exemple, vide, reprise de l'ancienne version) */
  async function legacyState() {
    try {
      const { data: h, error } = await sb.from('ws_docs').select('data').eq('path', 'ws/head').maybeSingle();
      if (error || !h) return null;
      const n = h.data.n || 1; let txt = '';
      for (let k = 0; k < n; k++) {
        const { data: c, error: e2 } = await sb.from('ws_docs').select('data').eq('path', 'ws/c' + k).maybeSingle();
        if (e2 || !c) return null; txt += c.data.d;
      }
      const st = JSON.parse(txt);
      let members = [];
      try { const { data: m } = await sb.from('members').select('*'); members = m || []; } catch (e) {}
      return { st, members };
    } catch (e) { return null; }
  }
  function seedScreen(legacy) {
    return new Promise(resolve => {
      const opt = (v, t, d, on) => '<label style="display:flex;gap:10px;align-items:flex-start;border:1px solid #d3dbe5;border-radius:10px;padding:10px 12px;margin-bottom:8px;cursor:pointer"><input type="radio" name="omrSeed" value="' + v + '"' + (on ? ' checked' : '') + ' style="margin-top:3px"><span><b style="font-size:14px">' + t + '</b><br><span style="font-size:13px;color:#5b6879">' + d + '</span></span></label>';
      const o = screen('<h1 style="font-size:18px;margin:0 0 6px">Votre espace est prêt</h1>' + P_('Avec quelles données voulez-vous commencer ?') +
        (legacy ? opt('legacy', 'Reprendre mes données actuelles', 'Les données et les utilisateurs autorisés de la version précédente d’OnMyReview sont copiés dans cet espace.', true) : '') +
        opt('sample', 'Données d’exemple', 'Une entreprise fictive pour découvrir l’outil. Vous pourrez tout effacer ensuite (Paramètres).', !legacy) +
        opt('empty', 'Espace vide', 'Vous importez directement votre référentiel RH et vos extractions applicatives.', false) +
        '<button type="button" id="omrSeedGo" style="' + PBTN + ';margin-top:6px">Continuer</button>');
      o.querySelector('#omrSeedGo').onclick = () => { const v = (o.querySelector('input[name=omrSeed]:checked') || {}).value || 'sample'; resolve(v); };
    });
  }

  function chooseOrgScreen(list) {
    return new Promise(resolve => {
      const o = screen('<h1 style="font-size:18px;margin:0 0 6px">Choisir une organisation</h1>' + P_('Votre compte a accès à plusieurs organisations.') +
        list.map(x => '<button type="button" data-o="' + esc(x.id) + '" style="' + GBTN + ';display:block;width:100%;text-align:left;margin-bottom:8px">' + esc(x.name) + '<br><span style="font-weight:400;font-size:12.5px;color:#5b6879">' + esc(statusLabel(x)) + '</span></button>').join('') +
        (superAdmin ? '<button type="button" id="omrNew" style="' + GBTN + ';margin-top:6px">Console OnMyReview (super-administrateur)</button>' : ''));
      o.querySelectorAll('button[data-o]').forEach(b => b.onclick = () => resolve(b.dataset.o));
      if (superAdmin) o.querySelector('#omrNew').onclick = () => resolve('__console');
    });
  }
  const fdate = d => d ? new Date(d).toLocaleDateString('fr-FR') : '';
  function daysLeft(o) { return Math.ceil((new Date(o.trial_ends_at).getTime() - Date.now()) / 864e5); }
  function statusLabel(o) {
    if (o.status === 'active') return 'Abonnement actif' + (o.paid_until ? ' jusqu’au ' + fdate(o.paid_until) : '');
    if (o.status === 'trial') return o.writable ? 'Essai gratuit : ' + Math.max(0, daysLeft(o)) + ' jour(s) restant(s)' : 'Essai terminé le ' + fdate(o.trial_ends_at) + ' : lecture seule';
    if (o.status === 'past_due') return o.writable ? 'Paiement en attente' : 'Paiement en retard : lecture seule';
    return 'Abonnement arrêté : lecture seule';
  }

  /* Stockage multi-organisations : une ligne par élément dans omr_records (voir store.js et supabase-v2.sql).
     La base ne renvoie que les lignes que le profil de l'utilisateur lui permet de voir, et refuse les écritures hors de son périmètre. */
  const USER_COLLS = new Set(['people', 'items', 'remediation', 'exceptions', 'attests', 'delegReqs', 'audit']);
  const SERVER_SET = new Set(['items', 'attests', 'exceptions', 'delegReqs', 'audit']);
  function makeStore(orgId) {
    const S = window.OMR_STORE;
    let mirror = new Map();
    let onRemote = null;
    const K = (c, i) => c + S.SEP + i;
    /* le miroir garde l'état de la base sous forme de texte : les modifications locales ne le touchent pas */
    const ent = r => ({ coll: r.coll, id: r.id, pos: r.pos || 0, json: S.canon(r.data) });
    async function fetchAll() {
      const rows = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from('omr_records').select('coll,id,pos,data').eq('org_id', orgId).order('coll').order('id').range(from, from + 999);
        if (error) throw error;
        rows.push(...data);
        if (data.length < 1000) break;
      }
      return rows;
    }
    return {
      async load() { const rows = await fetchAll(); mirror = new Map(rows.map(r => [K(r.coll, r.id), ent(r)])); return rows.length ? S.assemble(rows) : null; },
      current() { return mirror.size ? S.assemble([...mirror.values()].map(e => ({ coll: e.coll, id: e.id, pos: e.pos, data: JSON.parse(e.json) }))) : null; },
      /* Écrit les différences ; un profil non administrateur n'envoie que ce que la base peut accepter de lui. */
      async save(st, opt) {
        const admin = opt && opt.admin;
        const { put, del } = S.diff(mirror, S.decompose(st));
        const puts = admin ? put : put.filter(r => USER_COLLS.has(r.coll));
        const dels = admin ? del.filter(r => r.coll !== 'audit') : [];
        if (!puts.length && !dels.length) return 0;
        const CH = 250;
        for (let k = 0; k < Math.max(puts.length, 1); k += CH) {
          const chunk = puts.slice(k, k + CH);
          const d = k === 0 ? dels : [];
          if (!chunk.length && !d.length) break;
          const { error } = await sb.rpc('omr_put', { p_org: orgId, p_rows: chunk.map(r => ({ coll: r.coll, id: r.id, pos: r.pos, data: r.data })), p_del: d });
          if (error) throw new Error(error.message);
          chunk.forEach(r => mirror.set(K(r.coll, r.id), { coll: r.coll, id: r.id, pos: r.pos, json: r.json }));
          d.forEach(r => mirror.delete(K(r.coll, r.id)));
          /* La base fixe elle-même certaines valeurs (heure et auteur des décisions, du journal, des attestations ;
             avancement des revues) : on relit ces lignes pour que l'écran affiche la version enregistrée. */
          const back = chunk.filter(r => SERVER_SET.has(r.coll));
          if (back.length) {
            try {
              const { data: rows } = await sb.from('omr_records').select('coll,id,pos,data').eq('org_id', orgId)
                .in('coll', [...new Set(back.map(r => r.coll))]).in('id', back.map(r => r.id));
              let changed = false;
              (rows || []).forEach(r => { const e = ent(r), k = K(r.coll, r.id), cur = mirror.get(k); if (!cur || cur.json !== e.json) { mirror.set(k, e); changed = true; } });
              if (changed && onRemote) onRemote();
            } catch (e) { /* relecture facultative : la mise à jour en direct prendra le relais */ }
          }
        }
        return puts.length + dels.length;
      },
      async wipe() { const { error } = await sb.rpc('omr_wipe', { p_org: orgId }); if (error) throw new Error(error.message); mirror = new Map(); },
      subscribe(cb) {
        onRemote = cb;
        sb.channel('omr-' + orgId).on('postgres_changes', { event: '*', schema: 'public', table: 'omr_records', filter: 'org_id=eq.' + orgId }, p => {
          if (p.eventType === 'DELETE') { const o = p.old || {}; if (o.coll && o.id && mirror.delete(K(o.coll, o.id))) cb(); return; }
          const n = p.new; if (!n || !n.coll) return;
          const k = K(n.coll, n.id), cur = mirror.get(k);
          if (cur && cur.json === S.canon(n.data)) return;   // notre propre enregistrement
          mirror.set(k, ent(n)); cb();
        }).subscribe();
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
    if (location.search.includes('code=')) { let h = location.hash; try { h = h || sessionStorage.getItem('omr-hash') || ''; sessionStorage.removeItem('omr-hash'); } catch (e) {} history.replaceState(null, '', location.pathname + h); }
    const email = (user.email || '').toLowerCase();
    const loadOrgs = async () => { const { data, error } = await sb.rpc('omr_my_orgs'); if (error) throw new Error(/omr_my_orgs|function|schema cache/i.test(error.message) ? 'la base n’est pas à jour (script supabase-v2.sql à lancer)' : error.message); return data || []; };
    orgs = await loadOrgs();
    try { const r = await sb.rpc('omr_is_superadmin'); superAdmin = !r.error && r.data === true; } catch (e) { superAdmin = false; }
    let seed = null;
    /* Pas d'inscription libre : un compte qui n'a été invité dans aucune entreprise n'entre pas (la base le refuse aussi). */
    let showConsole = superAdmin && (!orgs.length || sessionStorage.getItem(CONK) === '1');
    try { sessionStorage.removeItem(CONK); } catch (e) {}
    if (!orgs.length && !superAdmin) { deniedScreen(user.email); return new Promise(() => {}); }
    let want = localStorage.getItem(ORGK) || '';
    for (;;) {
      if (showConsole) {
        await consoleScreen(); orgs = await loadOrgs(); showConsole = false;
        if (!orgs.length) { showConsole = true; continue; }
        want = orgs.length === 1 ? orgs[0].id : '';
      }
      if (orgs.find(x => x.id === want)) break;
      if (orgs.length === 1) { want = orgs[0].id; break; }
      want = await chooseOrgScreen(orgs);
      if (want === '__console') showConsole = true;
    }
    org = orgs.find(x => x.id === want);
    try { localStorage.setItem(ORGK, org.id); } catch (e) {}
    member = { email, roles: org.roles || [], person_id: org.person_id || null };
    /* Premier passage de l'administrateur dans un espace neuf (ouvert depuis la console) : choix des données de départ */
    let isEmpty = false;
    if (org.roles.includes('admin') && org.writable) {
      try { const { count, error } = await sb.from('omr_records').select('id', { count: 'exact', head: true }).eq('org_id', org.id); isEmpty = !error && count === 0; } catch (e) {}
    }
    if (isEmpty) {
      screen('<p style="margin:0;color:var(--mute,#5b6879)">Préparation de votre espace…</p>');
      const legacy = await legacyState();
      const v = await seedScreen(legacy);
      if (v === 'legacy' && legacy) {
        seed = legacy.st;
        for (const m of legacy.members) {
          if (!m.email || m.email === email) continue;
          try { await sb.from('omr_members').upsert({ org_id: org.id, email: m.email, roles: m.roles, person_id: m.person_id || null, name: m.name || null }); } catch (e) {}
        }
      } else seed = v;
    }
    sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') location.reload(); });
    hideScreen();
    return { db: makeStore(org.id), member, org, orgs, seed, email,
      name: (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || user.email };
  }
  function switchOrg() { try { localStorage.removeItem(ORGK); } catch (e) {} location.reload(); }
  function openConsole() { try { sessionStorage.setItem(CONK, '1'); } catch (e) {} location.reload(); }
  async function renameOrg(name) { const { error } = await sb.from('omr_orgs').update({ name }).eq('id', org.id); if (error) throw error; org.name = name; }
  function subscribeUrl() {
    const st = C.stripe || {};
    if (!st.paymentLink) return '';
    return st.paymentLink + (st.paymentLink.includes('?') ? '&' : '?') + 'client_reference_id=' + encodeURIComponent(org.id) + '&prefilled_email=' + encodeURIComponent(member.email);
  }
  function portalUrl() { const st = C.stripe || {}; return st.portalUrl ? st.portalUrl + (st.portalUrl.includes('?') ? '&' : '?') + 'prefilled_email=' + encodeURIComponent(member.email) : ''; }

  /* Gestion des utilisateurs autorisés (réservée aux administrateurs, contrôlé aussi par la base). */
  async function listMembers() { const { data, error } = await sb.from('omr_members').select('*').eq('org_id', org.id).order('email'); if (error) throw error; return data; }
  async function saveMember(m) { const { error } = await sb.from('omr_members').upsert(Object.assign({ org_id: org.id }, m)); if (error) throw error; }
  async function removeMember(email) { const { error } = await sb.from('omr_members').delete().eq('org_id', org.id).eq('email', email); if (error) throw error; }

  /* Relances réelles par mail : file d’attente « omr_outbox » de l’organisation, réglages et fonction « relances » (voir supabase-v2.sql). */
  const relances = {
    async getConfig() { const { data, error } = await sb.from('omr_relance_config').select('*').eq('org_id', org.id).maybeSingle(); if (error) throw error; return data || {}; },
    async setConfig(c) { const { error } = await sb.from('omr_relance_config').upsert(Object.assign({ org_id: org.id, updated_by: user.email, updated_at: new Date().toISOString() }, c)); if (error) throw error; },
    async list() { const { data, error } = await sb.from('omr_outbox').select('id,campaign_id,person_id,level,send_at,to_email,status,channels,error,sent_at').eq('org_id', org.id).order('send_at', { ascending: false }).limit(1000); if (error) throw error; return data || []; },
    /* Remplace les envois prévus (pas encore partis) par la nouvelle liste ; ne touche jamais à ce qui est déjà envoyé. */
    async replacePlanned(rows) {
      const { data: cur, error: e1 } = await sb.from('omr_outbox').select('id,status').eq('org_id', org.id); if (e1) throw e1;
      const keep = new Set((cur || []).filter(r => r.status === 'sent' || r.status === 'sending' || r.status === 'skipped').map(r => r.id));
      const { error: e2 } = await sb.from('omr_outbox').delete().eq('org_id', org.id).in('status', ['pending', 'error']); if (e2) throw e2;
      const fresh = rows.filter(r => !keep.has(r.id)).map(r => Object.assign({}, r, { org_id: org.id, created_by: user.email, status: 'pending', updated_at: new Date().toISOString() }));
      for (let k = 0; k < fresh.length; k += 200) { const { error } = await sb.from('omr_outbox').insert(fresh.slice(k, k + 200)); if (error) throw error; }
      return fresh.length;
    },
    async putFile(f) { const { error } = await sb.from('omr_outbox_files').upsert(Object.assign({ org_id: org.id, updated_at: new Date().toISOString() }, f)); if (error) throw error; },
    async upsertNow(rows) {
      const { error } = await sb.from('omr_outbox').upsert(rows.map(r => Object.assign({}, r, { org_id: org.id, created_by: user.email, status: 'pending', error: null, updated_at: new Date().toISOString() }))); if (error) throw error;
    },
    async call(body) {
      const { data, error } = await sb.functions.invoke('relances', { body: Object.assign({ org: org.id }, body) });
      if (error) { let m = error.message; try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch (e) {} throw new Error(m); }
      return data;
    }
  };

  window.OMR_AUTH = { invite: email => sendInvite(org.id, email), start, signOut, switchOrg, openConsole, renameOrg, subscribeUrl, portalUrl, statusLabel, daysLeft, listMembers, saveMember, removeMember, relances,
    get org() { return org; }, get orgs() { return orgs; }, get superAdmin() { return superAdmin; } };
}
}
