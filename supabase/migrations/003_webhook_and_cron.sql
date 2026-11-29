-- Calls the notify-partner edge function when events change, and every 5 minutes for reminders.
-- Before running, store two Vault secrets (SQL Editor):
--   select vault.create_secret('https://YOUR-PROJECT-REF.supabase.co/functions/v1/notify-partner', 'notify_url');
--   select vault.create_secret('YOUR-WEBHOOK-SECRET', 'webhook_secret');
create extension if not exists pg_net;
create extension if not exists pg_cron;

create or replace function public.call_notify(payload jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  url text := (select decrypted_secret from vault.decrypted_secrets where name = 'notify_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'webhook_secret');
begin
  if url is null or secret is null then return; end if;
  perform net.http_post(
    url := url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', secret),
    body := payload
  );
end $$;
revoke execute on function public.call_notify(jsonb) from public, anon, authenticated;

create or replace function public.events_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Skip updates that only flip the reminder flag.
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'reminded' - 'updated_at') = (to_jsonb(old) - 'reminded' - 'updated_at') then
    return new;
  end if;
  perform public.call_notify(jsonb_build_object('type', tg_op, 'record', to_jsonb(new), 'old_record', to_jsonb(old)));
  return new;
end $$;

drop trigger if exists events_notify on public.events;
create trigger events_notify after insert or update on public.events
  for each row execute function public.events_notify();

select cron.unschedule(jobid) from cron.job where jobname = 'couple-calendar-reminders';
select cron.schedule('couple-calendar-reminders', '*/5 * * * *', $$select public.call_notify('{"mode":"reminders"}'::jsonb)$$);
