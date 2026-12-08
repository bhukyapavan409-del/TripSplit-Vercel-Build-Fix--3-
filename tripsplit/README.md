# TripSplit

A collaborative group trip planner and expense settlement app built for the GDG IIT Patna × Hack2Skill TripSplit challenge.

## Included

- Login and signup UI; Supabase email/password auth and optional Google OAuth
- Demo mode when Supabase credentials are not configured (local browser storage)
- Trip dashboard and create-trip flow
- Browser-local invite link and member join flow in demo mode
- Multi-stop itinerary with add/remove/reorder and six transport modes
- Expense tracking with equal and exact splits, participant selection and paise-safe arithmetic
- Late-joiner / early-leaver default eligibility when creating expenses
- Live balance calculations and greedy debt simplification
- Category, member and day-wise analytics
- Responsive mobile and desktop layout
- Itinerary reorder keeps existing route modes attached to their stop pairs; removing a stop reconnects the route
- Supabase schema and row-level security starter policies

## Run locally

```bash
npm install
cp .env.example .env
npm run dev
```

Open the local URL printed by Vite. Without Supabase environment variables, TripSplit runs in demo mode and stores data in the current browser's localStorage. Demo login accepts any valid email and a password of at least 6 characters. This mode is useful for previewing the interface but is not multi-user or cross-device collaboration.

## Supabase setup (required for cloud mode)

1. Create or open your Supabase project.
2. If you have **already run** `supabase/schema.sql` and can see the existing tables, do **not** run it again. Run `supabase/migration_cloud_persistence.sql` once in the Supabase SQL Editor. It adds the RLS-protected `trip_app_state` snapshot table and the secure invite-join function without dropping existing data.
3. If this is a brand-new Supabase project, run `supabase/schema.sql` first, then run `supabase/migration_cloud_persistence.sql`.
4. Copy `.env.example` to `.env` and set your project URL and anon/public key:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY
```

5. In Supabase Authentication, enable Email/Password. Configure the Site URL and Redirect URLs for your local and deployed app domains. If email confirmation is enabled, users must confirm their email before logging in.
6. Install and run:

```bash
npm install
npm run dev
```

7. Sign up / log in, create a trip, and wait for the header status to show **Synced with Supabase**. Refresh the page to verify the trip reloads from the cloud. Copy the invite link and open it in a second browser profile after signing in with a different account to test joining and live updates.

### Cloud persistence details

- Supabase Auth is used for real account identity; the browser-only demo identity is not used when Supabase credentials are configured.
- The `trips`, `trip_members`, `trip_stops`, `route_segments`, `expenses`, and `expense_splits` tables receive the corresponding relational records.
- `trip_app_state` stores the complete application model as JSONB so the existing UI can round-trip member labels, ordering, dates, and split details without losing fields. Row-level security restricts it to authenticated trip members.
- Realtime updates on `trip_app_state` refresh the open trip in other signed-in sessions.
- Invite links are validated by the `join_trip_by_invite_code` security-definer function; the app's current link carries the trip UUID, which is also accepted by that function.
- Balances and the simplified settlement plan are calculated deterministically from the cloud-synced expense and split data. This build displays settlement recommendations; it does not process bank transfers or mark external payments as completed.
- Never put a Supabase service-role key in the frontend. Use only the anon/publishable key.

If the header shows **Sync error**, hover over the status text to see the Supabase error. Common causes are a missing migration, disabled Email auth, an incorrect `.env` value, or an RLS policy not applied to the project.

## Deploy

- Push this folder to your own GitHub repository.
- Import the repository into Vercel.
- Build command: `npm run build`
- Output directory: `dist`
- Add the two `VITE_SUPABASE_*` environment variables in Vercel if using Supabase.

## Financial logic

All amounts in the client model are integer paise. Equal splitting uses quotient and distributes remainder paise deterministically, so shares always sum exactly to the expense total. Net balance is `amount paid - amount consumed`. Settlement uses greedy debtor-creditor matching to produce a concise valid payment plan. The settlement logic is deterministic code, never LLM output.

Late joiner and early leaver eligibility defaults to the member's active date interval when the expense form date changes. The expense participant selector remains editable so an Admin can explicitly include a person in an earlier cost where appropriate.

## Hackathon demo scenario

The default demo trip is Rajasthan Adventure: Delhi → Jaipur → Ajmer → Pushkar → Udaipur. It includes Aman, Riya, Karan and Neha (joining later), with hotel, dinner and scooter rental expenses. Neha is excluded from the earlier hotel and dinner splits.

## Remaining limitations

- The map area is a visual placeholder; add Leaflet/OSM tiles and geocoding for a fully interactive map.
- Add automated unit/integration tests and verify hidden edge cases before public production use.
- Expense data is stored in relational tables and the shared JSON snapshot; verify the Supabase migration and RLS policies in your own project before the live demo.
