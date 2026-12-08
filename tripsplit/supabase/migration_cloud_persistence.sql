-- TripSplit cloud persistence migration. Safe to run after the existing schema.sql.
drop policy if exists "creators read own trips" on public.trips;
create policy "creators read own trips" on public.trips for select to authenticated using (created_by=auth.uid());
create table if not exists public.trip_app_state (
  trip_id uuid primary key references public.trips(id) on delete cascade,
  state jsonb not null,
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.trip_app_state enable row level security;
drop policy if exists "trip members read app state" on public.trip_app_state;
create policy "trip members read app state" on public.trip_app_state
  for select to authenticated using (public.is_trip_member(trip_id));
drop policy if exists "trip members insert app state" on public.trip_app_state;
create policy "trip members insert app state" on public.trip_app_state
  for insert to authenticated with check (public.is_trip_member(trip_id) and updated_by=auth.uid());
drop policy if exists "trip members update app state" on public.trip_app_state;
create policy "trip members update app state" on public.trip_app_state
  for update to authenticated using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id) and updated_by=auth.uid());

create or replace function public.join_trip_by_invite_code(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v_trip_id uuid;
begin
  if auth.uid() is null then raise exception 'Please log in before joining a trip'; end if;
  select id into v_trip_id from public.trips where invite_code = p_code or id::text = p_code;
  if v_trip_id is null then raise exception 'This invite code is invalid or expired'; end if;
  insert into public.trip_members(trip_id,user_id,role)
    values(v_trip_id,auth.uid(),'Member')
    on conflict (trip_id,user_id) do nothing;
  return v_trip_id;
end;
$$;
grant execute on function public.join_trip_by_invite_code(text) to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.trip_app_state;
exception when duplicate_object then null;
end $$;

-- The application synchronizes itinerary and expense rows as well as the complete JSON state.
drop policy if exists "members manage expense rows" on public.expenses;
create policy "members manage expense rows" on public.expenses
  for all to authenticated using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id) and created_by=auth.uid());
