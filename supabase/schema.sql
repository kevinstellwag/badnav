-- ViaVia · Supabase-schema
-- Accounts (profielen), opgeslagen routes, eigen plekken, beoordelingen en meldingen.
--
-- Uitvoeren: Supabase-dashboard → SQL Editor → New query → plak dit hele bestand → Run.
-- Je kunt het veilig opnieuw draaien (alles is "if not exists" / "or replace").
--
-- Beveiliging: Row Level Security staat op elke tabel aan. Gebruikers kunnen alleen hun eigen
-- gegevens aanmaken, wijzigen en verwijderen. Beoordelingen zijn voor iedereen leesbaar via de
-- view ratings_public (zonder e-mail of gebruikers-ID, en met gemelde reacties afgeschermd).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Profielen: alleen de naam die anderen bij je beoordelingen zien.
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles: eigen profiel lezen" on public.profiles;
create policy "profiles: eigen profiel lezen" on public.profiles
  for select to authenticated using (id = auth.uid());

drop policy if exists "profiles: eigen profiel aanmaken" on public.profiles;
create policy "profiles: eigen profiel aanmaken" on public.profiles
  for insert to authenticated with check (id = auth.uid());

drop policy if exists "profiles: eigen profiel wijzigen" on public.profiles;
create policy "profiles: eigen profiel wijzigen" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Nieuw account → profiel met de naam uit het aanmeldformulier of van Google.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
                  nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
                  split_part(new.email, '@', 1), ''), 40)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Opgeslagen routes
-- ---------------------------------------------------------------------------
create table if not exists public.saved_routes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  start_label text not null default '' check (char_length(start_label) <= 120),
  end_label text not null default '' check (char_length(end_label) <= 120),
  style text not null default 'highlights' check (char_length(style) <= 20),
  distance_m integer not null default 0 check (distance_m >= 0),
  duration_s integer not null default 0 check (duration_s >= 0),
  stop_count smallint not null default 0 check (stop_count between 0 and 50),
  data jsonb not null check (pg_column_size(data) < 64000),
  created_at timestamptz not null default now()
);
create index if not exists saved_routes_user_idx on public.saved_routes (user_id, created_at desc);

alter table public.saved_routes enable row level security;

drop policy if exists "saved_routes: eigen routes" on public.saved_routes;
create policy "saved_routes: eigen routes" on public.saved_routes
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Eigen plekken (Thuis, Werk, eigen naam)
-- ---------------------------------------------------------------------------
create table if not exists public.saved_places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type text not null check (type in ('home', 'work', 'custom')),
  name text not null default '' check (char_length(name) <= 40),
  address text not null default '' check (char_length(address) <= 200),
  lng double precision not null check (lng between -180 and 180),
  lat double precision not null check (lat between -90 and 90),
  created_at timestamptz not null default now()
);
-- Thuis en Werk maar één keer per gebruiker.
create unique index if not exists saved_places_one_home_work on public.saved_places (user_id, type) where type in ('home', 'work');

alter table public.saved_places enable row level security;

drop policy if exists "saved_places: eigen plekken" on public.saved_places;
create policy "saved_places: eigen plekken" on public.saved_places
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Beoordelingen: 1–5 sterren + optionele korte reactie, één per gebruiker per plek.
-- ---------------------------------------------------------------------------
create table if not exists public.ratings (
  id uuid primary key default gen_random_uuid(),
  place_key text not null check (char_length(place_key) between 3 and 160),
  place_name text not null default '' check (char_length(place_name) <= 120),
  place_kind text not null default '' check (char_length(place_kind) <= 20),
  lng double precision,
  lat double precision,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 280),
  -- visible = zichtbaar · reported = gemeld, reactie afgeschermd tot beoordeeld · hidden = verwijderd door moderator
  status text not null default 'visible' check (status in ('visible', 'reported', 'hidden')),
  report_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (place_key, user_id)
);
create index if not exists ratings_place_idx on public.ratings (place_key);
create index if not exists ratings_status_idx on public.ratings (status) where status <> 'visible';

alter table public.ratings enable row level security;

