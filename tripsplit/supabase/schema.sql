-- TripSplit database schema (run in Supabase SQL Editor)
create extension if not exists pgcrypto;
create type public.trip_role as enum ('Admin','Member');
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '', email text not null default '', avatar_url text,
  created_at timestamptz not null default now()
);
create table public.trips (
  id uuid primary key default gen_random_uuid(), name text not null,
  origin text not null, destination text not null,
  start_date date not null, end_date date not null, currency text not null default 'INR',
  budget_paise bigint not null default 0 check (budget_paise >= 0), closed boolean not null default false,
  invite_code text not null unique default encode(gen_random_bytes(8),'hex'),
  created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create table public.trip_members (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade, role public.trip_role not null default 'Member',
  joined_at timestamptz not null default now(), left_at timestamptz,
  unique(trip_id,user_id), check (left_at is null or left_at >= joined_at)
);
create table public.trip_stops (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null, sort_order integer not null, arrival_at timestamptz, departure_at timestamptz,
  duration text, notes text not null default '', latitude double precision, longitude double precision,
  created_at timestamptz not null default now(), unique(trip_id,sort_order)
);
create table public.route_segments (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id) on delete cascade,
  from_stop_id uuid not null references public.trip_stops(id) on delete cascade,
  to_stop_id uuid not null references public.trip_stops(id) on delete cascade,
  travel_mode text not null check (travel_mode in ('Car / Cab','Bus','Train','Flight','Bike / Two-wheeler','Walking')),
  unique(from_stop_id,to_stop_id)
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id) on delete cascade,
  title text not null, amount_paise bigint not null check (amount_paise > 0),
  category text not null check (category in ('Stay','Food','Transport','Activities','Shopping','Other')),
  expense_at timestamptz not null, paid_by uuid not null references auth.users(id),
  description text not null default '', created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create table public.expense_splits (
  id uuid primary key default gen_random_uuid(), expense_id uuid not null references public.expenses(id) on delete cascade,
  member_user_id uuid not null references auth.users(id), amount_paise bigint not null check (amount_paise >= 0),
  unique(expense_id,member_user_id)
);
create table public.settlements (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id) on delete cascade,
  from_user_id uuid not null references auth.users(id), to_user_id uuid not null references auth.users(id),
  amount_paise bigint not null check (amount_paise > 0), settled_at timestamptz,
  created_at timestamptz not null default now(), check(from_user_id <> to_user_id)
);
create table public.activity_logs (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null, action text not null, details jsonb not null default '{}', created_at timestamptz not null default now()
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid references public.trips(id) on delete cascade, title text not null, body text not null default '', read_at timestamptz,
  created_at timestamptz not null default now()
);

create or replace function public.is_trip_member(p_trip uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.trip_members where trip_id=p_trip and user_id=auth.uid()) $$;
create or replace function public.is_trip_admin(p_trip uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.trip_members where trip_id=p_trip and user_id=auth.uid() and role='Admin') $$;

alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.trip_stops enable row level security;
alter table public.route_segments enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.settlements enable row level security;
alter table public.activity_logs enable row level security;
alter table public.notifications enable row level security;
create policy "profiles visible to authenticated users" on public.profiles for select to authenticated using (true);
create policy "users manage own profile" on public.profiles for all to authenticated using (id=auth.uid()) with check (id=auth.uid());
create policy "members read trips" on public.trips for select to authenticated using (public.is_trip_member(id));
create policy "authenticated users create trips" on public.trips for insert to authenticated with check (created_by=auth.uid());
create policy "admins update trips" on public.trips for update to authenticated using (public.is_trip_admin(id)) with check (public.is_trip_admin(id));
create policy "members read membership" on public.trip_members for select to authenticated using (public.is_trip_member(trip_id) or user_id=auth.uid());
create policy "users join trips" on public.trip_members for insert to authenticated with check (user_id=auth.uid());
create policy "admins manage members" on public.trip_members for update to authenticated using (public.is_trip_admin(trip_id)) with check (public.is_trip_admin(trip_id));
create policy "members manage stops" on public.trip_stops for all to authenticated using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));
create policy "members manage segments" on public.route_segments for all to authenticated using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));
create policy "members read expenses" on public.expenses for select to authenticated using (public.is_trip_member(trip_id));
create policy "members add expenses" on public.expenses for insert to authenticated with check (public.is_trip_member(trip_id) and created_by=auth.uid());
create policy "creators or admins update expenses" on public.expenses for update to authenticated using (created_by=auth.uid() or public.is_trip_admin(trip_id)) with check (created_by=auth.uid() or public.is_trip_admin(trip_id));
create policy "members read splits" on public.expense_splits for select to authenticated using (exists(select 1 from public.expenses e where e.id=expense_id and public.is_trip_member(e.trip_id)));
create policy "members manage splits" on public.expense_splits for all to authenticated using (exists(select 1 from public.expenses e where e.id=expense_id and public.is_trip_member(e.trip_id))) with check (exists(select 1 from public.expenses e where e.id=expense_id and public.is_trip_member(e.trip_id)));
create policy "members read settlements" on public.settlements for select to authenticated using (public.is_trip_member(trip_id));
create policy "members create settlements" on public.settlements for insert to authenticated with check (public.is_trip_member(trip_id));
create policy "members read activity" on public.activity_logs for select to authenticated using (public.is_trip_member(trip_id));
create policy "members add activity" on public.activity_logs for insert to authenticated with check (public.is_trip_member(trip_id) and actor_id=auth.uid());
create policy "users read own notifications" on public.notifications for select to authenticated using (user_id=auth.uid());
create policy "users update own notifications" on public.notifications for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());

-- Enable realtime for collaborative data. Add these tables to the Supabase publication if not already present.
alter publication supabase_realtime add table public.trip_members, public.trip_stops, public.route_segments, public.expenses, public.expense_splits, public.activity_logs;
