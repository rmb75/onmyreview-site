-- OnMyReview v2 : plusieurs entreprises clientes dans une seule base, données découpées
-- et droits par profil vérifiés par la base elle-même (et non plus seulement à l'écran).
--
-- À coller une seule fois dans Supabase > SQL Editor > New query > Run. Rien à modifier.
-- Peut être relancé sans risque (il ne supprime rien). ⚠️ Si vous le relancez, relancez ensuite supabase-v4-securite.sql
-- (la v4 renforce les contrôles de la section 6, que ce script remettrait à leur version d'origine). Les anciennes tables (ws_docs, members,
-- outbox…) ne sont pas touchées : l'application propose de reprendre leurs données au premier lancement.
--
-- Principe de sécurité :
--  * chaque entreprise cliente = une « organisation » (omr_orgs) ; ses utilisateurs autorisés sont dans omr_members ;
--  * chaque donnée (personne, compte, accès à revoir, décision, journal…) est une ligne de omr_records,
--    étiquetée par la base (colonne tags) : application, titulaire, réviseurs… ;
--  * à chaque lecture, la base calcule ce que l'utilisateur connecté a le droit de voir :
--      admin IAM / RSSI et auditeur : tout ce qui concerne leur organisation ;
--      propriétaire d'application : les comptes, revues, remédiations et exceptions de ses applications ;
--      manager : les comptes et revues de son équipe (directe et indirecte) ;
--      tout utilisateur : les revues qui lui sont confiées et ses propres attestations ;
--      tous : l'annuaire (personnes), les applications, le catalogue des rôles, les campagnes (sans le détail) ;
--  * le journal d'audit ne peut être ni modifié ni supprimé (sauf effacement complet par un admin, lui-même tracé) ;
--  * une organisation dont l'essai est terminé (ou l'abonnement arrêté) passe en lecture seule.

-- 0. Adresse email du compte connecté (déjà créée par la v1, recréée ici au cas où)
create or replace function public.my_email() returns text
  language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

-- 1. Organisations (entreprises clientes) et abonnement
create table if not exists public.omr_orgs (
  id                     uuid primary key default gen_random_uuid(),
  name                   text not null check (length(btrim(name)) between 2 and 120),
  status                 text not null default 'trial' check (status in ('trial','active','past_due','canceled')),
  plan                   text not null default 'essai',
  seats                  int check (seats is null or seats > 0),   -- nombre maximum d'utilisateurs (vide = illimité)
  trial_ends_at          timestamptz not null default now() + interval '30 days',
  paid_until             timestamptz,
  stripe_customer_id     text,
  stripe_subscription_id text,
  created_by             text not null,
  created_at             timestamptz not null default now()
);

-- 2. Utilisateurs autorisés de chaque organisation et leurs profils
create table if not exists public.omr_members (
  org_id     uuid not null references public.omr_orgs(id) on delete cascade,
  email      text not null check (email = lower(email) and email like '%_@_%'),
  roles      text[] not null default '{manager}' check (roles <@ array['admin','owner','manager','auditor'] and cardinality(roles) > 0),
  person_id  text,     -- matricule dans le référentiel RH de l'outil (facultatif : sinon rapprochement par email)
  name       text,
  created_at timestamptz not null default now(),
  primary key (org_id, email)
);
create index if not exists omr_members_email on public.omr_members (email);

-- 3. Données de l'outil, une ligne par élément
create table if not exists public.omr_records (
  org_id     uuid not null references public.omr_orgs(id) on delete cascade,
  coll       text not null check (coll in ('meta','people','apps','roles','sod','accounts','campaigns','items','attests',
                                           'remediation','audit','reminders','exceptions','imports','autoQueue','team','delegReqs')),
  id         text not null,
  pos        double precision not null default 0,
  data       jsonb not null,
  tags       text[] not null default '{}',
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (org_id, coll, id)
);
create index if not exists omr_records_tags on public.omr_records using gin (tags);
create index if not exists omr_records_people_email on public.omr_records (org_id, lower(data ->> 'email')) where coll = 'people';
create index if not exists omr_records_people_mgr on public.omr_records (org_id, (data ->> 'manager')) where coll = 'people';
create index if not exists omr_records_apps on public.omr_records (org_id) where coll = 'apps';
create index if not exists omr_records_items_cid on public.omr_records (org_id, (data ->> '_cid')) where coll = 'items';

