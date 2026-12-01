# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Shared calendar PWA for two people (a couple): React 19 + Vite + TypeScript frontend on Vercel, Supabase backend (Postgres + RLS, Auth, Realtime, one Edge Function, pg_cron/pg_net).

## Commands

```bash
npm run dev      # Vite dev server; needs .env (copy .env.example)
npm run build    # tsc -b && vite build (this is the type check)
npm run lint     # eslint .
npm test         # TZ=Asia/Bangkok node --test on src/lib/*.test.ts (roster parsing, free time); single file: TZ=Asia/Bangkok node --test --experimental-strip-types src/lib/time.test.ts
```

Tests are excluded from the app build (`tsconfig.app.json`) and run under plain Node, so `src/lib` files they reach must import each other with `.ts` extensions (type-only imports are fine without).

Frontend env vars (all public, `VITE_*`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_VAPID_PUBLIC_KEY`. Without the first two, `App.tsx` renders a setup notice instead of the app.

## Deployment

- Vercel project is linked to GitHub; every push to `main` auto-deploys production. `vercel.json` rewrites SPA routes to `index.html` but must keep `sw.js`, `manifest.webmanifest` and `*.png` served directly.
- SQL in `supabase/migrations/` is applied by hand (SQL Editor or Management API `database/query`), not by the Supabase CLI migration runner. Run in numeric order.
- Edge function `notify-partner` is deployed with JWT verification off (`supabase/config.toml`, `--no-verify-jwt`); it authenticates callers by the `x-webhook-secret` header instead.

## Architecture

**Data model** (`001_init.sql`): `couples` (with 6-char `invite_code`) ← `profiles` (1:1 with `auth.users`, created by the `on_auth_user_created` trigger) and `events`. Everything is scoped by `couple_id`; RLS uses the `my_couple_id()` security-definer helper. Pairing happens only through the `create_couple()` / `join_couple(code)` RPCs (max two people per couple).

**Grants gotcha** (`002_grants.sql`): this Supabase project does not auto-grant table privileges to `authenticated` or `service_role`. Any new table or function needs explicit `grant` statements for both roles, or the client silently gets nothing (this caused an endless "Loading…" screen) and the edge function reads nothing.

**Frontend flow** (`src/App.tsx`): session → profile → (no `couple_id` → `Pair`) → `CalendarView`. App.tsx owns all data: it loads profiles/events and subscribes to Realtime `postgres_changes` on `events` (filtered by couple) and `profiles`, and also refetches on `visibilitychange` because iOS PWAs drop sockets in the background. Child components write directly via `supabase` and call `onChange` to refetch.

**Event semantics** (`src/types.ts`, `EventSheet.tsx`, `lib/time.ts`): `kind` is `busy | activity | appointment`; `together` means it involves both people (rendered in `--together` color, reminders go to both). "Free together" (`freeTogether`) is computed client-side from all couple events between 8:00 and 22:00; all-day non-activity events block the whole day. In the form, an end time earlier than the start rolls to the next day. Only the owner can edit an event unless it is `together`.

**Notifications pipeline:**
1. Browser: `public/sw.js` (service worker; shows push, opens `/?date=YYYY-MM-DD` on click) + `src/lib/push.ts` (subscribe with VAPID key, upsert into `push_subscriptions`). On iOS, push only works when launched from the Home Screen (standalone); Settings checks this.
2. DB (`003_webhook_and_cron.sql`): trigger `events_notify` on events insert/update → `call_notify()` → `pg_net` POST to the edge function. Updates that only change `reminded`/`updated_at` are skipped to avoid loops. A pg_cron job posts `{"mode":"reminders"}` every minute. The function URL and webhook secret come from **Supabase Vault** (`notify_url`, `webhook_secret`), not from SQL literals.
3. Edge function (`supabase/functions/notify-partner/index.ts`, Deno): webhook mode notifies the partner (not the editor), then also runs the reminder pass so a reminder that is already due is sent right away. Reminder mode sends to owner (or both if `together`) and sets `reminded = true`; the `touch_event` trigger resets `reminded` when `starts_at` or `remind_minutes` change. Expired push subscriptions (404/410) are deleted. Errors return HTTP 500, visible in `net._http_response`.
   Function secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `WEBHOOK_SECRET`, `APP_TIMEZONE` (formats times in notification text).

**Auth:** email + password with email confirmation. On the free plan's default mailer, email templates can't be customized (so no OTP-code emails), and only 2 emails/hour are allowed. The Supabase Site URL must point at the Vercel production URL so confirmation links land in the app.

**Roster import** (crew duties from screenshots of the airline crew app's "Duties" list):
1. `RosterImport.tsx` shrinks screenshots and calls edge function `parse-roster` (JWT required; uses `ANTHROPIC_API_KEY` secret, model `claude-haiku-5-5`, structured output). The function only **transcribes** each duty (code, route, printed local dates/times); it never interprets.
2. `src/lib/roster.ts` does everything deterministic and is unit-tested against a real December roster: duty type from code/route (`classify`), year from printed weekday, airport-local time to UTC via the airport time-zone table, "+1" overnight ends, and synthetic `away` events covering layovers between legs. Unknown airports fall back to Bangkok time with a warning.
3. Review screen, then RPC `apply_roster(p_from, p_to, p_events)` replaces the caller's `source='roster'` events in that range (manual events untouched) and sends **one** summary push (`type: 'ROSTER'` in `notify-partner`); `events_notify` skips per-row pushes for roster inserts.
Roster events are `kind = 'busy'` with `duty_type` (`flight|standby|training|away|leave|rest`); `leave`/`rest` count as free time in `freeTogether`. The importer owns the events, so the crew member imports from their own account. Re-import keeps `pickup`/`together` choices for the same duty code on the same Bangkok day.

**Both view = shared free-time summary** (`CalendarView.tsx`, `lib/time.ts` `freeMinutes`/`upcomingFree`): month cells show free hours together (8:00–22:00, ♥ = whole window), plus a "Next free time together" list of gaps of 2h or more. Crew duty events (any `duty_type` except `office`, imported or picked by hand in `EventSheet`'s Icon row) are hidden from Both unless `pickup` or `together`, but still count in free-time math. `office` (💻 Work) always shows.

**Grab me / pickup** (`006_pickup.sql`): owner sets `pickup` + `pickup_minutes` (30|60) on a ✈ flight event (`duty_type = 'flight'`; the form hides it otherwise and clears it on save). `notify-partner` pushes the partner on request/cancel/time change, and the minute cron pass `handlePickups` reminds the partner `pickup_minutes` before `ends_at` (place = last airport of `route`, else `location`), then sets `pickup_reminded`. Other edits to roster events send no push.

**Quick-add presets** (`008_presets.sql`, `lib/presets.ts`): `profiles.presets` jsonb array (max 12) of `{id,title,duty_type,kind,start,end}`. Saved from the event form ("Save as quick add"), shown as chips under the selected day, removed in Settings. A tap inserts the event at once with a 6 s Undo. Events with a `duty_type` that aren't `together` send no partner push.

**Month summary** (📊 in the top bar, `SummarySheet.tsx`, `lib/summary.ts`): per person and month, totals **duty time** (report→release, not block time) of `flight|standby|training|office` events, plus flights, sectors (from `route`; `+` when a route was cut off), layovers, leave/rest days, weekly bars and a flight list. A duty counts in the month it starts. Opens on the filtered person; in Both, on whoever worked more that month. Shared test fixture: `src/lib/roster.fixture.ts`.

**Security:** every SECURITY DEFINER function in `public` must revoke EXECUTE from `public, anon` (and from `authenticated` for trigger functions) and check `auth.uid()` (`005_security.sql`). Check with the security advisor: `GET /v1/projects/{ref}/advisors/security`.

## Debugging notifications

```sql
select created, status_code, content from net._http_response order by created desc limit 10;  -- edge function replies
select * from cron.job_run_details order by start_time desc limit 5;
select user_id, count(*) from push_subscriptions group by 1;  -- 0 rows = nobody enabled notifications
```
