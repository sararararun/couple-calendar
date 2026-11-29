# Our Calendar

A shared calendar for two people. See each other's schedule, find free time together,
plan activities and appointments, and get push notifications on iPhone.

Stack: React + Vite (frontend, hosted on Vercel), Supabase (auth, Postgres, realtime, edge function).

## Features
- Email + password sign-in (confirm your email once, then sign in inside the iPhone home-screen app)
- Pair with your partner using an invite code
- Month view with colored dots per person; filter Both / Me / Partner
- Event types: Activity, Appointment, Busy; mark events as "Together"
- "Free together" shows times when neither of you is busy (8am–10pm); tap one to plan something
- Live sync between both phones
- Push notifications when your partner adds or changes an event
- Reminders (at start, 15 min, 1 hour, 1 day before)
- Both view summarises when you're both free; "Grab me" asks the partner for a pickup with a reminder 30 min or 1 hour before
- Crew roster import: screenshot the crew app's Duties list, review, and add all duties with ✈ / ⏱ / 📘 / 🏨 / 🌴 icons (needs an Anthropic API key)

## Setup

### 1. Supabase project
1. Create a project at https://supabase.com.
2. Open **SQL Editor**, paste `supabase/migrations/001_init.sql`, and run it.

### 2. Push keys
```bash
npx web-push generate-vapid-keys
```
Keep both keys. Pick any long random string as the webhook secret.

### 3. Edge function
```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com WEBHOOK_SECRET=... APP_TIMEZONE=Asia/Bangkok
npx supabase functions deploy notify-partner --no-verify-jwt
```
`APP_TIMEZONE` sets the time zone shown in notification text.

### 4. Notifications and reminders
In the SQL Editor, store the function URL and webhook secret in Vault:
```sql
select vault.create_secret('https://YOUR-PROJECT-REF.supabase.co/functions/v1/notify-partner', 'notify_url');
select vault.create_secret('YOUR-WEBHOOK-SECRET', 'webhook_secret');
```
Then run `supabase/migrations/003_webhook_and_cron.sql`. It notifies the partner when events change
and checks for due reminders every minute.

### Roster import (optional)
Run `supabase/migrations/004_roster.sql` (first statement on its own), then `005_security.sql`.
Deploy `parse-roster` (keeps JWT verification on) and set its key:
```bash
npx supabase functions deploy parse-roster
npx supabase secrets set ANTHROPIC_API_KEY=...
```

### 5. Run locally
```bash
cp .env.example .env   # fill in values
npm install
npm run dev
```

### 6. Deploy to Vercel
Import the repo at https://vercel.com/new. Add the three `VITE_*` variables from `.env.example`.
Then in Supabase **Authentication > URL Configuration**, set Site URL to your Vercel URL.

### 7. On each iPhone (iOS 16.4+)
1. Open the Vercel URL in Safari.
2. Tap Share, then **Add to Home Screen**.
3. Open the app from the home screen. Create an account, tap the link in the confirmation email, then sign in.
4. In Settings, tap **Turn on notifications**.
