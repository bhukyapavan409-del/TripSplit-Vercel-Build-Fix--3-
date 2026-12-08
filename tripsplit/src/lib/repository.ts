import { supabase } from './supabase';
import type { Trip } from '../types';
export type AppUser = { id: string; name: string; email: string };
export const emptyTrip: Trip = {
  id: '', name: 'Your trip', origin: '', destination: '',
  startDate: new Date().toISOString().slice(0,10),
  endDate: new Date().toISOString().slice(0,10), currency: 'INR',
  members: [], stops: [], segments: [], expenses: [], closed: false, budget: 0
};
function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  return supabase;
}
export async function loadLatestTrip(): Promise<Trip | null> {
  const client = requireClient();
  const { data: saved, error: savedError } = await client.from('trip_app_state').select('state')
    .order('updated_at', { ascending: false }).limit(1).maybeSingle();
  if (savedError) throw savedError;
  if (saved?.state) return saved.state as Trip;

  // Backfill compatibility: import a trip already stored in the normalized tables
  // before this app's JSON snapshot migration was installed.
  const { data: row, error: tripError } = await client.from('trips').select('*')
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (tripError) throw tripError;
  if (!row) return null;
  const { data: authData } = await client.auth.getUser();
  if (authData.user && row.created_by === authData.user.id) {
    const { data: ownMembership, error: membershipLookupError } = await client.from('trip_members')
      .select('id').eq('trip_id', row.id).eq('user_id', authData.user.id).maybeSingle();
    if (membershipLookupError) throw membershipLookupError;
    if (!ownMembership) {
      const { error: membershipInsertError } = await client.from('trip_members').insert({ trip_id: row.id, user_id: authData.user.id, role: 'Admin' });
      if (membershipInsertError) throw membershipInsertError;
    }
  }
  const [{ data: memberRows, error: memberError }, { data: stopRows, error: stopError }, { data: expenseRows, error: expenseError }] = await Promise.all([
    client.from('trip_members').select('*').eq('trip_id', row.id).order('joined_at'),
    client.from('trip_stops').select('*').eq('trip_id', row.id).order('sort_order'),
    client.from('expenses').select('*').eq('trip_id', row.id).order('expense_at')
  ]);
  if (memberError) throw memberError;
  if (stopError) throw stopError;
  if (expenseError) throw expenseError;
  const userIds = (memberRows || []).map((m: any) => m.user_id);
  const { data: profiles, error: profileError } = userIds.length
    ? await client.from('profiles').select('id,full_name,email').in('id', userIds)
    : { data: [], error: null };
  if (profileError) throw profileError;
  const expenseIds = (expenseRows || []).map((e: any) => e.id);
  const { data: splitRows, error: splitError } = expenseIds.length
    ? await client.from('expense_splits').select('*').in('expense_id', expenseIds)
    : { data: [], error: null };
  if (splitError) throw splitError;
  const profileById = new Map((profiles || []).map((p: any) => [p.id, p]));
  const stops = (stopRows || []).map((s: any) => ({
    id: s.id, name: s.name, arrival: s.arrival_at?.slice(0,10) || row.start_date,
    departure: s.departure_at?.slice(0,10) || s.arrival_at?.slice(0,10) || row.end_date,
    duration: s.duration || '', notes: s.notes || ''
  }));
  const { data: routeRows, error: routeError } = await client.from('route_segments').select('*').eq('trip_id', row.id);
  if (routeError) throw routeError;
  const routeByPair = new Map((routeRows || []).map((r: any) => [`${r.from_stop_id}|${r.to_stop_id}`, r.travel_mode]));
  const orderedSegments = stops.slice(0, -1).map((stop, index) => ({
    id: (routeRows || []).find((r: any) => r.from_stop_id === stop.id && r.to_stop_id === stops[index + 1]?.id)?.id || crypto.randomUUID(),
    mode: routeByPair.get(`${stop.id}|${stops[index + 1]?.id}`) || 'Car / Cab'
  }));
  const expenses = (expenseRows || []).map((e: any) => ({
    id: e.id, title: e.title, amount: Number(e.amount_paise), category: e.category,
    date: e.expense_at?.slice(0,10) || row.start_date, paidBy: e.paid_by,
    splits: (splitRows || []).filter((s: any) => s.expense_id === e.id).map((s: any) => ({ memberId: s.member_user_id, amount: Number(s.amount_paise) })),
    createdAt: e.created_at
  }));
  return {
    id: row.id, name: row.name, origin: row.origin, destination: row.destination,
    startDate: row.start_date, endDate: row.end_date, currency: row.currency || 'INR',
    budget: Number(row.budget_paise || 0), closed: Boolean(row.closed),
    members: (memberRows || []).map((m: any) => {
      const profile = profileById.get(m.user_id) as any;
      return { id: m.user_id, name: profile?.full_name || profile?.email?.split('@')[0] || 'Traveler', email: profile?.email || '', role: m.role, joinedAt: m.joined_at?.slice(0,10) || row.start_date, leftAt: m.left_at?.slice(0,10) || undefined };
    }),
    stops, segments: orderedSegments, expenses
  };
}
async function syncNormalizedRows(trip: Trip, user: AppUser) {
  const client = requireClient();

  // Remove old route rows first because they reference trip_stops via foreign keys.
  const { error: segmentDeleteError } = await client.from('route_segments').delete().eq('trip_id', trip.id);
  if (segmentDeleteError) throw segmentDeleteError;

  // Upsert stops by their stable IDs instead of deleting/recreating them. This avoids
  // a race where overlapping autosaves delete a stop while another save inserts a route.
  if (trip.stops.length) {
    const stopRows = trip.stops.map((stop, index) => ({
      id: stop.id,
      trip_id: trip.id,
      name: stop.name,
      sort_order: index,
      arrival_at: stop.arrival ? `${stop.arrival}T00:00:00Z` : null,
      departure_at: stop.departure ? `${stop.departure}T00:00:00Z` : null,
      duration: stop.duration || '',
      notes: stop.notes || ''
    }));
    const { error: stopUpsertError } = await client.from('trip_stops').upsert(stopRows, { onConflict: 'id' });
    if (stopUpsertError) throw stopUpsertError;
  }

  // Only insert a route when both referenced stop IDs are in this trip's current stop list.
  const stopIds = new Set(trip.stops.map(stop => stop.id));
  const routeRows = trip.segments.slice(0, Math.max(0, trip.stops.length - 1))
    .map((segment, index) => ({
      id: segment.id,
      trip_id: trip.id,
      from_stop_id: trip.stops[index]?.id,
      to_stop_id: trip.stops[index + 1]?.id,
      travel_mode: segment.mode
    }))
    .filter(row => row.from_stop_id && row.to_stop_id && stopIds.has(row.from_stop_id) && stopIds.has(row.to_stop_id));
  if (routeRows.length) {
    const { error: routeInsertError } = await client.from('route_segments').insert(routeRows);
    if (routeInsertError) throw routeInsertError;
  }

  // Remove stops no longer in the itinerary only after route rows have been rebuilt.
  let staleStopsQuery = client.from('trip_stops').delete().eq('trip_id', trip.id);
  if (trip.stops.length) staleStopsQuery = staleStopsQuery.not('id', 'in', `(${trip.stops.map(stop => stop.id).join(',')})`);
  const { error: staleStopsError } = await staleStopsQuery;
  if (staleStopsError) throw staleStopsError;

  // Expenses and splits are upserted by stable UUID; deleting an expense cascades its splits.
  for (const expense of trip.expenses) {
    const { error: expenseError } = await client.from('expenses').upsert({
      id: expense.id, trip_id: trip.id, title: expense.title, amount_paise: expense.amount,
      category: expense.category, expense_at: `${expense.date}T12:00:00Z`,
      paid_by: expense.paidBy, created_by: user.id, description: ''
    }, { onConflict: 'id' });
    if (expenseError) throw expenseError;
    const { error: clearSplitsError } = await client.from('expense_splits').delete().eq('expense_id', expense.id);
    if (clearSplitsError) throw clearSplitsError;
    const splits = expense.splits.map(split => ({
      expense_id: expense.id, member_user_id: split.memberId, amount_paise: split.amount
    }));
    if (splits.length) {
      const { error: splitError } = await client.from('expense_splits').upsert(splits, { onConflict: 'expense_id,member_user_id' });
      if (splitError) throw splitError;
    }
  }
}

