# Our Calendar

A shared calendar for two people. See each other's schedule, find free time together,
plan activities and appointments, and get push notifications on iPhone.

Stack: React + Vite (frontend, hosted on Vercel), Supabase (auth, Postgres, realtime, edge function).

## Features
- Email sign-in with a 6-digit code (works inside the iPhone home-screen app)
- Pair with your partner using an invite code
- Month view with colored dots per person; filter Both / Me / Partner
- Event types: Activity, Appointment, Busy; mark events as "Together"
- "Free together" shows times when neither of you is busy (8am–10pm); tap one to plan something
- Live sync between both phones
- Push notifications when your partner adds or changes an event
- Reminders (at start, 15 min, 1 hour, 1 day before)

## Setup

### 1. Supabase project
1. Create a project at https://supabase.com.
2. Open **SQL Editor**, paste `supabase/migrations/001_init.sql`, and run it.
3. **Authentication > Email Templates > Magic Link**: put `{{ .Token }}` in the template so the email shows the 6-digit code.
   Example body: `<p>Your code: <b>{{ .Token }}</b></p>`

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

### 4. Database webhook (partner notifications)
**Database > Webhooks > Create**:
- Table: `events`, events: Insert + Update
- Type: HTTP Request, POST, URL `https://YOUR-PROJECT-REF.supabase.co/functions/v1/notify-partner`
- Header: `x-webhook-secret` = your webhook secret

### 5. Reminders
Edit `supabase/migrations/002_reminders_cron.sql` (project ref + secret), then run it in the SQL Editor.
It checks for due reminders every 5 minutes.

### 6. Run locally
```bash
cp .env.example .env   # fill in values
npm install
npm run dev
```

### 7. Deploy to Vercel
Import the repo at https://vercel.com/new. Add the three `VITE_*` variables from `.env.example`.
Then in Supabase **Authentication > URL Configuration**, set Site URL to your Vercel URL.

### 8. On each iPhone (iOS 16.4+)
1. Open the Vercel URL in Safari.
2. Tap Share, then **Add to Home Screen**.
3. Open the app from the home screen, sign in, then Settings > **Turn on notifications**.
