-- Run this AFTER deploying the notify-partner function.
-- Replace YOUR-PROJECT-REF and YOUR-WEBHOOK-SECRET before running.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'couple-calendar-reminders',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/notify-partner',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', 'YOUR-WEBHOOK-SECRET'),
    body := '{"mode":"reminders"}'::jsonb
  );
  $$
);
