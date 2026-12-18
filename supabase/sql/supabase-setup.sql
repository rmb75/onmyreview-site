-- ⚠️ VERSION 1 (une seule entreprise, données en un seul bloc). Remplacée par supabase-v2.sql (multi-organisations,
-- droits par profil vérifiés par la base). Conservée pour la reprise des données existantes : ne plus la lancer.
-- OnMyReview : installation de la base Supabase (à coller une seule fois dans Supabase > SQL Editor > New query > Run)
-- AVANT de lancer : remplacez VOTRE.EMAIL@entreprise.com (tout en bas) par l'adresse de votre compte professionnel.

-- 1. Utilisateurs autorisés et leurs profils (admin, owner, manager, auditor)
create table if not exists public.members (
  email      text primary key check (email = lower(email)),
  roles      text[] not null default '{manager}' check (roles <@ array['admin','owner','manager','auditor'] and cardinality(roles) > 0),
  person_id  text,              -- matricule de la personne dans le référentiel RH de l'outil (facultatif : sinon rapprochement par email)
  name       text,
  created_at timestamptz not null default now()
);

-- 2. Données de l'outil (même découpage que la version actuelle : ws/head + ws/c0..cN)
create table if not exists public.ws_docs (
  path       text primary key,
  data       jsonb not null,
  updated_by text,
  updated_at timestamptz not null default now()
);

-- 3. Fonctions de contrôle (adresse email du compte connecté, rôles)
create or replace function public.my_email() returns text
  language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create or replace function public.my_roles() returns text[]
  language sql stable security definer set search_path = public
  as $$ select coalesce((select roles from public.members where email = public.my_email()), '{}') $$;

create or replace function public.my_membership() returns setof public.members
  language sql stable security definer set search_path = public
  as $$ select * from public.members where email = public.my_email() $$;

-- 4. Règles de sécurité : personne ne lit ni n'écrit sans être dans la liste des utilisateurs autorisés
alter table public.members enable row level security;
alter table public.ws_docs enable row level security;

drop policy if exists "membre lit les données" on public.ws_docs;
create policy "membre lit les données" on public.ws_docs for select to authenticated
  using (cardinality(public.my_roles()) > 0);

drop policy if exists "profils autorisés écrivent" on public.ws_docs;
create policy "profils autorisés écrivent" on public.ws_docs for insert to authenticated
  with check (public.my_roles() && array['admin','owner','manager']);

drop policy if exists "profils autorisés modifient" on public.ws_docs;
create policy "profils autorisés modifient" on public.ws_docs for update to authenticated
  using (public.my_roles() && array['admin','owner','manager'])
  with check (public.my_roles() && array['admin','owner','manager']);

drop policy if exists "admin voit les membres" on public.members;
create policy "admin voit les membres" on public.members for select to authenticated
  using ('admin' = any(public.my_roles()) or email = public.my_email());

drop policy if exists "admin gère les membres" on public.members;
create policy "admin gère les membres" on public.members for all to authenticated
  using ('admin' = any(public.my_roles()))
  with check ('admin' = any(public.my_roles()));

-- 4 bis. Droits d'accès des comptes connectés (les règles ci-dessus filtrent ensuite qui voit quoi)
grant select, insert, update on public.ws_docs to authenticated;
grant select, insert, update, delete on public.members to authenticated;
grant execute on function public.my_email(), public.my_roles(), public.my_membership() to authenticated;

-- 5. Mise à jour en direct quand un autre utilisateur enregistre
do $$ begin
  alter publication supabase_realtime add table public.ws_docs;
exception when duplicate_object then null; end $$;

-- 6. Premier administrateur (vous). Remplacez l'adresse ci-dessous avant de lancer.
insert into public.members (email, roles, name)
values (lower('VOTRE.EMAIL@entreprise.com'), '{admin}', 'Administrateur IAM')
on conflict (email) do nothing;
