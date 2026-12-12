-- OnMyReview v3 : plus de création d'espace en libre-service (lutte contre la fraude).
--
-- À coller une seule fois dans Supabase > SQL Editor > New query > Run, APRÈS supabase-v2.sql.
-- Rien à modifier. Peut être relancé sans risque (il ne supprime aucune donnée).
--
-- Ce que fait ce script :
--  1. crée le rôle « super-administrateur OnMyReview » (la personne qui ouvre les espaces clients) ;
--     le premier super-administrateur est la personne qui a créé la toute première organisation (vous) ;
--  2. supprime la création d'organisation par n'importe quel compte connecté : seule la console
--     du super-administrateur peut créer une entreprise et son premier administrateur IAM ;
--  3. permet de limiter chaque entreprise à ses domaines mail (ex. client.fr) : la base refuse alors
--     d'ajouter un utilisateur avec une autre adresse (Gmail, etc.) ;
--  4. prépare un contrôle à la connexion (facultatif, à activer dans Authentication > Hooks) :
--     un compte Google ou Microsoft qui n'a été invité dans aucune entreprise est refusé dès la connexion.
--  Rappel : seuls les comptes listés dans omr_members voient des données (déjà vrai depuis la v2).

-- 1. Super-administrateurs OnMyReview
create table if not exists public.omr_superadmins (
  email      text primary key check (email = lower(email) and email like '%_@_%'),
  created_at timestamptz not null default now()
);
alter table public.omr_superadmins enable row level security;
revoke all on public.omr_superadmins from anon, authenticated;
grant all on public.omr_superadmins to service_role;

-- Premier super-administrateur : le créateur de la plus ancienne organisation (vous).
insert into public.omr_superadmins (email)
select lower(created_by) from public.omr_orgs order by created_at limit 1
on conflict do nothing;

create or replace function public.omr_is_superadmin() returns boolean
  language sql stable security definer set search_path = public as $$
  select public.my_email() <> '' and exists (select 1 from public.omr_superadmins s where s.email = public.my_email()) $$;

-- 2. Domaines mail autorisés par entreprise (vide = toutes les adresses)
alter table public.omr_orgs add column if not exists allowed_domains text[] not null default '{}';

create or replace function public.omr_email_allowed(p_org uuid, p_email text) returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce(cardinality(o.allowed_domains), 0) = 0
      or exists (select 1 from public.omr_superadmins s where s.email = lower(p_email))
      or exists (select 1 from unnest(o.allowed_domains) d
                  where split_part(lower(p_email), '@', 2) = d or split_part(lower(p_email), '@', 2) like '%.' || d)
    from public.omr_orgs o where o.id = p_org $$;

create or replace function public.omr_norm_domains(p text[]) returns text[]
  language sql immutable as $$
  select coalesce(array_agg(distinct d order by d), '{}')
    from (select lower(btrim(regexp_replace(x, '^.*@', ''))) d from unnest(coalesce(p, '{}')) x) t
   where d ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' $$;

-- Contrôles à l'ajout d'un utilisateur : nombre de places, domaine mail, au moins un administrateur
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
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.email is distinct from old.email) then
    if not public.omr_email_allowed(oid, new.email) then
      raise exception 'Adresse refusée : seules les adresses de votre entreprise (%) peuvent être ajoutées',
        (select array_to_string(allowed_domains, ', ') from public.omr_orgs where id = oid);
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

-- 3. Fin de l'inscription libre : l'ancienne fonction de création est supprimée
drop function if exists public.omr_create_org(text);

-- « Mes organisations » renvoie aussi les domaines autorisés
drop function if exists public.omr_my_orgs();
create function public.omr_my_orgs() returns table(id uuid, name text, status text, plan text, trial_ends_at timestamptz,
                                                   paid_until timestamptz, seats int, writable boolean, roles text[], person_id text,
                                                   allowed_domains text[])
  language sql stable security definer set search_path = public as $$
  select o.id, o.name, o.status, o.plan, o.trial_ends_at, o.paid_until, o.seats, c.writable, c.roles, c.pid, o.allowed_domains
    from public.omr_ctx() c join public.omr_orgs o on o.id = c.org_id order by o.created_at $$;

-- 4. Console du super-administrateur
create or replace function public.omr_sa_check() returns void
  language plpgsql stable security definer set search_path = public as $$
begin
  if not public.omr_is_superadmin() then raise exception 'Réservé au super-administrateur OnMyReview'; end if;
end $$;

create or replace function public.omr_sa_orgs() returns table(id uuid, name text, status text, trial_ends_at timestamptz, paid_until timestamptz,
                                                              seats int, allowed_domains text[], created_at timestamptz, created_by text,
                                                              members int, admins text[], is_member boolean)
  language plpgsql stable security definer set search_path = public as $$
