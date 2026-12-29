-- Date à laquelle un set a été marqué comme monté (accueil : « dernier set monté »).
alter table public.owned_sets add column if not exists built_at timestamptz;
comment on column public.owned_sets.built_at is 'Date à laquelle le set a été marqué comme monté (accueil : dernier set monté).';
