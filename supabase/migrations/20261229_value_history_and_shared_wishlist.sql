-- Suivi de la valeur de la collection : un relevé par jour (le plus récent du jour remplace le précédent).
create table if not exists public.value_snapshots (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day date not null default current_date,
  sets integer not null default 0,
  pieces integer not null default 0,
  paid numeric not null default 0,
  value numeric not null default 0,
  primary key (user_id, day)
);
alter table public.value_snapshots enable row level security;
drop policy if exists "own rows" on public.value_snapshots;
create policy "own rows" on public.value_snapshots for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Liste de souhaits partagée : un lien secret par personne.
create table if not exists public.wishlist_shares (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  token text not null unique default encode(gen_random_bytes(12), 'hex'),
  display_name text,
  created_at timestamptz not null default now()
);
alter table public.wishlist_shares enable row level security;
drop policy if exists "own rows" on public.wishlist_shares;
create policy "own rows" on public.wishlist_shares for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Cadeaux réservés par les proches. Aucune politique : le propriétaire de la liste ne peut pas
-- lire qui a réservé quoi ; seules les fonctions ci-dessous y accèdent.
create table if not exists public.wishlist_gifts (
  wishlist_id uuid primary key references public.wishlist(id) on delete cascade,
  reserved_by text not null,
  reserved_at timestamptz not null default now()
);
alter table public.wishlist_gifts enable row level security;

create or replace function public.get_shared_wishlist(p_token text)
returns json language plpgsql stable security definer set search_path = public as $$
declare v_user uuid; v_name text;
begin
  select user_id, display_name into v_user, v_name from wishlist_shares where token = p_token;
  if v_user is null then return null; end if;
  return json_build_object(
    'name', v_name,
    'items', coalesce((
      select json_agg(json_build_object(
        'id', w.id, 'set_num', w.set_num, 'name', w.name, 'theme_name', w.theme_name, 'year', w.year,
        'num_parts', w.num_parts, 'img_url', w.img_url, 'estimated_price', w.estimated_price,
        'priority', w.priority, 'reserved', g.wishlist_id is not null)
        order by w.priority, w.created_at desc)
      from wishlist w left join wishlist_gifts g on g.wishlist_id = w.id
      where w.user_id = v_user), '[]'::json));
end $$;

create or replace function public.reserve_wishlist_gift(p_token text, p_item uuid, p_name text, p_cancel boolean default false)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_name text := left(trim(coalesce(p_name, '')), 60);
begin
  select user_id into v_user from wishlist_shares where token = p_token;
  if v_user is null or v_name = '' then return false; end if;
  if not exists (select 1 from wishlist where id = p_item and user_id = v_user) then return false; end if;
  if p_cancel then
    delete from wishlist_gifts where wishlist_id = p_item and lower(reserved_by) = lower(v_name);
    return found;
  end if;
  insert into wishlist_gifts (wishlist_id, reserved_by) values (p_item, v_name) on conflict do nothing;
  return found;
end $$;

revoke all on function public.get_shared_wishlist(text) from public;
revoke all on function public.reserve_wishlist_gift(text, uuid, text, boolean) from public;
grant execute on function public.get_shared_wishlist(text) to anon, authenticated;
grant execute on function public.reserve_wishlist_gift(text, uuid, text, boolean) to anon, authenticated;
