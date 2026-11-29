# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Shared calendar PWA for two people (a couple): React 19 + Vite + TypeScript frontend on Vercel, Supabase backend (Postgres + RLS, Auth, Realtime, one Edge Function, pg_cron/pg_net).

## Commands

```bash
npm run dev      # Vite dev server; needs .env (copy .env.example)
npm run build    # tsc -b && vite build (this is the type check)
npm run lint     # eslint .
```

There is no test suite. Verify with `npm run build` and `npm run lint`.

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

## Debugging notifications

```sql
select created, status_code, content from net._http_response order by created desc limit 10;  -- edge function replies
select * from cron.job_run_details order by start_time desc limit 5;
select user_id, count(*) from push_subscriptions group by 1;  -- 0 rows = nobody enabled notifications
```
