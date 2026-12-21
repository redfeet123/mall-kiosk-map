-- Mall Kiosk Map — Supabase Schema & Row-Level Security
-- Run this once in your Supabase project's SQL Editor.

create extension if not exists "pgcrypto";

-- 1. Floors table
create table if not exists public.floors (
  id text primary key, -- 'ground-floor', 'first-floor', 'restaurant-floor'
  label text not null, -- 'GF', '1F', 'RF'
  title text not null,
  view_box text not null default '0 0 1920 1080',
  sort_order integer not null default 0
);

-- 2. Units table (stores, empty spaces, services, walls, corridors)
create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  floor_id text not null references public.floors(id) on delete cascade,
  slug text not null,
  name text not null,
  type text not null check (type in ('retail', 'food', 'fun', 'banking', 'empty', 'service', 'path', 'wall')),
  icon text,
  description text,
  logo_url text,
  brand_color text,             -- Optional hex color e.g. '#e0007a' for 3D boundary walls & badges
  polygon jsonb not null,       -- GeoJSON Polygon coordinates: [[[x, y], ...]]
  route_points jsonb,           -- Array of {x, y} or array of routes [[{x, y}, ...]]
  updated_at timestamptz not null default now(),
  updated_by text,
  unique (floor_id, slug)
);

-- Idempotent migration for existing databases
alter table public.units add column if not exists brand_color text;

create index if not exists idx_units_floor_id on public.units(floor_id);

-- 3. Audit logs table
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid references public.units(id) on delete set null,
  action text not null, -- 'create', 'update', 'mark_empty', 'delete'
  actor_email text not null,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

-- Auto-update updated_at on units
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_units_updated_at on public.units;
create trigger trg_units_updated_at
  before update on public.units
  for each row execute function public.set_updated_at();

-- 4. Row-Level Security (RLS)
alter table public.floors enable row level security;
alter table public.units enable row level security;
alter table public.audit_logs enable row level security;

-- Public read-only access for kiosks
drop policy if exists "Public can read floors" on public.floors;
create policy "Public can read floors"
  on public.floors for select using (true);

drop policy if exists "Public can read units" on public.units;
create policy "Public can read units"
  on public.units for select using (true);

-- Registered (authenticated) mall staff can write
drop policy if exists "Authenticated staff can insert units" on public.units;
create policy "Authenticated staff can insert units"
  on public.units for insert to authenticated with check (true);

drop policy if exists "Authenticated staff can update units" on public.units;
create policy "Authenticated staff can update units"
  on public.units for update to authenticated using (true) with check (true);

drop policy if exists "Authenticated staff can delete units" on public.units;
create policy "Authenticated staff can delete units"
  on public.units for delete to authenticated using (true);

drop policy if exists "Authenticated staff can read audit logs" on public.audit_logs;
create policy "Authenticated staff can read audit logs"
  on public.audit_logs for select to authenticated using (true);

drop policy if exists "Authenticated staff can insert audit logs" on public.audit_logs;
create policy "Authenticated staff can insert audit logs"
  on public.audit_logs for insert to authenticated with check (true);

-- 5. Storage bucket for store logos
insert into storage.buckets (id, name, public)
values ('logos', 'logos', true)
on conflict (id) do nothing;

drop policy if exists "Public can view logos" on storage.objects;
create policy "Public can view logos"
  on storage.objects for select using (bucket_id = 'logos');

drop policy if exists "Authenticated staff can upload logos" on storage.objects;
create policy "Authenticated staff can upload logos"
  on storage.objects for insert to authenticated with check (bucket_id = 'logos');

drop policy if exists "Authenticated staff can update logos" on storage.objects;
create policy "Authenticated staff can update logos"
  on storage.objects for update to authenticated using (bucket_id = 'logos');

-- 6. Enable Realtime on units so kiosks refresh instantly on admin edits
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'units'
  ) then
    alter publication supabase_realtime add table public.units;
  end if;
end $$;