-- Lezen gaat via de views hieronder; in de tabel zelf zie je alleen je eigen beoordelingen.
drop policy if exists "ratings: eigen lezen" on public.ratings;
create policy "ratings: eigen lezen" on public.ratings
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "ratings: eigen plaatsen" on public.ratings;
create policy "ratings: eigen plaatsen" on public.ratings
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "ratings: eigen wijzigen" on public.ratings;
create policy "ratings: eigen wijzigen" on public.ratings
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "ratings: eigen verwijderen" on public.ratings;
create policy "ratings: eigen verwijderen" on public.ratings
  for delete to authenticated using (user_id = auth.uid());

-- Gebruikers mogen status en meldingen niet zelf zetten; alleen de moderator (service role).
create or replace function public.ratings_guard()
returns trigger
language plpgsql
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and current_user not in ('postgres', 'supabase_admin') then
    if tg_op = 'INSERT' then
      new.status := 'visible';
      new.report_count := 0;
      new.user_id := auth.uid();
    else
      new.status := old.status;
      new.report_count := old.report_count;
      new.user_id := old.user_id;
      new.place_key := old.place_key;
      new.created_at := old.created_at;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists ratings_guard on public.ratings;
create trigger ratings_guard
  before insert or update on public.ratings
  for each row execute function public.ratings_guard();

-- ---------------------------------------------------------------------------
-- Meldingen ("rapporteer"): één per gebruiker per reactie.
-- ---------------------------------------------------------------------------
create table if not exists public.rating_reports (
  id uuid primary key default gen_random_uuid(),
  rating_id uuid not null references public.ratings (id) on delete cascade,
  reporter_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reason text not null default 'inappropriate' check (char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  unique (rating_id, reporter_id)
);

alter table public.rating_reports enable row level security;

drop policy if exists "rating_reports: melden" on public.rating_reports;
create policy "rating_reports: melden" on public.rating_reports
  for insert to authenticated
  with check (
    reporter_id = auth.uid()
    -- Je eigen reactie melden kan niet.
    and not exists (select 1 from public.ratings r where r.id = rating_id and r.user_id = auth.uid())
  );

drop policy if exists "rating_reports: eigen meldingen lezen" on public.rating_reports;
create policy "rating_reports: eigen meldingen lezen" on public.rating_reports
  for select to authenticated using (reporter_id = auth.uid());

-- Een melding zet de reactie op "reported" (afgeschermd tot een moderator kijkt).
create or replace function public.on_rating_reported()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.ratings
     set report_count = report_count + 1,
         status = case when status = 'visible' then 'reported' else status end
   where id = new.rating_id;
  return new;
end;
$$;

drop trigger if exists on_rating_reported on public.rating_reports;
create trigger on_rating_reported
  after insert on public.rating_reports
  for each row execute function public.on_rating_reported();

-- ---------------------------------------------------------------------------
-- Openbare views (lezen zonder account). Bewust zonder security_invoker: ze tonen precies
-- wat iedereen mag zien en niets meer (geen user_id, geen e-mail, gemelde tekst afgeschermd).
-- ---------------------------------------------------------------------------
create or replace view public.ratings_public as
select
  r.id,
  r.place_key,
  r.stars,
  case when r.status = 'visible' or r.user_id = auth.uid() then r.comment else null end as comment,
  r.status,
  nullif(p.display_name, '') as author,
  (r.user_id = auth.uid()) as mine,
  r.created_at,
  r.updated_at
from public.ratings r
left join public.profiles p on p.id = r.user_id
where r.status <> 'hidden' or r.user_id = auth.uid();

create or replace view public.place_rating_summary as
select
  place_key,
  round(avg(stars)::numeric, 2) as avg_stars,
  count(*)::int as rating_count
from public.ratings
where status <> 'hidden'
group by place_key;

revoke all on public.ratings_public, public.place_rating_summary from anon, authenticated;
grant select on public.ratings_public, public.place_rating_summary to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Bewaarde plekken (los van routes): je favoriete cafés, uitzichtpunten, enz.
-- ---------------------------------------------------------------------------
create table if not exists public.favorite_places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  place_key text not null check (char_length(place_key) between 3 and 160),
  name text not null default '' check (char_length(name) <= 120),
  kind text not null default '' check (char_length(kind) <= 20),
  address text not null default '' check (char_length(address) <= 200),
  lng double precision not null check (lng between -180 and 180),
  lat double precision not null check (lat between -90 and 90),
  created_at timestamptz not null default now(),
  unique (user_id, place_key)
);

