-- =====================================================================
-- FAFE TRIP — Schéma Supabase (PostgreSQL)
-- Tables, relations, index, RLS, fonctions RPC, Realtime.
-- À exécuter dans Supabase > SQL Editor (script idempotent).
-- Montants : centimes (bigint). Aucune clé service_role côté client.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. TABLES
-- ---------------------------------------------------------------------

create table if not exists public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 80),
  join_code   text not null unique,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.members (
  id            uuid primary key default gen_random_uuid(),
  group_id      uuid not null references public.groups(id) on delete cascade,
  slot          int  not null check (slot between 1 and 60),
  user_id       uuid references auth.users(id) on delete set null,
  display_name  text not null check (char_length(display_name) between 1 and 40),
  role          text not null default 'member' check (role in ('owner','admin','member')),
  goal_cents    bigint not null default 60000 check (goal_cents >= 0 and goal_cents <= 10000000),
  savings_plan  jsonb not null default '{}'::jsonb,
  color         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (group_id, slot),
  unique (group_id, user_id)
);

create table if not exists public.funds (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups(id) on delete cascade,
  member_id    uuid not null references public.members(id) on delete cascade,
  kind         text not null check (kind in ('available','reserved','saving','future','incoming','extra')),
  status       text not null check (status in ('confirmed','planned','hypothetical')),
  amount_cents bigint not null check (amount_cents >= 0 and amount_cents <= 100000000),
  label        text check (char_length(label) <= 80),
  note         text check (char_length(note) <= 280),
  entry_date   date not null default current_date,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.contributions (
  id              uuid primary key default gen_random_uuid(),
  group_id        uuid not null references public.groups(id) on delete cascade,
  member_id       uuid not null references public.members(id) on delete cascade,
  amount_cents    bigint not null check (amount_cents > 0 and amount_cents <= 100000000),
  contributed_on  date not null default current_date,
  status          text not null default 'promised' check (status in ('promised','paid','confirmed')),
  comment         text check (char_length(comment) <= 280),
  confirmed_by    uuid references public.members(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.expenses (
  id            uuid primary key default gen_random_uuid(),
  group_id      uuid not null references public.groups(id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 80),
  amount_cents  bigint not null check (amount_cents > 0 and amount_cents <= 100000000),
  spent_on      date not null default current_date,
  payer_id      uuid not null references public.members(id) on delete cascade,
  category      text not null check (category in ('logement','courses','restaurants','transport','essence','peages','activites','sorties','autres','remboursement')),
  description   text check (char_length(description) <= 280),
  scope         text not null default 'collective' check (scope in ('collective','personal')),
  split_mode    text not null default 'equal' check (split_mode in ('equal','custom')),
  shares        jsonb not null default '[]'::jsonb,
  is_transfer   boolean not null default false,
  created_by    uuid references public.members(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.checklist_items (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups(id) on delete cascade,
  list_id      text not null check (list_id in ('admin','bagages','courses')),
  section      text not null default 'Divers' check (char_length(section) <= 40),
  label        text not null check (char_length(label) between 1 and 80),
  personal     boolean not null default false,
  assignee_id  uuid references public.members(id) on delete set null,
  position     int not null default 0,
  created_by   uuid references public.members(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.checklist_checks (
  item_id     uuid not null references public.checklist_items(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  group_id    uuid not null references public.groups(id) on delete cascade,
  checked_at  timestamptz not null default now(),
  primary key (item_id, member_id)
);

create table if not exists public.plan_items (
  id               uuid primary key default gen_random_uuid(),
  group_id         uuid not null references public.groups(id) on delete cascade,
  day              int not null check (day between 1 and 60),
  time             text check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or time is null),
  title            text not null check (char_length(title) between 1 and 80),
  place            text check (char_length(place) <= 80),
  budget_cents     bigint not null default 0 check (budget_cents >= 0),
  participant_ids  uuid[] not null default '{}',
  notes            text check (char_length(notes) <= 400),
  position         int not null default 0,
  created_by       uuid references public.members(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- Documents partagés (paramètres, transport, simulateur, menus, planning, guide)
create table if not exists public.shared_docs (
  group_id    uuid not null references public.groups(id) on delete cascade,
  key         text not null check (key in ('settings','transport','budget','menus','planning','guide')),
  data        jsonb not null default '{}'::jsonb,
  version     int not null default 1,
  updated_by  uuid references public.members(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (group_id, key)
);

create table if not exists public.join_attempts (
  id            bigserial primary key,
  user_id       uuid not null,
  attempted_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. INDEX
-- ---------------------------------------------------------------------
create index if not exists members_user_idx         on public.members(user_id);
create index if not exists funds_group_idx          on public.funds(group_id);
create index if not exists funds_member_idx         on public.funds(member_id);
create index if not exists contributions_group_idx  on public.contributions(group_id);
create index if not exists expenses_group_idx       on public.expenses(group_id, spent_on desc);
create index if not exists checklist_group_idx      on public.checklist_items(group_id, list_id, position);
create index if not exists checks_group_idx         on public.checklist_checks(group_id);
create index if not exists plan_group_idx           on public.plan_items(group_id, day, position);
create index if not exists join_attempts_user_idx   on public.join_attempts(user_id, attempted_at desc);

-- ---------------------------------------------------------------------
-- 3. FONCTIONS UTILITAIRES (security definer : évitent la récursion RLS)
-- ---------------------------------------------------------------------
create or replace function public.is_group_member(gid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where group_id = gid and user_id = auth.uid());
$$;

create or replace function public.is_group_admin(gid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where group_id = gid and user_id = auth.uid() and role in ('owner','admin'));
$$;

create or replace function public.is_group_owner(gid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where group_id = gid and user_id = auth.uid() and role = 'owner');
$$;

create or replace function public.my_member_id(gid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select id from members where group_id = gid and user_id = auth.uid() limit 1;
$$;

create or replace function public.gen_join_code()
returns text language plpgsql volatile set search_path = public, extensions as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea := extensions.gen_random_bytes(10);
  code text := '';
  i int;
begin
  for i in 0..9 loop
    code := code || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
  end loop;
  return code;
end $$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['groups','members','funds','contributions','expenses','checklist_items','plan_items'] loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;
end $$;

-- Validation des dépenses : parts = montant, membres du groupe, dépense perso = payeur seul
create or replace function public.validate_expense()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  total bigint := 0;
  share jsonb;
  mid uuid;
  cnt int;
begin
  if jsonb_typeof(new.shares) <> 'array' or jsonb_array_length(new.shares) = 0 then
    raise exception 'Répartition vide';
  end if;
  if not exists (select 1 from members where id = new.payer_id and group_id = new.group_id) then
    raise exception 'Payeur hors du groupe';
  end if;
  for share in select * from jsonb_array_elements(new.shares) loop
    mid := (share->>'member_id')::uuid;
    if (share->>'cents')::bigint < 0 then raise exception 'Part négative'; end if;
    if not exists (select 1 from members where id = mid and group_id = new.group_id) then
      raise exception 'Participant hors du groupe';
    end if;
    total := total + (share->>'cents')::bigint;
  end loop;
  select count(distinct s->>'member_id') into cnt from jsonb_array_elements(new.shares) s;
  if cnt <> jsonb_array_length(new.shares) then raise exception 'Participant en double'; end if;
  if total <> new.amount_cents then
    raise exception 'La somme des parts (%) ne correspond pas au montant (%)', total, new.amount_cents;
  end if;
  if new.scope = 'personal' and (jsonb_array_length(new.shares) <> 1 or (new.shares->0->>'member_id')::uuid <> new.payer_id) then
    raise exception 'Une dépense personnelle concerne uniquement son payeur';
  end if;
  return new;
end $$;

drop trigger if exists expenses_validate on public.expenses;
create trigger expenses_validate before insert or update on public.expenses
  for each row execute function public.validate_expense();

-- Cohérence des coches : group_id recopié depuis l'élément
create or replace function public.checks_set_group()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select group_id into new.group_id from checklist_items where id = new.item_id;
  if new.group_id is null then raise exception 'Élément introuvable'; end if;
  return new;
end $$;

drop trigger if exists checks_group on public.checklist_checks;
create trigger checks_group before insert on public.checklist_checks
  for each row execute function public.checks_set_group();

-- ---------------------------------------------------------------------
-- 4. PRIVILÈGES (colonnes modifiables)
-- ---------------------------------------------------------------------
-- Les projets Supabase récents n'accordent plus ces droits automatiquement : on les donne explicitement
-- (les règles RLS ci-dessous filtrent ensuite ligne par ligne).
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.funds, public.contributions, public.expenses,
  public.checklist_items, public.checklist_checks, public.plan_items, public.shared_docs to authenticated;
grant select on public.groups, public.members to authenticated;
revoke all on all tables in schema public from anon;
revoke insert, update, delete on public.groups  from authenticated;
grant  update (name) on public.groups to authenticated;
revoke insert, update, delete on public.members from authenticated;
grant  update (display_name, goal_cents, savings_plan, color) on public.members to authenticated;
revoke all on public.join_attempts from authenticated;

-- ---------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------
alter table public.groups           enable row level security;
alter table public.members          enable row level security;
alter table public.funds            enable row level security;
alter table public.contributions    enable row level security;
alter table public.expenses         enable row level security;
alter table public.checklist_items  enable row level security;
alter table public.checklist_checks enable row level security;
alter table public.plan_items       enable row level security;
alter table public.shared_docs      enable row level security;
alter table public.join_attempts    enable row level security;

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
           and tablename in ('groups','members','funds','contributions','expenses','checklist_items','checklist_checks','plan_items','shared_docs','join_attempts')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- groups
create policy groups_select on public.groups for select to authenticated using (public.is_group_member(id));
create policy groups_update on public.groups for update to authenticated
  using (public.is_group_admin(id)) with check (public.is_group_admin(id));

-- members : lecture par le groupe ; modification de SON profil (ou d'une place libre par un admin)
create policy members_select on public.members for select to authenticated using (public.is_group_member(group_id));
create policy members_update on public.members for update to authenticated
  using (user_id = auth.uid() or (user_id is null and public.is_group_admin(group_id)))
  with check (user_id = auth.uid() or (user_id is null and public.is_group_admin(group_id)));

-- funds : chacun ses fonds
create policy funds_select on public.funds for select to authenticated using (public.is_group_member(group_id));
create policy funds_insert on public.funds for insert to authenticated with check (member_id = public.my_member_id(group_id));
create policy funds_update on public.funds for update to authenticated
  using (member_id = public.my_member_id(group_id)) with check (member_id = public.my_member_id(group_id));
create policy funds_delete on public.funds for delete to authenticated using (member_id = public.my_member_id(group_id));

-- contributions : chacun les siennes tant qu'elles ne sont pas confirmées ; confirmation via RPC admin
create policy contrib_select on public.contributions for select to authenticated using (public.is_group_member(group_id));
create policy contrib_insert on public.contributions for insert to authenticated
  with check (member_id = public.my_member_id(group_id) and status <> 'confirmed');
create policy contrib_update on public.contributions for update to authenticated
  using (member_id = public.my_member_id(group_id) and status <> 'confirmed')
  with check (member_id = public.my_member_id(group_id) and status <> 'confirmed');
create policy contrib_delete on public.contributions for delete to authenticated
  using (member_id = public.my_member_id(group_id) and status <> 'confirmed');

-- expenses : lecture groupe ; création par un membre ; modif par l'auteur (ou admin pour le collectif)
create policy expenses_select on public.expenses for select to authenticated using (public.is_group_member(group_id));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (created_by = public.my_member_id(group_id)
              and (scope = 'collective' or payer_id = public.my_member_id(group_id)));
create policy expenses_update on public.expenses for update to authenticated
  using (created_by = public.my_member_id(group_id) or (scope = 'collective' and public.is_group_admin(group_id)))
  with check ((created_by = public.my_member_id(group_id) or (scope = 'collective' and public.is_group_admin(group_id)))
              and (scope = 'collective' or payer_id = public.my_member_id(group_id)));
create policy expenses_delete on public.expenses for delete to authenticated
  using (created_by = public.my_member_id(group_id) or (scope = 'collective' and public.is_group_admin(group_id)));

-- checklists : collaboratives ; suppression par l'auteur ou un admin
create policy items_select on public.checklist_items for select to authenticated using (public.is_group_member(group_id));
create policy items_insert on public.checklist_items for insert to authenticated
  with check (public.is_group_member(group_id) and created_by = public.my_member_id(group_id));
create policy items_update on public.checklist_items for update to authenticated
  using (public.is_group_member(group_id)) with check (public.is_group_member(group_id));
create policy items_delete on public.checklist_items for delete to authenticated
  using (created_by = public.my_member_id(group_id) or public.is_group_admin(group_id));

-- coches : je coche pour moi ; un élément commun peut être décoché par tout membre
create policy checks_select on public.checklist_checks for select to authenticated using (public.is_group_member(group_id));
create policy checks_insert on public.checklist_checks for insert to authenticated
  with check (member_id = public.my_member_id((select i.group_id from public.checklist_items i where i.id = item_id)));
create policy checks_delete on public.checklist_checks for delete to authenticated
  using (member_id = public.my_member_id(group_id)
         or (public.is_group_member(group_id)
             and exists (select 1 from public.checklist_items i where i.id = item_id and not i.personal)));

-- planning : collaboratif
create policy plan_select on public.plan_items for select to authenticated using (public.is_group_member(group_id));
create policy plan_insert on public.plan_items for insert to authenticated
  with check (public.is_group_member(group_id) and created_by = public.my_member_id(group_id));
create policy plan_update on public.plan_items for update to authenticated
  using (public.is_group_member(group_id)) with check (public.is_group_member(group_id));
create policy plan_delete on public.plan_items for delete to authenticated using (public.is_group_member(group_id));

-- documents partagés : menus/planning/guide = membres ; settings/transport/budget = admins
create policy docs_select on public.shared_docs for select to authenticated using (public.is_group_member(group_id));
create policy docs_insert on public.shared_docs for insert to authenticated
  with check ((key in ('menus','planning','guide') and public.is_group_member(group_id)) or public.is_group_admin(group_id));
create policy docs_update on public.shared_docs for update to authenticated
  using ((key in ('menus','planning','guide') and public.is_group_member(group_id)) or public.is_group_admin(group_id))
  with check ((key in ('menus','planning','guide') and public.is_group_member(group_id)) or public.is_group_admin(group_id));

-- join_attempts : aucun accès direct (RPC uniquement)

-- ---------------------------------------------------------------------
-- 6. RPC (fonctions appelées depuis le frontend)
-- ---------------------------------------------------------------------

-- Créer un groupe + N places ; l'appelant devient propriétaire de la place 1
create or replace function public.create_group(p_name text, p_display_name text, p_slots int default 13)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  gid uuid;
  i int;
  code text;
begin
  if auth.uid() is null then raise exception 'Non authentifié'; end if;
  if p_slots < 2 or p_slots > 60 then raise exception 'Nombre de participants invalide'; end if;
  if (select count(*) from groups where owner_id = auth.uid()) >= 5 then
    raise exception 'Limite de groupes atteinte';
  end if;
  loop
    code := gen_join_code();
    exit when not exists (select 1 from groups where join_code = code);
  end loop;
  insert into groups (name, join_code, owner_id) values (trim(p_name), code, auth.uid()) returning id into gid;
  insert into members (group_id, slot, user_id, display_name, role)
    values (gid, 1, auth.uid(), coalesce(nullif(trim(p_display_name), ''), 'Participant 1'), 'owner');
  for i in 2..p_slots loop
    insert into members (group_id, slot, display_name) values (gid, i, 'Participant ' || i);
  end loop;
  return gid;
end $$;

create or replace function public.check_join_rate()
returns void language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from join_attempts where user_id = auth.uid() and attempted_at > now() - interval '15 minutes') >= 20 then
    raise exception 'Trop de tentatives. Réessayez dans 15 minutes.';
  end if;
  insert into join_attempts (user_id) values (auth.uid());
  delete from join_attempts where attempted_at < now() - interval '1 day';
end $$;

-- Aperçu d'un groupe via son code : places libres uniquement
create or replace function public.preview_group(p_code text)
returns table (group_id uuid, group_name text, member_id uuid, slot int, display_name text)
language plpgsql security definer set search_path = public as $$
declare gid uuid; gname text;
begin
  if auth.uid() is null then raise exception 'Non authentifié'; end if;
  perform check_join_rate();
  select g.id, g.name into gid, gname from groups g where g.join_code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'));
  if gid is null then raise exception 'Code invalide'; end if;
  return query select gid, gname, m.id, m.slot, m.display_name
    from members m where m.group_id = gid and m.user_id is null order by m.slot;
end $$;

-- Rejoindre : réclamer une place libre
create or replace function public.join_group(p_code text, p_member_id uuid, p_display_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  if auth.uid() is null then raise exception 'Non authentifié'; end if;
  perform check_join_rate();
  select id into gid from groups where join_code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'));
  if gid is null then raise exception 'Code invalide'; end if;
  if exists (select 1 from members where group_id = gid and user_id = auth.uid()) then
    raise exception 'Vous faites déjà partie de ce groupe';
  end if;
  update members set user_id = auth.uid(),
         display_name = coalesce(nullif(trim(p_display_name), ''), display_name)
   where id = p_member_id and group_id = gid and user_id is null;
  if not found then raise exception 'Cette place vient d''être prise. Choisissez-en une autre.'; end if;
  return gid;
end $$;

create or replace function public.regenerate_join_code(p_group uuid)
returns text language plpgsql security definer set search_path = public as $$
declare code text;
begin
  if not is_group_admin(p_group) then raise exception 'Réservé aux administrateurs'; end if;
  loop
    code := gen_join_code();
    exit when not exists (select 1 from groups where join_code = code);
  end loop;
  update groups set join_code = code where id = p_group;
  return code;
end $$;

create or replace function public.set_member_role(p_member uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare gid uuid; cur text;
begin
  select group_id, role into gid, cur from members where id = p_member;
  if gid is null or not is_group_owner(gid) then raise exception 'Réservé au propriétaire'; end if;
  if p_role not in ('admin','member') then raise exception 'Rôle invalide'; end if;
  if cur = 'owner' then raise exception 'Le rôle du propriétaire ne peut pas changer'; end if;
  update members set role = p_role where id = p_member;
end $$;

-- Libérer une place (admin) ou quitter le groupe (soi-même)
create or replace function public.release_member(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare gid uuid; uid uuid; cur text;
begin
  select group_id, user_id, role into gid, uid, cur from members where id = p_member;
  if gid is null then raise exception 'Participant introuvable'; end if;
  if cur = 'owner' then raise exception 'Le propriétaire ne peut pas quitter le groupe'; end if;
  if not (uid = auth.uid() or is_group_admin(gid)) then raise exception 'Action non autorisée'; end if;
  update members set user_id = null, role = 'member' where id = p_member;
end $$;

create or replace function public.add_member_slot(p_group uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid; nslot int;
begin
  if not is_group_admin(p_group) then raise exception 'Réservé aux administrateurs'; end if;
  select coalesce(max(slot), 0) + 1 into nslot from members where group_id = p_group;
  if nslot > 60 then raise exception 'Nombre maximal de participants atteint'; end if;
  insert into members (group_id, slot, display_name)
    values (p_group, nslot, coalesce(nullif(trim(p_name), ''), 'Participant ' || nslot)) returning id into nid;
  return nid;
end $$;

create or replace function public.remove_member_slot(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare gid uuid; uid uuid;
begin
  select group_id, user_id into gid, uid from members where id = p_member;
  if gid is null or not is_group_admin(gid) then raise exception 'Réservé aux administrateurs'; end if;
  if uid is not null then raise exception 'Place occupée : libérez-la d''abord'; end if;
  if exists (select 1 from funds where member_id = p_member)
     or exists (select 1 from contributions where member_id = p_member)
     or exists (select 1 from expenses where group_id = gid and (payer_id = p_member
                 or shares @> jsonb_build_array(jsonb_build_object('member_id', p_member::text)))) then
    raise exception 'Ce participant a des données (fonds, cagnotte ou dépenses)';
  end if;
  delete from members where id = p_member;
end $$;

-- Confirmation d'une contribution à la cagnotte (trésorier = admin)
create or replace function public.set_contribution_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  select group_id into gid from contributions where id = p_id;
  if gid is null or not is_group_admin(gid) then raise exception 'Réservé aux administrateurs'; end if;
  if p_status not in ('promised','paid','confirmed') then raise exception 'Statut invalide'; end if;
  update contributions
     set status = p_status,
         confirmed_by = case when p_status = 'confirmed' then my_member_id(gid) else null end
   where id = p_id;
end $$;

-- Enregistrement d'un document partagé avec contrôle de version (modifications simultanées)
create or replace function public.save_doc(p_group uuid, p_key text, p_data jsonb, p_base_version int)
returns int language plpgsql security invoker set search_path = public as $$
declare v int;
begin
  if p_base_version is null or p_base_version = 0 then
    insert into shared_docs (group_id, key, data, version, updated_by)
      values (p_group, p_key, p_data, 1, my_member_id(p_group))
      on conflict (group_id, key) do nothing
      returning version into v;
  else
    update shared_docs set data = p_data, version = version + 1, updated_by = my_member_id(p_group), updated_at = now()
     where group_id = p_group and key = p_key and version = p_base_version
     returning version into v;
  end if;
  if v is null then raise exception 'CONFLICT: document modifié par un autre participant'; end if;
  return v;
end $$;

-- Restauration complète d'une sauvegarde (propriétaire uniquement, transaction atomique)
-- Le client remappe les identifiants des participants par numéro de place avant l'appel.
create or replace function public.restore_snapshot(p_group uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare owner_member uuid;
begin
  if not is_group_owner(p_group) then raise exception 'Réservé au propriétaire du groupe'; end if;
  owner_member := my_member_id(p_group);

  update members m set
    display_name = coalesce(nullif(trim(s.display_name), ''), m.display_name),
    goal_cents   = coalesce(s.goal_cents, m.goal_cents),
    savings_plan = coalesce(s.savings_plan, m.savings_plan),
    color        = s.color
  from jsonb_populate_recordset(null::members, coalesce(p_data->'members', '[]')) s
  where m.id = s.id and m.group_id = p_group;

  delete from funds where group_id = p_group;
  delete from contributions where group_id = p_group;
  delete from expenses where group_id = p_group;
  delete from checklist_items where group_id = p_group;
  delete from plan_items where group_id = p_group;
  delete from shared_docs where group_id = p_group;

  insert into funds (id, group_id, member_id, kind, status, amount_cents, label, note, entry_date)
  select coalesce(s.id, gen_random_uuid()), p_group, s.member_id, s.kind, s.status, s.amount_cents, s.label, s.note, coalesce(s.entry_date, current_date)
  from jsonb_populate_recordset(null::funds, coalesce(p_data->'funds', '[]')) s
  where s.member_id in (select id from members where group_id = p_group);

  insert into contributions (id, group_id, member_id, amount_cents, contributed_on, status, comment, confirmed_by)
  select coalesce(s.id, gen_random_uuid()), p_group, s.member_id, s.amount_cents, coalesce(s.contributed_on, current_date), s.status, s.comment,
         case when s.confirmed_by in (select id from members where group_id = p_group) then s.confirmed_by end
  from jsonb_populate_recordset(null::contributions, coalesce(p_data->'contributions', '[]')) s
  where s.member_id in (select id from members where group_id = p_group);

  insert into expenses (id, group_id, title, amount_cents, spent_on, payer_id, category, description, scope, split_mode, shares, is_transfer, created_by)
  select coalesce(s.id, gen_random_uuid()), p_group, s.title, s.amount_cents, coalesce(s.spent_on, current_date), s.payer_id, s.category, s.description,
         coalesce(s.scope, 'collective'), coalesce(s.split_mode, 'equal'), s.shares, coalesce(s.is_transfer, false),
         case when s.created_by in (select id from members where group_id = p_group) then s.created_by else owner_member end
  from jsonb_populate_recordset(null::expenses, coalesce(p_data->'expenses', '[]')) s;

  insert into checklist_items (id, group_id, list_id, section, label, personal, assignee_id, position, created_by)
  select coalesce(s.id, gen_random_uuid()), p_group, s.list_id, coalesce(s.section, 'Divers'), s.label, coalesce(s.personal, false),
         case when s.assignee_id in (select id from members where group_id = p_group) then s.assignee_id end,
         coalesce(s.position, 0), owner_member
  from jsonb_populate_recordset(null::checklist_items, coalesce(p_data->'checklist_items', '[]')) s;

  insert into checklist_checks (item_id, member_id, group_id, checked_at)
  select s.item_id, s.member_id, p_group, coalesce(s.checked_at, now())
  from jsonb_populate_recordset(null::checklist_checks, coalesce(p_data->'checklist_checks', '[]')) s
  where s.item_id in (select id from checklist_items where group_id = p_group)
    and s.member_id in (select id from members where group_id = p_group);

  insert into plan_items (id, group_id, day, time, title, place, budget_cents, participant_ids, notes, position, created_by)
  select coalesce(s.id, gen_random_uuid()), p_group, s.day, s.time, s.title, s.place, coalesce(s.budget_cents, 0),
         coalesce(s.participant_ids, '{}'), s.notes, coalesce(s.position, 0), owner_member
  from jsonb_populate_recordset(null::plan_items, coalesce(p_data->'plan_items', '[]')) s;

  insert into shared_docs (group_id, key, data, version, updated_by)
  select p_group, d.key, d.value, 1, owner_member
  from jsonb_each(coalesce(p_data->'docs', '{}')) d
  where d.key in ('settings','transport','budget','menus','planning','guide');
end $$;

create or replace function public.delete_group(p_group uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_group_owner(p_group) then raise exception 'Réservé au propriétaire du groupe'; end if;
  delete from groups where id = p_group;
end $$;

revoke all on function public.create_group(text, text, int)          from public, anon;
revoke all on function public.preview_group(text)                    from public, anon;
revoke all on function public.join_group(text, uuid, text)           from public, anon;
revoke all on function public.regenerate_join_code(uuid)             from public, anon;
revoke all on function public.set_member_role(uuid, text)            from public, anon;
revoke all on function public.release_member(uuid)                   from public, anon;
revoke all on function public.add_member_slot(uuid, text)            from public, anon;
revoke all on function public.remove_member_slot(uuid)               from public, anon;
revoke all on function public.set_contribution_status(uuid, text)    from public, anon;
revoke all on function public.save_doc(uuid, text, jsonb, int)       from public, anon;
revoke all on function public.restore_snapshot(uuid, jsonb)          from public, anon;
revoke all on function public.delete_group(uuid)                     from public, anon;
revoke all on function public.check_join_rate()                      from public, anon, authenticated;
revoke all on function public.gen_join_code()                        from public, anon, authenticated;

grant execute on function public.create_group(text, text, int)       to authenticated;
grant execute on function public.preview_group(text)                 to authenticated;
grant execute on function public.join_group(text, uuid, text)        to authenticated;
grant execute on function public.regenerate_join_code(uuid)          to authenticated;
grant execute on function public.set_member_role(uuid, text)         to authenticated;
grant execute on function public.release_member(uuid)                to authenticated;
grant execute on function public.add_member_slot(uuid, text)         to authenticated;
grant execute on function public.remove_member_slot(uuid)            to authenticated;
grant execute on function public.set_contribution_status(uuid, text) to authenticated;
grant execute on function public.save_doc(uuid, text, jsonb, int)    to authenticated;
grant execute on function public.restore_snapshot(uuid, jsonb)       to authenticated;
grant execute on function public.delete_group(uuid)                  to authenticated;

-- ---------------------------------------------------------------------
-- 7. REALTIME
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['groups','members','funds','contributions','expenses','checklist_items','checklist_checks','plan_items','shared_docs'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
    execute format('alter table public.%I replica identity full', t);
  end loop;
end $$;