-- 4. Qui suis-je ? (organisations, profils et personne du référentiel RH du compte connecté)
create or replace function public.omr_writable(o public.omr_orgs) returns boolean
  language sql stable as $$
  select o.status = 'active'
      or (o.status = 'trial' and o.trial_ends_at > now())
      or (o.status = 'past_due' and coalesce(o.paid_until, now()) + interval '10 days' > now()) $$;

create or replace function public.omr_ctx() returns table(org_id uuid, roles text[], pid text, writable boolean)
  language sql stable security definer set search_path = public as $$
  select m.org_id, m.roles,
         coalesce(nullif(m.person_id, ''),
                  (select r.id from public.omr_records r
                    where r.org_id = m.org_id and r.coll = 'people' and lower(r.data ->> 'email') = m.email
                    order by r.id limit 1)),
         public.omr_writable(o)
    from public.omr_members m join public.omr_orgs o on o.id = m.org_id
   where public.my_email() <> '' and m.email = public.my_email() $$;

create or replace function public.omr_member_orgs() returns setof uuid
  language sql stable security definer set search_path = public as $$ select org_id from public.omr_ctx() $$;
create or replace function public.omr_readall_orgs() returns setof uuid
  language sql stable security definer set search_path = public as $$
  select org_id from public.omr_ctx() where roles && array['admin','auditor'] $$;
create or replace function public.omr_admin_orgs() returns setof uuid
  language sql stable security definer set search_path = public as $$
  select org_id from public.omr_ctx() where 'admin' = any(roles) $$;
create or replace function public.omr_admin_w_orgs() returns setof uuid
  language sql stable security definer set search_path = public as $$
  select org_id from public.omr_ctx() where 'admin' = any(roles) and writable $$;
create or replace function public.omr_writer_orgs() returns setof uuid
  language sql stable security definer set search_path = public as $$
  select org_id from public.omr_ctx() where roles && array['admin','owner','manager'] and writable $$;
create or replace function public.omr_member_w_orgs() returns setof uuid
  language sql stable security definer set search_path = public as $$
  select org_id from public.omr_ctx() where writable $$;

-- 5. Droits de lecture calculés : liste d'étiquettes que l'utilisateur connecté peut voir.
--    (calculée une fois par requête et gardée pendant la transaction)
create or replace function public.omr_grants() returns text[]
  language plpgsql stable security definer set search_path = public as $$
declare
  g text[] := '{}';
  m record;
  o text;
  k text := now()::text || '|' || pg_backend_pid() || '|' || public.my_email();
begin
  if current_setting('omr.gk', true) = k then
    return current_setting('omr.g', true)::text[];
  end if;
  for m in select * from public.omr_ctx() loop
    o := m.org_id::text || '/';
    g := g || (o || 'all');
    if coalesce(m.pid, '') <> '' then
      g := g || array[o || 'rev:' || m.pid, o || 'person:' || m.pid];
      if 'owner' = any(m.roles) then
        g := g || array(select o || 'app:' || r.id from public.omr_records r
                         where r.org_id = m.org_id and r.coll = 'apps'
                           and (r.data ->> 'owner' = m.pid or r.data ->> 'backup' = m.pid));
      end if;
      if 'manager' = any(m.roles) then
        g := g || array(
          with recursive t(pid) as (
            select r.id from public.omr_records r
             where r.org_id = m.org_id and r.coll = 'people' and r.data ->> 'manager' = m.pid
            union
            select r.id from public.omr_records r join t on r.data ->> 'manager' = t.pid
             where r.org_id = m.org_id and r.coll = 'people')
          select o || 'person:' || pid from t);
      end if;
      -- comptes des accès qu'on m'a confié à revoir (revue transférée, délégation…)
      g := g || array(select distinct o || 'acc:' || (r.data ->> 'accId') from public.omr_records r
                       where r.org_id = m.org_id and r.coll = 'items' and r.tags @> array[o || 'rev:' || m.pid]
                         and coalesce(r.data ->> 'accId', '') <> '');
    end if;
  end loop;
  perform set_config('omr.gk', k, true);
  perform set_config('omr.g', g::text, true);
  return g;