begin
  perform public.omr_sa_check();
  return query
  select o.id, o.name, o.status, o.trial_ends_at, o.paid_until, o.seats, o.allowed_domains, o.created_at, o.created_by,
         (select count(*)::int from public.omr_members m where m.org_id = o.id),
         coalesce((select array_agg(m.email order by m.email) from public.omr_members m where m.org_id = o.id and 'admin' = any(m.roles)), '{}'),
         exists (select 1 from public.omr_members m where m.org_id = o.id and m.email = public.my_email())
    from public.omr_orgs o order by o.created_at desc;
end $$;

-- Crée une entreprise cliente et son premier administrateur IAM (qui pourra ensuite inviter ses utilisateurs)
create or replace function public.omr_sa_create_org(p_name text, p_admin_email text, p_domains text[] default '{}',
                                                    p_trial_days int default 30, p_seats int default null) returns uuid
  language plpgsql security definer set search_path = public as $$
declare oid uuid; em text := lower(btrim(coalesce(p_admin_email, '')));
begin
  perform public.omr_sa_check();
  if length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Nom de l''entreprise trop court'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Adresse de l''administrateur invalide'; end if;
  if coalesce(p_trial_days, 30) not between 0 and 365 then raise exception 'Durée d''essai invalide (0 à 365 jours)'; end if;
  insert into public.omr_orgs (name, created_by, allowed_domains, trial_ends_at, seats)
  values (btrim(p_name), public.my_email(), public.omr_norm_domains(p_domains), now() + make_interval(days => coalesce(p_trial_days, 30)), p_seats)
  returning omr_orgs.id into oid;
  insert into public.omr_members (org_id, email, roles) values (oid, em, '{admin}');
  return oid;
end $$;

-- Modifie une entreprise : statut, fin d'essai, domaines autorisés, nombre de places
create or replace function public.omr_sa_update_org(p_org uuid, p_status text default null, p_trial_ends_at timestamptz default null,
                                                    p_domains text[] default null, p_seats int default null, p_clear_seats boolean default false) returns void
  language plpgsql security definer set search_path = public as $$
begin
  perform public.omr_sa_check();
  update public.omr_orgs set
    status = coalesce(p_status, status),
    trial_ends_at = coalesce(p_trial_ends_at, trial_ends_at),
    allowed_domains = case when p_domains is null then allowed_domains else public.omr_norm_domains(p_domains) end,
    seats = case when p_clear_seats then null else coalesce(p_seats, seats) end
   where id = p_org;
  if not found then raise exception 'Organisation introuvable'; end if;
end $$;

-- Ajoute (ou rétablit) un administrateur IAM dans une entreprise
create or replace function public.omr_sa_add_admin(p_org uuid, p_email text) returns void
  language plpgsql security definer set search_path = public as $$
declare em text := lower(btrim(coalesce(p_email, '')));
begin
  perform public.omr_sa_check();
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Adresse invalide'; end if;
  insert into public.omr_members (org_id, email, roles) values (p_org, em, '{admin}')
  on conflict (org_id, email) do update set roles = (select array_agg(distinct r) from unnest(omr_members.roles || '{admin}'::text[]) r);
end $$;

grant execute on function public.omr_is_superadmin(), public.omr_my_orgs(), public.omr_sa_orgs(),
  public.omr_sa_create_org(text, text, text[], int, int), public.omr_sa_update_org(uuid, text, timestamptz, text[], int, boolean),
  public.omr_sa_add_admin(uuid, text) to authenticated;
revoke execute on function public.omr_is_superadmin(), public.omr_my_orgs(), public.omr_sa_orgs(), public.omr_sa_check(),
  public.omr_sa_create_org(text, text, text[], int, int), public.omr_sa_update_org(uuid, text, timestamptz, text[], int, boolean),
  public.omr_sa_add_admin(uuid, text), public.omr_email_allowed(uuid, text) from anon, public;
grant execute on function public.omr_sa_check(), public.omr_email_allowed(uuid, text) to authenticated;

-- 5. Contrôle à la connexion (facultatif) : refuse la création d'un compte qui n'a été invité nulle part.
--    Pour l'activer : Supabase > Authentication > Hooks > « Before User Created » > Postgres > fonction
--    public.omr_hook_before_user_created. Les comptes déjà existants ne sont pas concernés.
create or replace function public.omr_hook_before_user_created(event jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public as $$
declare em text := lower(coalesce(event -> 'user' ->> 'email', ''));
begin
  if em <> '' and (exists (select 1 from public.omr_members m where m.email = em)
                   or exists (select 1 from public.omr_superadmins s where s.email = em)) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403,
    'message', 'Accès non autorisé : ce compte n''a pas été invité sur OnMyReview. Contactez l''administrateur IAM de votre entreprise.'));
end $$;
revoke execute on function public.omr_hook_before_user_created(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    execute 'grant usage on schema public to supabase_auth_admin';
    execute 'grant execute on function public.omr_hook_before_user_created(jsonb) to supabase_auth_admin';
  end if;
end $$;

-- 6. Vérification : la ligne affichée doit être VOTRE adresse. Sinon, prévenez avant d'aller plus loin.
select email as "super-administrateur OnMyReview" from public.omr_superadmins;
