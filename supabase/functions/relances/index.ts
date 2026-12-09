// OnMyReview — fonction « relances » (Supabase Edge Function).
// Envoie les relances de revue par mail (Resend) et par Teams (flux « Workflows » de Teams).
// À créer dans Supabase > Edge Functions > Deploy a new function > Via Editor, nom : relances,
// puis décocher « Verify JWT » (la fonction vérifie elle-même qui l'appelle).
// Secret à ajouter dans Edge Functions > Secrets : RESEND_API_KEY.
//
// Trois façons de l'appeler :
//  - { mode: 'cron', key }   : la planification (toutes les 15 min) envoie les relances dont l'heure est passée ;
//  - { mode: 'send', ids }   : un administrateur connecté envoie tout de suite des relances déjà déposées ;
//  - { mode: 'test' }        : un administrateur connecté s'envoie un mail et un message Teams d'essai.
// Les mails de lancement et de relance emportent en pièce jointe l'Excel de revue du réviseur (table outbox_files).
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});
const RESEND = Deno.env.get('RESEND_API_KEY') || '';
const MAX_PER_RUN = 90; // l'offre gratuite de Resend accepte 100 mails par jour

type Row = Record<string, any>;
const emails = (s?: string | null) =>
  String(s || '').split(/[;,]/).map((x) => x.trim()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));

async function config() {
  const { data } = await db.from('relance_config').select('*').eq('id', 1).maybeSingle();
  return data || {};
}

// --- Mail (Resend) ---
async function sendMail(cfg: Row, r: Row) {
  if (!RESEND) throw new Error('secret RESEND_API_KEY manquant');
  if (!cfg.from_email) throw new Error('adresse d’expédition non renseignée (Paramètres)');
  const name = String(r.sender_name || 'OnMyReview').replace(/[<>"]/g, '');
  let attachments;
  if (r.attach_key) {
    const { data: f } = await db.from('outbox_files').select('name,b64').eq('key', r.attach_key).maybeSingle();
    if (f) attachments = [{ filename: f.name, content: f.b64 }];
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RESEND, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: name + ' via OnMyReview <' + cfg.from_email + '>',
      to: emails(r.to_email),
      cc: emails(r.cc).length ? emails(r.cc) : undefined,
      reply_to: emails(r.reply_to).length ? emails(r.reply_to) : undefined,
      subject: r.subject,
      html: r.html,
      text: r.body,
      attachments,
    }),
  });
  if (!res.ok) throw new Error('mail refusé (' + res.status + ') : ' + (await res.text()).slice(0, 300));
}

// --- Teams (flux « Workflows » déclenché par un lien webhook) ---
function card(r: Row, toolUrl?: string) {
  const c: Row = {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard',
    version: '1.4',
    body: [{ type: 'TextBlock', text: r.teams_text || r.subject, wrap: true }],
  };
  if (toolUrl && /^https:\/\//.test(toolUrl)) c.actions = [{ type: 'Action.OpenUrl', title: 'Ouvrir mes revues', url: toolUrl }];
  return c;
}
async function sendTeams(cfg: Row, r: Row) {
  if (!cfg.teams_webhook) throw new Error('lien du flux Teams non renseigné (Paramètres)');
  const c = card(r, cfg.tool_url);
  const res = await fetch(cfg.teams_webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      // champs lus par le flux « message personnel » (voir le guide) :
      recipient: emails(r.to_email)[0] || '',
      recipientName: r.to_name || '',
      text: r.teams_text || '',
      subject: r.subject || '',
      card: c,
      // format standard : fonctionne aussi tel quel avec les modèles Teams « publier dans un canal / une conversation »
      type: 'message',
      attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: c }],
    }),
  });
  if (!res.ok) throw new Error('Teams refusé (' + res.status + ') : ' + (await res.text()).slice(0, 300));
}

// --- État de l'outil (pour ne pas relancer quelqu'un qui a fini entre-temps) ---
async function loadState(): Promise<Row | null> {
  const { data: head } = await db.from('ws_docs').select('data').eq('path', 'ws/head').maybeSingle();
  if (!head) return null;
  const n = head.data.n || 1;
  const { data: chunks } = await db.from('ws_docs').select('path,data').like('path', 'ws/c%');
  const by: Row = {};
  (chunks || []).forEach((c: Row) => (by[c.path] = c.data && c.data.d));
  let txt = '';
  for (let k = 0; k < n; k++) {
    if (by['ws/c' + k] == null) return null;
    txt += by['ws/c' + k];
  }
  return JSON.parse(txt);
}
function stillPending(st: Row | null, r: Row) {
  if (!st) return true; // état illisible : on envoie quand même
  const c = (st.campaigns || []).find((x: Row) => x.id === r.campaign_id);
  if (!c || c.status !== 'active') return false;
  if (c.paused && c.paused[r.person_id]) return false;
  return (c.items || []).some((it: Row) => !it.done && it.steps && it.steps[it.stage] && it.steps[it.stage].reviewer === r.person_id);
}

