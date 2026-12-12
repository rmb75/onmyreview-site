// OnMyReview — fonction « relances » (Supabase Edge Function).
// Envoie les relances de revue par mail (Resend). Teams a été retiré : mail uniquement.
// À créer dans Supabase > Edge Functions > Deploy a new function > Via Editor, nom : relances,
// puis décocher « Verify JWT » (la fonction vérifie elle-même qui l'appelle).
// Secret à ajouter dans Edge Functions > Secrets : RESEND_API_KEY.
//
// Version multi-organisations (supabase-v2.sql) : chaque entreprise cliente a sa file d'envoi et ses réglages.
// Trois façons de l'appeler :
//  - { mode: 'cron', key }       : la planification (toutes les 15 min) envoie, organisation par organisation,
//                                  les relances dont l'heure est passée ;
//  - { mode: 'send', org, ids }  : un administrateur connecté de l'organisation envoie tout de suite des relances déjà déposées ;
//  - { mode: 'test', org }       : un administrateur connecté s'envoie un mail d'essai.
// Secret facultatif OMR_FROM_EMAIL : adresse d'expédition par défaut (ex. relances@onmyreview.com) si l'organisation n'en a pas.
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
const DEFAULT_FROM = Deno.env.get('OMR_FROM_EMAIL') || '';
const MAX_PER_RUN = 90; // l'offre gratuite de Resend accepte 100 mails par jour

type Row = Record<string, any>;
const emails = (s?: string | null) =>
  String(s || '').split(/[;,]/).map((x) => x.trim()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));

async function config(org: string) {
  const { data } = await db.from('omr_relance_config').select('*').eq('org_id', org).maybeSingle();
  const c: Row = data || {};
  if (!c.from_email) c.from_email = DEFAULT_FROM;
  return c;
}
function writable(o: Row) {
  const now = Date.now();
  return o.status === 'active' || (o.status === 'trial' && new Date(o.trial_ends_at).getTime() > now) ||
    (o.status === 'past_due' && (o.paid_until ? new Date(o.paid_until).getTime() : now) + 10 * 864e5 > now);
}

