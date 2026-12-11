-- ⚠️ VERSION 1. Remplacée par la partie « Relances » de supabase-v2.sql (tables omr_outbox, omr_relance_config…). Ne plus la lancer.
-- OnMyReview : envoi réel des relances (mail + Teams) et relances automatiques.
-- À coller une seule fois dans Supabase > SQL Editor > New query > Run,
-- APRÈS supabase-setup.sql et APRÈS avoir créé la fonction « relances » (Edge Functions).
-- Rien à modifier dans ce fichier.

-- 1. File d'attente des relances : l'application y dépose les messages prévus (date, destinataire, textes),
--    la fonction « relances » les envoie à l'heure prévue puis note le résultat.
create table if not exists public.outbox (
  id          text primary key,            -- campagne|réviseur|niveau
  campaign_id text not null,
  person_id   text not null,
  level       text not null,               -- Rappel, Relance 1, Relance 2, Escalade
  send_at     timestamptz not null,
  to_email    text not null,
  to_name     text,
  cc          text,
  reply_to    text,                        -- l'administrateur : les réponses arrivent chez lui
  sender_name text,
  subject     text,
  html        text,
  body        text,
  teams_text  text,
  send_mail   boolean not null default true,
  send_teams  boolean not null default true,
  status      text not null default 'pending' check (status in ('pending','sending','sent','error','skipped')),
  channels    text,                        -- canaux réellement utilisés : mail, Teams
  error       text,
  sent_at     timestamptz,
  attach_key  text,                        -- pièce jointe : l'Excel de revue du réviseur (table outbox_files)
  created_by  text,
  updated_at  timestamptz not null default now()
);
alter table public.outbox add column if not exists attach_key text;

-- 1 bis. Excel de revue de chaque réviseur (campagne|réviseur), joint aux mails de lancement et de relance.
create table if not exists public.outbox_files (
  key        text primary key,
  name       text not null,
  b64        text not null,                -- contenu du fichier .xlsx encodé en base64
  sig        text,
  updated_at timestamptz not null default now()
);
create index if not exists outbox_due on public.outbox (status, send_at);

-- 2. Réglages d'envoi (une seule ligne) : adresse d'expédition, lien du flux Teams, envoi automatique actif ou non.
create table if not exists public.relance_config (
  id            int primary key default 1 check (id = 1),
  auto_enabled  boolean not null default false,
  from_email    text,                      -- ex. relances@onmyreview.com (domaine vérifié chez Resend)
  teams_webhook text,                      -- lien du flux « Workflows » de Teams (facultatif)
  tool_url      text,
  updated_by    text,
  updated_at    timestamptz not null default now()
);
insert into public.relance_config (id) values (1) on conflict (id) do nothing;

-- 3. Seuls les administrateurs voient et gèrent les relances et leurs réglages.
alter table public.outbox enable row level security;
alter table public.relance_config enable row level security;
alter table public.outbox_files enable row level security;

drop policy if exists "admin gère les pièces jointes" on public.outbox_files;
create policy "admin gère les pièces jointes" on public.outbox_files for all to authenticated
  using ('admin' = any(public.my_roles())) with check ('admin' = any(public.my_roles()));

drop policy if exists "admin gère la file des relances" on public.outbox;
create policy "admin gère la file des relances" on public.outbox for all to authenticated
  using ('admin' = any(public.my_roles())) with check ('admin' = any(public.my_roles()));

drop policy if exists "admin gère les réglages de relance" on public.relance_config;
create policy "admin gère les réglages de relance" on public.relance_config for all to authenticated
  using ('admin' = any(public.my_roles())) with check ('admin' = any(public.my_roles()));

grant select, insert, update, delete on public.outbox to authenticated;
grant select, insert, update on public.relance_config to authenticated;
grant select, insert, update, delete on public.outbox_files to authenticated;
grant all on public.outbox, public.relance_config, public.outbox_files to service_role;
grant select on public.ws_docs, public.members to service_role;

-- 4. Clé secrète qui autorise la planification à déclencher la fonction (générée ici, rien à copier).
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'relances_cron_key') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'relances_cron_key');
  end if;
end $$;

create or replace function public.relances_check_key(k text) returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists (select 1 from vault.decrypted_secrets where name = 'relances_cron_key' and decrypted_secret = k) $$;
revoke all on function public.relances_check_key(text) from public, anon, authenticated;
grant execute on function public.relances_check_key(text) to service_role;

-- 5. Planification : toutes les 15 minutes, la fonction envoie les relances dont l'heure est passée.
select cron.unschedule('omr-relances') where exists (select 1 from cron.job where jobname = 'omr-relances');
select cron.schedule(
  'omr-relances',
  '*/15 * * * *',
  $job$
  select net.http_post(
    url := 'https://ppfzsekvkisncibwihtt.supabase.co/functions/v1/relances',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('mode', 'cron', 'key',
      (select decrypted_secret from vault.decrypted_secrets where name = 'relances_cron_key')),
    timeout_milliseconds := 60000
  );
  $job$
);