end $$;

-- Étiquettes qui donnent le droit de modifier (sans l'annuaire commun « all »)
create or replace function public.omr_wgrants() returns text[]
  language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(x), '{}') from unnest(public.omr_grants()) x where x not like '%/all' $$;

-- 6. Étiquetage automatique de chaque ligne et contrôles d'intégrité
create or replace function public.omr_records_before() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  o text := new.org_id::text || '/';
  d jsonb := new.data;
  t text[] := '{}';
  s jsonb;
  k int;
  me_pid text;
  is_admin boolean;
begin
  case new.coll
    when 'people' then t := array[o || 'all', o || 'person:' || new.id];
    when 'apps', 'roles', 'sod', 'campaigns', 'team' then t := array[o || 'all'];
    when 'meta' then if new.id in ('assign') then t := '{}'; else t := array[o || 'all']; end if;
    when 'accounts' then t := array[o || 'app:' || coalesce(d ->> 'appId', ''), o || 'person:' || coalesce(d ->> 'personId', ''), o || 'acc:' || new.id];
    when 'items' then
      t := array[o || 'app:' || coalesce(d ->> 'appId', ''), o || 'person:' || coalesce(d ->> 'personId', '')];
      if jsonb_typeof(d -> 'steps') = 'array' then
        t := t || array(select o || 'rev:' || coalesce(x ->> 'reviewer', '') from jsonb_array_elements(d -> 'steps') x);
      end if;
    when 'remediation' then t := array[o || 'app:' || coalesce(d ->> 'appId', ''), o || 'rev:' || coalesce(d ->> 'assignee', '')];
    when 'exceptions' then
      t := array[o || 'app:' || coalesce((select r.data ->> 'appId' from public.omr_records r
                                            where r.org_id = new.org_id and r.coll = 'accounts' and r.id = d ->> 'accId'), '')];
    when 'reminders' then t := array[o || 'rev:' || coalesce(d ->> 'to', '')];
    when 'attests' then t := array[o || 'rev:' || coalesce(d ->> 'pid', '')];
    when 'delegReqs' then t := array[o || 'rev:' || coalesce(d ->> 'by', ''), o || 'rev:' || coalesce(d ->> 'from', ''), o || 'rev:' || coalesce(d ->> 'to', '')];
    when 'audit' then t := array[o || 'rev:' || coalesce(d ->> 'actor', '')];
    else t := '{}';  -- imports, autoQueue : administrateurs et auditeurs seulement
  end case;
  new.tags := array(select distinct x from unnest(t) x where x !~ ':$');
  new.updated_by := nullif(public.my_email(), '');
  new.updated_at := now();

  -- Contrôles pour les utilisateurs qui ne sont pas administrateurs de l'organisation
  if tg_op = 'UPDATE' and public.my_email() <> '' then
    is_admin := new.org_id in (select public.omr_admin_orgs());
    if not is_admin then
      select c.pid into me_pid from public.omr_ctx() c where c.org_id = new.org_id;
      if new.coll = 'items' then
        if (old.data -> 'appId') is distinct from (d -> 'appId') or (old.data -> 'accId') is distinct from (d -> 'accId')
           or (old.data -> 'personId') is distinct from (d -> 'personId') or (old.data -> '_cid') is distinct from (d -> '_cid')
           or jsonb_array_length(coalesce(old.data -> 'steps', '[]')) <> jsonb_array_length(coalesce(d -> 'steps', '[]')) then
          raise exception 'OnMyReview : modification non autorisée de cet accès';
        end if;
        -- on ne peut toucher qu'aux étapes de revue qui nous sont confiées
        for s, k in select x, (n - 1)::int from jsonb_array_elements(coalesce(old.data -> 'steps', '[]')) with ordinality as e(x, n) loop
          if coalesce(s ->> 'reviewer', '') is distinct from coalesce(me_pid, '') and (d -> 'steps' -> k) is distinct from s then
            raise exception 'OnMyReview : seule la personne chargée de cette étape de revue peut la modifier';
          end if;
        end loop;
      elsif new.coll = 'people' then
        if (old.data -> 'email') is distinct from (d -> 'email') or (old.data -> 'id') is distinct from (d -> 'id')
           or ((old.data -> 'manager') is distinct from (d -> 'manager') and coalesce(d ->> 'manager', '') <> '') then
          raise exception 'OnMyReview : seul un administrateur peut changer le manager ou l''email d''une personne';
        end if;
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists omr_records_before on public.omr_records;
create trigger omr_records_before before insert or update on public.omr_records
  for each row execute function public.omr_records_before();

