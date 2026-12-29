-- Photos de la collection : vues d'ensemble, vitrines, pièces de la maison.
-- Les fichiers vont dans le bucket privé collection-photos sous <user_id>/gallery/.
create table if not exists public.collection_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  path text not null,
  caption text,
  room text,
  taken_on date,
  width int,
  height int,
  set_ids uuid[] not null default '{}',
  is_cover boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists collection_photos_user_idx on public.collection_photos(user_id, taken_on desc, created_at desc);
alter table public.collection_photos enable row level security;
drop policy if exists "own rows" on public.collection_photos;
create policy "own rows" on public.collection_photos for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
