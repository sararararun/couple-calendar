-- Crew roster import: duty events created from a roster screenshot.
-- Run the first statement on its own: a new enum value cannot be used in the same transaction.
alter type public.event_kind add value if not exists 'work';

-- ---- run the rest separately ----
alter table public.events
  add column if not exists duty_type text
    check (duty_type in ('flight', 'standby', 'training', 'away', 'leave', 'rest')),
  add column if not exists duty_code text,
  add column if not exists route text,
  add column if not exists source text not null default 'manual' check (source in ('manual', 'roster'));

-- Used when a re-import replaces the owner's earlier roster events in a date range.
create index if not exists events_owner_roster_time
  on public.events (owner_id, starts_at) where source = 'roster';

-- Replace the caller's roster events in [p_from, p_to] with p_events, in one transaction.
-- Manual events are never touched. Sends one summary push to the partner.
create or replace function public.apply_roster(p_from timestamptz, p_to timestamptz, p_events jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  cid uuid;
  n int;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  select couple_id into cid from public.profiles where id = uid;
  if cid is null then raise exception 'Join a calendar first'; end if;
  if p_to < p_from or p_to - p_from > interval '62 days' then
    raise exception 'Roster range must be at most two months';
  end if;
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 200 then
    raise exception 'Too many roster entries';
  end if;

  delete from public.events
  where owner_id = uid and source = 'roster' and starts_at >= p_from and starts_at <= p_to;

  insert into public.events
    (couple_id, owner_id, title, kind, starts_at, ends_at, all_day, together, duty_type, duty_code, route, source)
  select cid, uid, left(e->>'title', 120), 'work', (e->>'starts_at')::timestamptz, (e->>'ends_at')::timestamptz,
         coalesce((e->>'all_day')::boolean, false), false,
         e->>'duty_type', left(e->>'duty_code', 120), left(e->>'route', 60), 'roster'
  from jsonb_array_elements(p_events) e;
  get diagnostics n = row_count;

  perform public.call_notify(jsonb_build_object(
    'type', 'ROSTER', 'owner_id', uid, 'couple_id', cid, 'count', n, 'from', p_from, 'to', p_to));
  return n;
end $$;

revoke execute on function public.apply_roster(timestamptz, timestamptz, jsonb) from public, anon;
grant execute on function public.apply_roster(timestamptz, timestamptz, jsonb) to authenticated;

-- One summary push per import instead of one per duty.
create or replace function public.events_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.source = 'roster' and tg_op = 'INSERT' then
    return new;
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'reminded' - 'updated_at') = (to_jsonb(old) - 'reminded' - 'updated_at') then
    return new;
  end if;
  perform public.call_notify(jsonb_build_object('type', tg_op, 'record', to_jsonb(new), 'old_record', to_jsonb(old)));
  return new;
end $$;
