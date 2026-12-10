-- ViaVia · update 2: bewaarde plekken en het plekken-overzicht (populair, nieuw).
-- Draai dit één keer in Supabase → SQL Editor (na schema.sql). Opnieuw draaien kan geen kwaad.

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
