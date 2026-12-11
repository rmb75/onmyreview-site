// OnMyReview — fonction « stripe-webhook » (Supabase Edge Function), facultative.
// Met à jour l'abonnement d'une organisation quand Stripe signale un paiement, un renouvellement ou une résiliation.
// À créer dans Supabase > Edge Functions > Deploy a new function > Via Editor, nom : stripe-webhook,
// puis décocher « Verify JWT » (c'est Stripe qui appelle, la signature est vérifiée ici).
// Secrets à ajouter dans Edge Functions > Secrets :
//   STRIPE_WEBHOOK_SECRET  (whsec_…, donné par Stripe quand on crée le webhook)
//   STRIPE_SECRET_KEY      (sk_live_… ou sk_test_… ; sert à relire l'abonnement après le paiement)
// Le lien de paiement Stripe est ouvert par l'application avec client_reference_id = identifiant de l'organisation.
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});
const WH = Deno.env.get('STRIPE_WEBHOOK_SECRET') || '';
const SK = Deno.env.get('STRIPE_SECRET_KEY') || '';
type Row = Record<string, any>;

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function verify(payload: string, header: string) {
  const parts: Row = {};
  const v1: string[] = [];
  header.split(',').forEach((kv) => {
    const [k, v] = kv.split('=');
    if (k === 'v1') v1.push(v); else parts[k] = v;
  });
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 600) return false; // 10 minutes de tolérance
  const key = await crypto.subtle.importKey('raw', enc.encode(WH), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = hex(await crypto.subtle.sign('HMAC', key, enc.encode(t + '.' + payload)));
  return v1.some((s) => same(s, sig));
}

const STATUS: Row = { active: 'active', trialing: 'active', past_due: 'past_due', unpaid: 'past_due', canceled: 'canceled', incomplete_expired: 'canceled', paused: 'canceled' };
function periodEnd(sub: Row) {
  const s = sub.current_period_end || (sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].current_period_end);
  return s ? new Date(s * 1000).toISOString() : null;
}
async function getSub(id: string): Promise<Row | null> {
  if (!SK || !id) return null;
  const r = await fetch('https://api.stripe.com/v1/subscriptions/' + encodeURIComponent(id), { headers: { Authorization: 'Bearer ' + SK } });
  return r.ok ? await r.json() : null;
}
function subFields(sub: Row | null) {
  if (!sub) return {};
  return { status: STATUS[sub.status] || 'past_due', paid_until: periodEnd(sub), plan: 'abonnement' };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok');
  const payload = await req.text();
  if (!WH || !(await verify(payload, req.headers.get('Stripe-Signature') || ''))) return new Response('signature invalide', { status: 400 });
  const ev = JSON.parse(payload);
  const o = ev.data && ev.data.object || {};
  try {
    if (ev.type === 'checkout.session.completed') {
      const org = o.client_reference_id;
      if (!org) return new Response('sans organisation');
      const sub = await getSub(o.subscription);
      const upd: Row = Object.assign({ status: 'active', plan: 'abonnement', stripe_customer_id: o.customer || null, stripe_subscription_id: o.subscription || null }, subFields(sub));
      const { error } = await db.from('omr_orgs').update(upd).eq('id', org);
      if (error) throw error;
    } else if (ev.type === 'customer.subscription.updated' || ev.type === 'customer.subscription.deleted' || ev.type === 'customer.subscription.created') {
      const upd: Row = subFields(o);
      if (ev.type === 'customer.subscription.deleted') upd.status = 'canceled';
      let q = await db.from('omr_orgs').update(upd).eq('stripe_subscription_id', o.id).select('id');
      if (!q.error && (!q.data || !q.data.length) && o.customer) {
        q = await db.from('omr_orgs').update(Object.assign({ stripe_subscription_id: o.id }, upd)).eq('stripe_customer_id', o.customer).select('id');
      }
      if (q.error) throw q.error;
    } else if (ev.type === 'invoice.paid' && o.subscription) {
      const sub = await getSub(typeof o.subscription === 'string' ? o.subscription : o.subscription.id);
      if (sub) await db.from('omr_orgs').update(subFields(sub)).eq('stripe_subscription_id', sub.id);
    }
    return new Response(JSON.stringify({ received: true }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response('erreur : ' + String((e as Error).message || e), { status: 500 });
  }
});