let cloudSaveQueue: Promise<void> = Promise.resolve();

export function saveTripToCloud(trip: Trip, user: AppUser): Promise<void> {
  const task = cloudSaveQueue.then(() => saveTripToCloudSerial(trip, user));
  cloudSaveQueue = task.catch(() => undefined);
  return task;
}

async function saveTripToCloudSerial(trip: Trip, user: AppUser): Promise<void> {
  if (!trip.id) return;
  const client = requireClient();
  const { data: existing, error: lookupError } = await client.from('trips').select('id').eq('id', trip.id).maybeSingle();
  if (lookupError) throw lookupError;
  if (!existing) {
    const { error: tripError } = await client.from('trips').insert({
      id: trip.id, name: trip.name, origin: trip.origin, destination: trip.destination,
      start_date: trip.startDate, end_date: trip.endDate, currency: trip.currency,
      budget_paise: trip.budget, closed: trip.closed, created_by: user.id
    });
    if (tripError) throw tripError;
    const { error: memberError } = await client.from('trip_members').insert({ trip_id: trip.id, user_id: user.id, role: 'Admin' });
    if (memberError) throw memberError;
  }
  const { error: stateError } = await client.from('trip_app_state').upsert({
    trip_id: trip.id, state: trip, updated_by: user.id, updated_at: new Date().toISOString()
  }, { onConflict: 'trip_id' });
  if (stateError) throw stateError;
  await syncNormalizedRows(trip, user);
}
export async function joinTripByInvite(code: string): Promise<Trip> {
  const client = requireClient();
  const { data: tripId, error: joinError } = await client.rpc('join_trip_by_invite_code', { p_code: code });
  if (joinError) throw joinError;
  const { data, error } = await client.from('trip_app_state').select('state').eq('trip_id', tripId).single();
  if (error) throw error;
  const trip = data.state as Trip;
  const { data: authData } = await client.auth.getUser();
  const user = authData.user;
  if (user && !trip.members.some(m => m.id === user.id)) {
    trip.members = [...trip.members, {
      id: user.id, name: user.user_metadata.full_name || user.email?.split('@')[0] || 'Traveler',
      email: user.email || '', role: 'Member', joinedAt: new Date().toISOString().slice(0,10)
    }];
    await saveTripToCloud(trip, { id: user.id, name: user.user_metadata.full_name || user.email?.split('@')[0] || 'Traveler', email: user.email || '' });
  }
  return trip;
}