async function deliver(cfg: Row, rows: Row[], st: Row | null, check: boolean) {
  const out: Row[] = [];
  for (const r of rows) {
    // on « réserve » la ligne pour éviter un double envoi si deux exécutions se croisent
    const { data: got } = await db.from('outbox').update({ status: 'sending', updated_at: new Date().toISOString() })
      .eq('id', r.id).in('status', ['pending', 'error']).select('id');
    if (!got || !got.length) continue;
    if (check && !stillPending(st, r)) {
      await db.from('outbox').update({ status: 'skipped', error: 'plus rien à revoir', updated_at: new Date().toISOString() }).eq('id', r.id);
      out.push({ id: r.id, status: 'skipped' });
      continue;
    }
    const done: string[] = [], errs: string[] = [];
    if (r.send_mail) { try { await sendMail(cfg, r); done.push('mail'); } catch (e) { errs.push(String((e as Error).message)); } }
    if (r.send_teams && cfg.teams_webhook) { try { await sendTeams(cfg, r); done.push('Teams'); } catch (e) { errs.push(String((e as Error).message)); } }
    const status = done.length ? 'sent' : 'error';
    await db.from('outbox').update({
      status, channels: done.join(' + ') || null, error: errs.join(' | ') || null,
      sent_at: done.length ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
    }).eq('id', r.id);
    out.push({ id: r.id, status, channels: done.join(' + '), error: errs.join(' | ') || undefined });
  }
  return out;
}

async function callerIsAdmin(req: Request) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user || !data.user.email) return null;
  const email = data.user.email.toLowerCase();
  const { data: m } = await db.from('members').select('roles,name').eq('email', email).maybeSingle();
  return m && (m.roles || []).includes('admin') ? { email, name: m.name || email } : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let body: Row = {};
  try { body = await req.json(); } catch (_) { /* corps vide */ }

  try {
    if (body.mode === 'cron') {
      const { data: ok } = await db.rpc('relances_check_key', { k: String(body.key || '') });
      if (!ok) return json({ error: 'clé de planification invalide' }, 401);
      const cfg = await config();
      if (!cfg.auto_enabled) return json({ ok: true, info: 'envoi automatique désactivé' });
      const { data: rows } = await db.from('outbox').select('*').eq('status', 'pending')
        .lte('send_at', new Date().toISOString()).order('send_at').limit(MAX_PER_RUN);
      if (!rows || !rows.length) return json({ ok: true, sent: 0 });
      const st = await loadState();
      return json({ ok: true, results: await deliver(cfg, rows, st, true) });
    }

    const admin = await callerIsAdmin(req);
    if (!admin) return json({ error: 'réservé aux administrateurs connectés' }, 403);
    const cfg = await config();

    if (body.mode === 'send') {
      const ids: string[] = (body.ids || []).map(String).slice(0, MAX_PER_RUN);
      const { data: rows } = await db.from('outbox').select('*').in('id', ids);
      return json({ ok: true, results: await deliver(cfg, rows || [], null, false) });
    }

    if (body.mode === 'test') {
      const r = {
        to_email: admin.email, to_name: admin.name, reply_to: admin.email, sender_name: admin.name,
        subject: 'Test OnMyReview : envoi des relances',
        html: '<p>Bonjour,</p><p>Ceci est un message d’essai envoyé par OnMyReview. Si vous le lisez, l’envoi des relances par mail fonctionne.</p>',
        body: 'Bonjour,\n\nCeci est un message d’essai envoyé par OnMyReview. Si vous le lisez, l’envoi des relances par mail fonctionne.',
        teams_text: 'Test OnMyReview : si tu lis ce message, l’envoi des relances sur Teams fonctionne.',
      };
      const res: Row = {};
      try { await sendMail(cfg, r); res.mail = 'envoyé à ' + admin.email; } catch (e) { res.mail = 'échec : ' + (e as Error).message; }
      if (cfg.teams_webhook) { try { await sendTeams(cfg, r); res.teams = 'envoyé'; } catch (e) { res.teams = 'échec : ' + (e as Error).message; } }
      else res.teams = 'non configuré';
      return json({ ok: true, ...res });
    }
    return json({ error: 'mode inconnu' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
