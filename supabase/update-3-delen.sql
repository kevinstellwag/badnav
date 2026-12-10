-- ViaVia · update 3: korte deellinks (badnav.vercel.app/r/abc1234).
-- Draai dit één keer in Supabase → SQL Editor. Opnieuw draaien kan geen kwaad.
--
-- Iedereen (ook zonder account) kan een gedeelde route aanmaken en openen. Wijzigen of
-- verwijderen kan niemand via de app. Er staat alleen in wat ook al in de lange link stond.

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
