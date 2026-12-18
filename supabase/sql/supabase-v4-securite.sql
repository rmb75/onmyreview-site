-- OnMyReview v4 : renforcement des droits en base (suite à l'audit de sécurité du 18/12/2026).
--
-- À coller une seule fois dans Supabase > SQL Editor > New query > Run, APRÈS supabase-v2.sql et supabase-v3-acces.sql.
-- Rien à modifier. Peut être relancé sans risque : il ne supprime aucune donnée.
--
-- Ce que fait ce script (pour les utilisateurs qui ne sont pas administrateurs IAM de l'organisation) :
--  1. une revue d'accès ne peut être modifiée que par un réviseur de cet accès, uniquement sur sa propre étape,
--     dans l'ordre des étapes, et tant que la campagne est ouverte ; l'avancement (étape en cours, « terminé »)
--     est recalculé par la base à partir des décisions, l'auteur et l'heure de chaque décision sont fixés par la base ;
--  2. personne ne peut décider sur ses propres accès (auto-revue) ni se voir transférer la revue de ses propres accès ;
--  3. fiche d'une personne : un manager ne peut que signaler « pas mon collaborateur », déclarer une fin de mission
--     (statut « Sorti », jamais l'inverse) ou une absence ; chacun ne peut déclarer que sa propre absence ;
--  4. attestation : uniquement la sienne, horodatée par la base ;
--  5. remédiation : créée seulement par le propriétaire de l'application ; le responsable ne peut changer que
--     le responsable, le ticket et le statut (sans pouvoir la marquer « Vérifié » ni « Non conforme ») ;
--  6. journal d'audit : l'heure et l'auteur sont fixés par la base (champs srvTs et srvBy ajoutés à chaque entrée) ;
--  7. « Tout effacer » conserve désormais le journal d'audit ;
--  8. les anciennes tables de la version 1 (ws_docs, members, outbox…) ne sont plus accessibles depuis l'application.

-- Heure courante en millisecondes (même format que l'application)
create or replace function public.omr_ms() returns bigint
  language sql stable as $$ select floor(extract(epoch from clock_timestamp()) * 1000)::bigint $$;

-- 1 à 6. Étiquetage automatique de chaque ligne et contrôles d'intégrité (remplace la version v2)
create or replace function public.omr_records_before() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  o text := new.org_id::text || '/';
  d jsonb := new.data;
  t text[] := '{}';
  who text := public.my_email();
  me_pid text;
  is_admin boolean;
  os jsonb; ns jsonb;
  n int; k int; stop int; fin boolean; dec text;
  allowed text[];
  keep_step text[] := array['reviewer','decision','comment','remove','by','at','bulk','transferFrom'];
begin
  if d is null or jsonb_typeof(d) <> 'object' then raise exception 'OnMyReview : donnée invalide'; end if;

  -- ===== Contrôles (comptes connectés ; les traitements serveur sans compte ne sont pas concernés) =====
  if who <> '' then
    is_admin := new.org_id in (select public.omr_admin_orgs());
    select c.pid into me_pid from public.omr_ctx() c where c.org_id = new.org_id;
    me_pid := coalesce(me_pid, '');

    -- Journal d'audit : heure et compte réels, quel que soit le profil
    if new.coll = 'audit' then
      d := d || jsonb_build_object('srvTs', public.omr_ms(), 'srvBy', who);
      if not is_admin then
        d := d || jsonb_build_object('ts', public.omr_ms(), 'actor', me_pid);
      end if;
    end if;

    if not is_admin then
      if me_pid = '' and new.coll in ('items','people','attests','remediation','exceptions','delegReqs') then
        raise exception 'OnMyReview : votre compte n''est relié à aucune personne du référentiel';
      end if;

      -- ---------- Accès à revoir ----------
      if new.coll = 'items' then
        if tg_op <> 'UPDATE' then raise exception 'OnMyReview : seul un administrateur peut ajouter un accès à revoir'; end if;
        if coalesce((select r.data ->> 'status' from public.omr_records r
                      where r.org_id = new.org_id and r.coll = 'campaigns' and r.id = old.data ->> '_cid'), '') <> 'active' then
          raise exception 'OnMyReview : cette campagne n''est plus ouverte';
        end if;
        if (old.data - 'steps' - 'stage' - 'done') is distinct from (d - 'steps' - 'stage' - 'done') then
          raise exception 'OnMyReview : seules les décisions de revue peuvent être modifiées';
        end if;
        n := jsonb_array_length(coalesce(old.data -> 'steps', '[]'));
        if jsonb_typeof(d -> 'steps') is distinct from 'array' or jsonb_array_length(d -> 'steps') <> n then
          raise exception 'OnMyReview : modification non autorisée de cet accès';
        end if;
        if not exists (select 1 from jsonb_array_elements(coalesce(old.data -> 'steps', '[]')) x where x ->> 'reviewer' = me_pid) then
          raise exception 'OnMyReview : seule une personne chargée de la revue de cet accès peut le modifier';
        end if;
        for k in 0 .. n - 1 loop
          os := old.data -> 'steps' -> k;
          ns := d -> 'steps' -> k;
          continue when os = ns;
          if coalesce(os ->> 'reviewer', '') <> me_pid then
            raise exception 'OnMyReview : seule la personne chargée de cette étape de revue peut la modifier';
          end if;
          if jsonb_typeof(ns) is distinct from 'object' or (os - keep_step) is distinct from (ns - keep_step) then
            raise exception 'OnMyReview : modification non autorisée de cette étape de revue';
          end if;
          if coalesce(ns ->> 'reviewer', '') = '' then raise exception 'OnMyReview : réviseur manquant'; end if;
          if ns ->> 'reviewer' = coalesce(old.data ->> 'personId', '') then
            raise exception 'OnMyReview : la revue d''un accès ne peut pas être confiée à son titulaire';
          end if;
          if coalesce(ns ->> 'decision', '') not in ('', 'keep', 'modify', 'revoke') then
            raise exception 'OnMyReview : décision inconnue';
          end if;
          if coalesce(ns ->> 'decision', '') is distinct from coalesce(os ->> 'decision', '') then
            if me_pid = coalesce(old.data ->> 'personId', '') then
              raise exception 'OnMyReview : personne ne peut décider sur ses propres accès';
            end if;
            if coalesce(ns ->> 'decision', '') = '' then
              ns := ns || jsonb_build_object('by', '', 'at', 0);
            else
              ns := ns || jsonb_build_object('by', me_pid, 'at', public.omr_ms());
            end if;
            d := jsonb_set(d, array['steps', k::text], ns);
          elsif (ns -> 'by') is distinct from (os -> 'by') or (ns -> 'at') is distinct from (os -> 'at') then
            raise exception 'OnMyReview : l''auteur et la date d''une décision ne se modifient pas';
          end if;
        end loop;
        -- avancement recalculé : les décisions se prennent dans l'ordre, une révocation termine la revue
        stop := n; fin := true;
        for k in 0 .. n - 1 loop
          dec := coalesce(d -> 'steps' -> k ->> 'decision', '');
          if dec = '' then stop := k; fin := false; exit; end if;
          if dec = 'revoke' then stop := k + 1; exit; end if;
        end loop;
        for k in stop .. n - 1 loop
          if coalesce(d -> 'steps' -> k ->> 'decision', '') <> '' then
            raise exception 'OnMyReview : les étapes de revue se décident dans l''ordre';
          end if;
        end loop;
        d := d || jsonb_build_object('stage', case when fin then n else stop end, 'done', fin);

      -- ---------- Personnes ----------
      elsif new.coll = 'people' then
        if tg_op <> 'UPDATE' then raise exception 'OnMyReview : seul un administrateur peut ajouter une personne'; end if;
        if new.id = me_pid then
          allowed := array['delegate','absentUntil'];
        else
          allowed := array['manager','mgrIssue','endDate','endReason','status','delegate','absentUntil'];
        end if;
        if (old.data - allowed) is distinct from (d - allowed) then
          raise exception 'OnMyReview : seul un administrateur peut modifier ces informations d''une personne';
        end if;
        if (old.data -> 'manager') is distinct from (d -> 'manager')
           and (coalesce(d ->> 'manager', '') <> '' or coalesce(old.data ->> 'manager', '') <> me_pid) then
          raise exception 'OnMyReview : seul un administrateur peut changer le manager d''une personne';
        end if;
        if (old.data -> 'status') is distinct from (d -> 'status') and coalesce(d ->> 'status', '') <> 'Sorti' then
          raise exception 'OnMyReview : seul un administrateur peut réactiver une personne';
        end if;
        if coalesce(d ->> 'delegate', '') <> '' and (old.data -> 'delegate') is distinct from (d -> 'delegate') and d ->> 'delegate' = new.id then
          raise exception 'OnMyReview : délégation invalide';
        end if;

      -- ---------- Attestations ----------
      elsif new.coll = 'attests' then
        if coalesce(d ->> 'pid', '') <> me_pid or new.id <> coalesce(d ->> 'cid', '') || '|' || me_pid then
          raise exception 'OnMyReview : on ne peut signer que sa propre attestation';
        end if;
        if jsonb_typeof(d -> 'v') = 'object' then
          d := jsonb_set(d, '{v,ts}', to_jsonb(public.omr_ms()));
        else
          d := jsonb_set(d, '{v}', jsonb_build_object('ts', public.omr_ms()));
        end if;

      -- ---------- Remédiation ----------
      elsif new.coll = 'remediation' then
        if tg_op = 'INSERT' then
          if not ((o || 'app:' || coalesce(d ->> 'appId', '')) = any(public.omr_wgrants())) then
            raise exception 'OnMyReview : seul le propriétaire de l''application peut créer cette action';
          end if;
          if coalesce(d ->> 'status', '') not in ('', 'À faire') then
            raise exception 'OnMyReview : une nouvelle action démarre « À faire »';
          end if;
        else
          allowed := array['assignee','ticket','status','doneAt'];
          if (old.data - allowed) is distinct from (d - allowed) then
            raise exception 'OnMyReview : seuls le responsable, le ticket et le statut peuvent être modifiés';
          end if;
          if (old.data -> 'status') is distinct from (d -> 'status') and coalesce(d ->> 'status', '') not in ('À faire', 'En cours', 'Fait') then
            raise exception 'OnMyReview : seul un administrateur IAM peut valider ou refuser une remédiation';
          end if;
        end if;

      -- ---------- Exceptions et demandes de délégation : auteur et heure fixés par la base ----------
      elsif new.coll = 'exceptions' then
        d := d || jsonb_build_object('by', me_pid, 'ts', public.omr_ms());
      elsif new.coll = 'delegReqs' then
        d := d || jsonb_build_object('by', me_pid, 'ts', public.omr_ms(), 'status', 'pending');
      end if;
    end if;
  end if;
  new.data := d;

  -- ===== Étiquettes (qui peut voir la ligne) =====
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
  new.updated_by := nullif(who, '');
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists omr_records_before on public.omr_records;
create trigger omr_records_before before insert or update on public.omr_records
  for each row execute function public.omr_records_before();

-- Une ligne ne change jamais d'organisation, de collection ni d'identifiant
create or replace function public.omr_records_keys() returns trigger
  language plpgsql as $$
begin
  if new.org_id <> old.org_id or new.coll <> old.coll or new.id <> old.id then
    raise exception 'OnMyReview : modification non autorisée';
  end if;
  return new;
end $$;
drop trigger if exists omr_records_keys on public.omr_records;
create trigger omr_records_keys before update on public.omr_records
  for each row execute function public.omr_records_keys();

-- 7. « Tout effacer » : les données sont supprimées, le journal d'audit est conservé
create or replace function public.omr_wipe(p_org uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare who text := public.my_email(); pid text;
begin
  if p_org not in (select public.omr_admin_w_orgs()) then raise exception 'réservé aux administrateurs'; end if;
  select c.pid into pid from public.omr_ctx() c where c.org_id = p_org;
  delete from public.omr_records where org_id = p_org and coll <> 'audit';
  insert into public.omr_records (org_id, coll, id, pos, data) values (p_org, 'audit', 'L' || replace(gen_random_uuid()::text, '-', ''),
    coalesce((select max(pos) + 1 from public.omr_records where org_id = p_org and coll = 'audit'), 0),
    jsonb_build_object('id', 'Lw' || public.omr_ms(), 'ts', public.omr_ms(),
      'actor', coalesce(pid, ''), 'action', 'Données', 'detail', 'Effacement complet des données par ' || who, 'campaignId', ''));
end $$;
revoke execute on function public.omr_wipe(uuid) from anon, public;
grant execute on function public.omr_wipe(uuid) to authenticated;

-- 8. Anciennes tables de la version 1 : plus aucun accès depuis l'application (les données restent en place)
do $$
declare x text;
begin
  foreach x in array array['ws_docs','members','outbox','outbox_files','relance_config'] loop
    if to_regclass('public.' || x) is not null then
      execute format('revoke all on public.%I from anon, authenticated', x);
    end if;
  end loop;
  if to_regprocedure('public.my_roles()') is not null then
    execute 'revoke execute on function public.my_roles() from anon, authenticated, public';
  end if;
  if to_regprocedure('public.my_membership()') is not null then
    execute 'revoke execute on function public.my_membership() from anon, authenticated, public';
  end if;
end $$;

-- Vérification : doit afficher « v4 installée »
select 'v4 installée' as "OnMyReview" where exists (select 1 from pg_trigger where tgname = 'omr_records_keys');