-- 7. Règles de sécurité (RLS)
alter table public.omr_orgs enable row level security;
alter table public.omr_members enable row level security;
alter table public.omr_records enable row level security;

drop policy if exists "membre voit son organisation" on public.omr_orgs;
create policy "membre voit son organisation" on public.omr_orgs for select to authenticated
  using (id in (select public.omr_member_orgs()));
drop policy if exists "admin renomme son organisation" on public.omr_orgs;
create policy "admin renomme son organisation" on public.omr_orgs for update to authenticated
  using (id in (select public.omr_admin_orgs())) with check (id in (select public.omr_admin_orgs()));

drop policy if exists "membres visibles" on public.omr_members;
create policy "membres visibles" on public.omr_members for select to authenticated
  using (email = public.my_email() or org_id in (select public.omr_admin_orgs()));
drop policy if exists "admin gère les membres" on public.omr_members;
create policy "admin gère les membres" on public.omr_members for all to authenticated
  using (org_id in (select public.omr_admin_w_orgs())) with check (org_id in (select public.omr_admin_w_orgs()));

drop policy if exists "lecture selon le profil" on public.omr_records;
create policy "lecture selon le profil" on public.omr_records for select to authenticated
  using (org_id in (select public.omr_readall_orgs()) or tags && (select public.omr_grants()));

drop policy if exists "admin ajoute" on public.omr_records;
create policy "admin ajoute" on public.omr_records for insert to authenticated
  with check (org_id in (select public.omr_admin_w_orgs()));
drop policy if exists "admin modifie" on public.omr_records;
create policy "admin modifie" on public.omr_records for update to authenticated
  using (coll <> 'audit' and org_id in (select public.omr_admin_w_orgs()))
  with check (org_id in (select public.omr_admin_w_orgs()));
drop policy if exists "admin supprime" on public.omr_records;
create policy "admin supprime" on public.omr_records for delete to authenticated
  using (coll <> 'audit' and org_id in (select public.omr_admin_w_orgs()));

-- propriétaires et managers : décisions, équipe, remédiation de leurs applications, attestations
drop policy if exists "utilisateur modifie son périmètre" on public.omr_records;
create policy "utilisateur modifie son périmètre" on public.omr_records for update to authenticated
  using (coll in ('people','items','remediation','attests') and org_id in (select public.omr_writer_orgs())
         and tags && (select public.omr_wgrants()))
  with check (org_id in (select public.omr_writer_orgs()));
drop policy if exists "utilisateur ajoute dans son périmètre" on public.omr_records;
create policy "utilisateur ajoute dans son périmètre" on public.omr_records for insert to authenticated
  with check ((coll in ('attests','delegReqs','remediation','exceptions') and org_id in (select public.omr_writer_orgs())
               and tags && (select public.omr_wgrants()))
           or (coll = 'audit' and org_id in (select public.omr_member_w_orgs()) and tags && (select public.omr_wgrants())));

-- 8. Enregistrement groupé (une requête pour plusieurs lignes ; les règles ci-dessus s'appliquent ligne par ligne)
create or replace function public.omr_put(p_org uuid, p_rows jsonb default '[]', p_del jsonb default '[]') returns int
  language plpgsql security invoker set search_path = public as $$
declare r jsonb; n int; c int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]')) loop
    if r ->> 'coll' = 'audit' then
      insert into public.omr_records (org_id, coll, id, pos, data)
      values (p_org, 'audit', r ->> 'id', coalesce((r ->> 'pos')::float8, 0), r -> 'data')
      on conflict (org_id, coll, id) do nothing;
    else
      update public.omr_records set data = r -> 'data', pos = coalesce((r ->> 'pos')::float8, pos)
       where org_id = p_org and coll = r ->> 'coll' and id = r ->> 'id';
      get diagnostics n = row_count;
      if n = 0 then
        insert into public.omr_records (org_id, coll, id, pos, data)
        values (p_org, r ->> 'coll', r ->> 'id', coalesce((r ->> 'pos')::float8, 0), r -> 'data');
      end if;
    end if;
    c := c + 1;
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_del, '[]')) loop
    delete from public.omr_records where org_id = p_org and coll = r ->> 'coll' and id = r ->> 'id';
  end loop;
  return c;
