/* auth.js — connexion avec le compte d'entreprise (Microsoft Entra ID ou Google Workspace) via Supabase.
   Le MFA est imposé par le fournisseur d'identité de l'entreprise (accès conditionnel Entra ID, validation en deux étapes Google).
   Sans configuration (config.js vide), ce fichier ne fait rien et l'outil garde son fonctionnement local. */
'use strict';
{
const C = window.OMR_CONFIG || {};
if (C.url && C.key) {
  const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let sb = null, user = null, member = null, org = null, orgs = [];
  const ORGK = 'omr-org';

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
    const o = screen('<h1 style="font-size:18px;margin:0 0 6px">Accès non autorisé</h1>' + P_('Le compte <b>' + esc(email) + '</b> est bien reconnu par votre entreprise, mais il n’a pas encore accès à OnMyReview. Demandez à l’administrateur IAM de vous ajouter dans Paramètres &gt; Utilisateurs autorisés.') + '<button type="button" id="omrOut" style="' + PBTN + '">Changer de compte</button>');
    o.querySelector('#omrOut').onclick = () => signOut();
  }

  /* Inscription : création de l'espace de l'entreprise (organisation), avec période d'essai */
  function createOrgScreen(email, first, msg) {
    return new Promise(resolve => {
      const o = screen('<h1 style="font-size:18px;margin:0 0 6px">' + (first ? 'Créer l’espace de votre entreprise' : 'Nouvelle organisation') + '</h1>' +
        (first ? P_('Le compte <b>' + esc(email) + '</b> n’est rattaché à aucune entreprise sur OnMyReview. Si votre entreprise utilise déjà OnMyReview, demandez à son administrateur IAM de vous ajouter. Sinon, créez votre espace : vous en serez l’administrateur, avec ' + (C.trialDays || 30) + ' jours d’essai gratuit.') : P_('Chaque organisation a ses propres données et ses propres utilisateurs.')) +
        ERR(msg) +
        '<label style="display:block;font-size:13px;font-weight:600;margin-bottom:6px" for="omrOrgName">Nom de l’entreprise</label><input id="omrOrgName" maxlength="120" placeholder="ex. Société Exemple" style="width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid #d3dbe5;border-radius:10px;font:15px var(--ff,system-ui);margin-bottom:14px">' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" id="omrCreate" style="' + PBTN + '">Créer mon espace</button><button type="button" id="omrBack" style="' + GBTN + '">' + (first ? 'Changer de compte' : 'Retour') + '</button></div>');
      const inp = o.querySelector('#omrOrgName'); inp.focus();
      o.querySelector('#omrBack').onclick = () => first ? signOut() : resolve(null);
      const go = async () => {
        const name = inp.value.trim();
        if (name.length < 2) { inp.focus(); return; }
        o.querySelector('#omrCreate').disabled = true;
        const { data, error } = await sb.rpc('omr_create_org', { p_name: name });
        if (error) { resolve(createOrgScreen(email, first, 'Création impossible : ' + error.message)); return; }
        resolve(data);
      };
      o.querySelector('#omrCreate').onclick = go;
      inp.onkeydown = e => { if (e.key === 'Enter') go(); };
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
        '<button type="button" id="omrNew" style="' + GBTN + ';margin-top:6px">+ Créer une autre organisation</button>');
      o.querySelectorAll('button[data-o]').forEach(b => b.onclick = () => resolve(b.dataset.o));
      o.querySelector('#omrNew').onclick = () => resolve('__new');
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
  function makeStore(orgId) {
    const S = window.OMR_STORE;
    let mirror = new Map();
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
        }
        return puts.length + dels.length;
      },
      async wipe() { const { error } = await sb.rpc('omr_wipe', { p_org: orgId }); if (error) throw new Error(error.message); mirror = new Map(); },
      subscribe(cb) {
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
    if (location.search.includes('code=')) history.replaceState(null, '', location.pathname + location.hash);
    const email = (user.email || '').toLowerCase();
    const loadOrgs = async () => { const { data, error } = await sb.rpc('omr_my_orgs'); if (error) throw new Error(/omr_my_orgs|function|schema cache/i.test(error.message) ? 'la base n’est pas à jour (script supabase-v2.sql à lancer)' : error.message); return data || []; };
    orgs = await loadOrgs();
    let seed = null, created = null;
    if (!orgs.length) {
      if (C.signup === false) { deniedScreen(user.email); return new Promise(() => {}); }
      created = await createOrgScreen(email, true);
      orgs = await loadOrgs();
    }
    let want = created || localStorage.getItem(ORGK) || '';
    while (!orgs.find(x => x.id === want)) {
      if (orgs.length === 1) { want = orgs[0].id; break; }
      want = await chooseOrgScreen(orgs);
      if (want === '__new') { const n = await createOrgScreen(email, false); orgs = await loadOrgs(); want = n || ''; if (n) created = n; }
    }
    org = orgs.find(x => x.id === want);
    try { localStorage.setItem(ORGK, org.id); } catch (e) {}
    member = { email, roles: org.roles || [], person_id: org.person_id || null };
    if (created && org.roles.includes('admin')) {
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

  /* Relances réelles (mail + Teams) : file d’attente « omr_outbox » de l’organisation, réglages et fonction « relances » (voir supabase-v2.sql). */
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

  window.OMR_AUTH = { start, signOut, switchOrg, renameOrg, subscribeUrl, portalUrl, statusLabel, daysLeft, listMembers, saveMember, removeMember, relances,
    get org() { return org; }, get orgs() { return orgs; } };
}
}