alter table public.favorite_places enable row level security;

drop policy if exists "favorite_places: eigen plekken" on public.favorite_places;
create policy "favorite_places: eigen plekken" on public.favorite_places
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Openbare reacties: nu ook met naam, soort en positie van de plek (voor de "Nieuw"-lijst).
-- (Nieuwe kolommen staan achteraan; zo kan "create or replace" de view bijwerken.)
-- ---------------------------------------------------------------------------
create or replace view public.ratings_public as
select
  r.id,
  r.place_key,
  r.stars,
  case when r.status = 'visible' or r.user_id = auth.uid() then r.comment else null end as comment,
  r.status,
  nullif(p.display_name, '') as author,
  (r.user_id = auth.uid()) as mine,
  r.created_at,
  r.updated_at,
  r.place_name,
  r.place_kind,
  r.lng,
  r.lat
from public.ratings r
left join public.profiles p on p.id = r.user_id
where r.status <> 'hidden' or r.user_id = auth.uid();

-- ---------------------------------------------------------------------------
-- Alle beoordeelde plekken met gemiddelde, aantal en de nieuwste reactie.
-- ---------------------------------------------------------------------------
create or replace view public.places_public as
select
  r.place_key,
  max(r.place_name) as place_name,
  max(r.place_kind) as place_kind,
  avg(r.lng) as lng,
  avg(r.lat) as lat,
  round(avg(r.stars)::numeric, 2) as avg_stars,
  count(*)::int as rating_count,
  max(r.updated_at) as last_rated_at,
  (
    select r2.comment
      from public.ratings r2
     where r2.place_key = r.place_key and r2.status = 'visible' and r2.comment is not null
     order by r2.updated_at desc
     limit 1
  ) as last_comment
from public.ratings r
where r.status <> 'hidden'
group by r.place_key;

revoke all on public.ratings_public, public.places_public from anon, authenticated;
grant select on public.ratings_public, public.places_public to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Korte deellinks
-- ---------------------------------------------------------------------------
create table if not exists public.shared_routes (
  id text primary key check (id ~ '^[A-Za-z0-9]{7,12}$'),
  params text not null check (char_length(params) <= 4000),
  title text not null default '' check (char_length(title) <= 160),
  summary text not null default '' check (char_length(summary) <= 300),
  card jsonb check (card is null or pg_column_size(card) < 40000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.shared_routes enable row level security;

drop policy if exists "shared_routes: iedereen mag delen" on public.shared_routes;
create policy "shared_routes: iedereen mag delen" on public.shared_routes
  for insert to anon, authenticated
  with check (created_by is null or created_by = auth.uid());

drop policy if exists "shared_routes: iedereen mag openen" on public.shared_routes;
create policy "shared_routes: iedereen mag openen" on public.shared_routes
  for select to anon, authenticated using (true);

-- ---------------------------------------------------------------------------
-- Account verwijderen vanuit de app (verplicht voor de App Store).
-- Verwijdert de gebruiker; profiel, routes, plekken, beoordelingen en meldingen gaan mee (cascade).
-- ---------------------------------------------------------------------------
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------------------
-- Moderatie (in de SQL Editor, als beheerder):
--
--   Gemelde reacties bekijken:
--     select id, place_name, stars, comment, report_count, updated_at
--       from public.ratings where status = 'reported' order by updated_at desc;
--
--   Reactie verbergen:          update public.ratings set status = 'hidden'  where id = '…';
--   Reactie weer tonen (ok):    update public.ratings set status = 'visible' where id = '…';
-- ---------------------------------------------------------------------------