end $$;

-- 9. Effacement complet des données d'une organisation (admin), tracé dans un nouveau journal
create or replace function public.omr_wipe(p_org uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare who text := public.my_email(); pid text;
begin
  if p_org not in (select public.omr_admin_w_orgs()) then raise exception 'réservé aux administrateurs'; end if;
  select c.pid into pid from public.omr_ctx() c where c.org_id = p_org;
  delete from public.omr_records where org_id = p_org;
  insert into public.omr_records (org_id, coll, id, pos, data) values (p_org, 'audit', 'L' || replace(gen_random_uuid()::text, '-', ''), 0,
    jsonb_build_object('id', 'Lw' || floor(extract(epoch from now()) * 1000)::bigint, 'ts', floor(extract(epoch from now()) * 1000)::bigint,
      'actor', coalesce(pid, ''), 'action', 'Données', 'detail', 'Effacement complet des données par ' || who, 'campaignId', ''));
end $$;

-- 10. Mes organisations, création d'une organisation (inscription), contrôle des places
create or replace function public.omr_my_orgs() returns table(id uuid, name text, status text, plan text, trial_ends_at timestamptz,
                                                              paid_until timestamptz, seats int, writable boolean, roles text[], person_id text)
  language sql stable security definer set search_path = public as $$
  select o.id, o.name, o.status, o.plan, o.trial_ends_at, o.paid_until, o.seats, c.writable, c.roles, c.pid
    from public.omr_ctx() c join public.omr_orgs o on o.id = c.org_id order by o.created_at $$;

create or replace function public.omr_create_org(p_name text) returns uuid
  language plpgsql security definer set search_path = public as $$
declare who text := public.my_email(); oid uuid; nm text;
begin
  if who = '' then raise exception 'connexion requise'; end if;
  if (select count(*) from public.omr_orgs where created_by = who) >= 3 then
    raise exception 'Limite atteinte : 3 organisations par compte. Contactez OnMyReview.';
  end if;
  insert into public.omr_orgs (name, created_by) values (btrim(p_name), who) returning omr_orgs.id into oid;
  nm := coalesce(auth.jwt() -> 'user_metadata' ->> 'full_name', auth.jwt() -> 'user_metadata' ->> 'name');
  insert into public.omr_members (org_id, email, roles, name) values (oid, who, '{admin}', nm);
  return oid;
end $$;

create or replace function public.omr_members_check() returns trigger
  language plpgsql security definer set search_path = public as $$
declare s int; n int; oid uuid := coalesce(new.org_id, old.org_id);
begin
  if tg_op = 'INSERT' then
    select seats into s from public.omr_orgs where id = oid;
    if s is not null and (select count(*) from public.omr_members where org_id = oid) >= s then
      raise exception 'Nombre maximum d''utilisateurs atteint pour votre abonnement (%)', s;
    end if;
  end if;
  if tg_op in ('UPDATE', 'DELETE') and 'admin' = any(old.roles) and (tg_op = 'DELETE' or not ('admin' = any(new.roles))) then
    select count(*) into n from public.omr_members where org_id = oid and 'admin' = any(roles) and email <> old.email;
    if n = 0 and exists (select 1 from public.omr_orgs where id = oid) then
      raise exception 'Il faut garder au moins un administrateur dans l''organisation';
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists omr_members_check on public.omr_members;
create trigger omr_members_check before insert or update or delete on public.omr_members
  for each row execute function public.omr_members_check();

-- 11. Droits d'accès des comptes connectés (les règles ci-dessus filtrent ensuite qui voit quoi)
grant select, update (name) on public.omr_orgs to authenticated;
grant select, insert, update, delete on public.omr_members to authenticated;
grant select, insert, update, delete on public.omr_records to authenticated;
grant execute on function public.my_email(), public.omr_ctx(), public.omr_member_orgs(), public.omr_readall_orgs(),
  public.omr_admin_orgs(), public.omr_admin_w_orgs(), public.omr_writer_orgs(), public.omr_member_w_orgs(),
  public.omr_grants(), public.omr_wgrants(), public.omr_put(uuid, jsonb, jsonb), public.omr_wipe(uuid),
  public.omr_my_orgs(), public.omr_create_org(text) to authenticated;
revoke execute on function public.omr_put(uuid, jsonb, jsonb), public.omr_wipe(uuid), public.omr_create_org(text),
  public.omr_my_orgs(), public.omr_grants() from anon;
grant all on public.omr_orgs, public.omr_members, public.omr_records to service_role;

-- 12. Mise à jour en direct quand un autre utilisateur enregistre (chacun ne reçoit que ce qu'il a le droit de voir)
do $$ begin
  alter publication supabase_realtime add table public.omr_records;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- =====================================================================================
-- 13. Relances par mail, par organisation (remplacent outbox / outbox_files / relance_config de la v1)
create table if not exists public.omr_outbox (
  org_id      uuid not null references public.omr_orgs(id) on delete cascade,
  id          text not null,                -- campagne|réviseur|niveau
  campaign_id text not null,
  person_id   text not null,
  level       text not null,
  send_at     timestamptz not null,
  to_email    text not null,
  to_name     text,
  cc          text,
  reply_to    text,
  sender_name text,
  subject     text,
  html        text,
  body        text,
  send_mail   boolean not null default true,
  status      text not null default 'pending' check (status in ('pending','sending','sent','error','skipped')),
  channels    text,                         -- canal réellement utilisé : mail
  error       text,
  sent_at     timestamptz,
  attach_key  text,
  created_by  text,
  updated_at  timestamptz not null default now(),
  primary key (org_id, id)
);
create index if not exists omr_outbox_due on public.omr_outbox (status, send_at);

create table if not exists public.omr_outbox_files (
  org_id     uuid not null references public.omr_orgs(id) on delete cascade,
  key        text not null,
  name       text not null,
  b64        text not null,
  sig        text,
  updated_at timestamptz not null default now(),
  primary key (org_id, key)
);

create table if not exists public.omr_relance_config (
  org_id        uuid primary key references public.omr_orgs(id) on delete cascade,
  auto_enabled  boolean not null default false,
  from_email    text,
  tool_url      text,
  updated_by    text,
  updated_at    timestamptz not null default now()
);

alter table public.omr_outbox enable row level security;
alter table public.omr_outbox_files enable row level security;
alter table public.omr_relance_config enable row level security;

drop policy if exists "admin lit les relances" on public.omr_outbox;
create policy "admin lit les relances" on public.omr_outbox for select to authenticated using (org_id in (select public.omr_admin_orgs()));
drop policy if exists "admin gère les relances" on public.omr_outbox;
create policy "admin gère les relances" on public.omr_outbox for all to authenticated
  using (org_id in (select public.omr_admin_w_orgs())) with check (org_id in (select public.omr_admin_w_orgs()));
drop policy if exists "admin gère les pièces jointes" on public.omr_outbox_files;
create policy "admin gère les pièces jointes" on public.omr_outbox_files for all to authenticated
  using (org_id in (select public.omr_admin_w_orgs())) with check (org_id in (select public.omr_admin_w_orgs()));
drop policy if exists "admin lit les réglages" on public.omr_relance_config;
create policy "admin lit les réglages" on public.omr_relance_config for select to authenticated using (org_id in (select public.omr_admin_orgs()));
drop policy if exists "admin gère les réglages" on public.omr_relance_config;
create policy "admin gère les réglages" on public.omr_relance_config for all to authenticated
  using (org_id in (select public.omr_admin_w_orgs())) with check (org_id in (select public.omr_admin_w_orgs()));

grant select, insert, update, delete on public.omr_outbox, public.omr_outbox_files to authenticated;
grant select, insert, update on public.omr_relance_config to authenticated;
grant all on public.omr_outbox, public.omr_outbox_files, public.omr_relance_config to service_role;

-- Clé secrète de la planification (déjà créée si supabase-relances.sql a été lancé)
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

-- Toutes les 15 minutes, la fonction « relances » envoie ce qui est dû, organisation par organisation.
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
    timeout_milliseconds := 120000
  );
  $job$
);
