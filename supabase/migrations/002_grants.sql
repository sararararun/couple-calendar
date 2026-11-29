-- Newer Supabase projects do not grant Data API access to new tables automatically.
-- Row level security policies in 001_init.sql still decide which rows each user sees.
grant usage on schema public to authenticated;
grant select on public.couples to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.events to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant execute on function public.my_couple_id(), public.create_couple(), public.join_couple(text) to authenticated;

-- The notify-partner edge function uses the service role.
grant usage on schema public to service_role;
grant select on public.couples, public.profiles to service_role;
grant select, update on public.events to service_role;
grant select, delete on public.push_subscriptions to service_role;