// --- Mail (Resend) ---
async function sendMail(cfg: Row, r: Row, org: string) {
  if (!RESEND) throw new Error('secret RESEND_API_KEY manquant');
  if (!cfg.from_email) throw new Error('adresse d’expédition non renseignée (Paramètres)');
  const name = String(r.sender_name || 'OnMyReview').replace(/[<>"]/g, '');
  let attachments;
  if (r.attach_key) {
    const { data: f } = await db.from('omr_outbox_files').select('name,b64').eq('org_id', org).eq('key', r.attach_key).maybeSingle();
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

// --- État des revues (pour ne pas relancer quelqu'un qui a fini entre-temps) ---
async function loadCampaigns(org: string, ids: string[]): Promise<Row> {
  const out: Row = {};
  for (const cid of [...new Set(ids)]) {
    const { data: c } = await db.from('omr_records').select('data').eq('org_id', org).eq('coll', 'campaigns').eq('id', cid).maybeSingle();
    if (!c) { out[cid] = null; continue; }
    const items: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data: page, error } = await db.from('omr_records').select('data').eq('org_id', org).eq('coll', 'items')
        .eq('data->>_cid', cid).range(from, from + 999);
      if (error) { out[cid] = undefined; break; }
      (page || []).forEach((p: Row) => items.push(p.data));
      if (!page || page.length < 1000) break;
    }
    if (out[cid] !== undefined || !(cid in out)) out[cid] = Object.assign({}, c.data, { items });
  }
  return out;
}
function stillPending(camps: Row | null, r: Row) {
  if (!camps) return true;
  const c = camps[r.campaign_id];
  if (c === undefined) return true; // état illisible : on envoie quand même
  if (!c || c.status !== 'active') return false;
  if (c.paused && c.paused[r.person_id]) return false;
  return (c.items || []).some((it: Row) => !it.done && it.steps && it.steps[it.stage] && it.steps[it.stage].reviewer === r.person_id);
}

async function deliver(org: string, cfg: Row, rows: Row[], camps: Row | null, check: boolean) {
  const out: Row[] = [];
  for (const r of rows) {
    // on « réserve » la ligne pour éviter un double envoi si deux exécutions se croisent
    const { data: got } = await db.from('omr_outbox').update({ status: 'sending', updated_at: new Date().toISOString() })
      .eq('org_id', org).eq('id', r.id).in('status', ['pending', 'error']).select('id');
    if (!got || !got.length) continue;
    if (check && !stillPending(camps, r)) {
      await db.from('omr_outbox').update({ status: 'skipped', error: 'plus rien à revoir', updated_at: new Date().toISOString() }).eq('org_id', org).eq('id', r.id);
      out.push({ id: r.id, status: 'skipped' });
      continue;
    }
    const done: string[] = [], errs: string[] = [];
    if (r.send_mail) { try { await sendMail(cfg, r, org); done.push('mail'); } catch (e) { errs.push(String((e as Error).message)); } }
    const status = done.length ? 'sent' : 'error';
    await db.from('omr_outbox').update({
      status, channels: done.join(' + ') || null, error: errs.join(' | ') || null,
      sent_at: done.length ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
    }).eq('org_id', org).eq('id', r.id);
    out.push({ id: r.id, status, channels: done.join(' + '), error: errs.join(' | ') || undefined });
  }
  return out;
}

async function callerIsAdmin(req: Request, org: string) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user || !data.user.email) return null;
  const email = data.user.email.toLowerCase();
  if (!org) return null;
  const { data: m } = await db.from('omr_members').select('roles,name').eq('org_id', org).eq('email', email).maybeSingle();
  if (!m || !(m.roles || []).includes('admin')) return null;
  const { data: o } = await db.from('omr_orgs').select('*').eq('id', org).maybeSingle();
  if (!o || !writable(o)) return null;
  return { email, name: m.name || email };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let body: Row = {};
  try { body = await req.json(); } catch (_) { /* corps vide */ }

  try {
    if (body.mode === 'cron') {
      const { data: ok } = await db.rpc('relances_check_key', { k: String(body.key || '') });
      if (!ok) return json({ error: 'clé de planification invalide' }, 401);
      const { data: cfgs } = await db.from('omr_relance_config').select('org_id').eq('auto_enabled', true);
      const results: Row = {};
      let budget = MAX_PER_RUN;
      for (const c of cfgs || []) {
        if (budget <= 0) break;
        const { data: o } = await db.from('omr_orgs').select('*').eq('id', c.org_id).maybeSingle();
        if (!o || !writable(o)) continue; // essai terminé ou abonnement arrêté : rien n'est envoyé
        const { data: rows } = await db.from('omr_outbox').select('*').eq('org_id', c.org_id).eq('status', 'pending')
          .lte('send_at', new Date().toISOString()).order('send_at').limit(budget);
        if (!rows || !rows.length) continue;
        budget -= rows.length;
        const cfg = await config(c.org_id);
        const camps = await loadCampaigns(c.org_id, rows.map((r: Row) => r.campaign_id));
        results[c.org_id] = await deliver(c.org_id, cfg, rows, camps, true);
      }
      return json({ ok: true, results });
    }

    const org = String(body.org || '');

    // Invitation : mail d'accès envoyé à une personne déjà autorisée dans l'organisation,
    // par un administrateur de cette organisation ou par le super-administrateur OnMyReview (console).
    if (body.mode === 'invite') {
      const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      const { data: u } = token ? await db.auth.getUser(token) : { data: null };
      const me = u && u.user && u.user.email ? u.user.email.toLowerCase() : '';
      if (!me || !org) return json({ error: 'connexion requise' }, 403);
      const { data: sa } = await db.from('omr_superadmins').select('email').eq('email', me).maybeSingle();
      const { data: mm } = await db.from('omr_members').select('roles,name').eq('org_id', org).eq('email', me).maybeSingle();
      if (!sa && !(mm && (mm.roles || []).includes('admin'))) return json({ error: 'réservé aux administrateurs de l’organisation' }, 403);
      const to = String(body.email || '').trim().toLowerCase();
      const { data: target } = await db.from('omr_members').select('email,roles').eq('org_id', org).eq('email', to).maybeSingle();
      if (!target) return json({ error: 'cette adresse n’est pas autorisée dans l’organisation' }, 400);
      const { data: o } = await db.from('omr_orgs').select('name').eq('id', org).maybeSingle();
      const orgName = (o && o.name) || 'votre entreprise';
      const url = /^https:\/\//.test(String(body.url || '')) ? String(body.url) : 'https://onmyreview.com/app/';
      const sender = (mm && mm.name) || (u!.user!.user_metadata && (u!.user!.user_metadata.full_name || u!.user!.user_metadata.name)) || me;
      const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
      const admin = (target.roles || []).includes('admin');
      const intro = admin
        ? 'Un espace OnMyReview a été ouvert pour ' + orgName + ', et vous en êtes l’administrateur IAM : vous pourrez y inviter vos utilisateurs.'
        : 'Vous avez désormais accès à OnMyReview, l’outil de revue des habilitations de ' + orgName + '.';
      const r = {
        to_email: to, reply_to: me, sender_name: sender,
        subject: 'Votre accès à OnMyReview – ' + orgName,
        html: '<p>Bonjour,</p><p>' + esc(intro) + '</p><p>Connectez-vous avec votre compte professionnel (' + esc(to) + ') : <a href="' + esc(url) + '">' + esc(url) + '</a></p><p>La validation en deux étapes (MFA) de votre entreprise vous sera demandée.</p><p>' + esc(sender) + '</p>',
        body: 'Bonjour,\n\n' + intro + '\n\nConnectez-vous avec votre compte professionnel (' + to + ') : ' + url + '\n\nLa validation en deux étapes (MFA) de votre entreprise vous sera demandée.\n\n' + sender,
      };
      await sendMail(await config(org), r, org);
      return json({ ok: true, sent: to });
    }

    const admin = await callerIsAdmin(req, org);
    if (!admin) return json({ error: 'réservé aux administrateurs connectés de l’organisation (abonnement actif)' }, 403);
    const cfg = await config(org);

    if (body.mode === 'send') {
      const ids: string[] = (body.ids || []).map(String).slice(0, MAX_PER_RUN);
      const { data: rows } = await db.from('omr_outbox').select('*').eq('org_id', org).in('id', ids);
      return json({ ok: true, results: await deliver(org, cfg, rows || [], null, false) });
    }

    if (body.mode === 'test') {
      const r = {
        to_email: admin.email, to_name: admin.name, reply_to: admin.email, sender_name: admin.name,
        subject: 'Test OnMyReview : envoi des relances',
        html: '<p>Bonjour,</p><p>Ceci est un message d’essai envoyé par OnMyReview. Si vous le lisez, l’envoi des relances par mail fonctionne.</p>',
        body: 'Bonjour,\n\nCeci est un message d’essai envoyé par OnMyReview. Si vous le lisez, l’envoi des relances par mail fonctionne.',
      };
      const res: Row = {};
      try { await sendMail(cfg, r, org); res.mail = 'envoyé à ' + admin.email; } catch (e) { res.mail = 'échec : ' + (e as Error).message; }
      return json({ ok: true, ...res });
    }
    return json({ error: 'mode inconnu' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
