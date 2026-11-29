-- "Grab me": the owner asks the partner for a pickup when a duty/event ends.
-- Roster duties are imported as Busy and hidden from the Both view unless picked up or marked together.
alter table public.events
  add column if not exists pickup boolean not null default false,
  add column if not exists pickup_minutes int not null default 60 check (pickup_minutes in (30, 60)),
  add column if not exists pickup_reminded boolean not null default false;

create index if not exists events_pickup_due on public.events (ends_at) where pickup and not pickup_reminded;

update public.events set kind = 'busy' where source = 'roster';

-- Reset the pickup reminder when its timing changes.
create or replace function public.touch_event() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  if new.starts_at <> old.starts_at or new.remind_minutes is distinct from old.remind_minutes then
    new.reminded = false;
  end if;
  if new.ends_at <> old.ends_at or new.pickup_minutes <> old.pickup_minutes or (new.pickup and not old.pickup) then
    new.pickup_reminded = false;
  end if;
  return new;
end $$;
revoke execute on function public.touch_event() from public, anon, authenticated;

-- Skip updates that only flip reminder bookkeeping.
create or replace function public.events_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.source = 'roster' and tg_op = 'INSERT' then
    return new;
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'reminded' - 'pickup_reminded' - 'updated_at')
                        = (to_jsonb(old) - 'reminded' - 'pickup_reminded' - 'updated_at') then
    return new;
  end if;
  perform public.call_notify(jsonb_build_object('type', tg_op, 'record', to_jsonb(new), 'old_record', to_jsonb(old)));
  return new;
end $$;
revoke execute on function public.events_notify() from public, anon, authenticated;

-- Re-import: same as before, but duties are Busy and keep Grab me / Together choices
-- for the same duty code on the same Bangkok day.
create or replace function public.apply_roster(p_from timestamptz, p_to timestamptz, p_events jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  cid uuid;
  kept jsonb;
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

  select coalesce(jsonb_agg(jsonb_build_object(
           'code', duty_code, 'd', (starts_at at time zone 'Asia/Bangkok')::date,
           'pickup', pickup, 'm', pickup_minutes, 'r', pickup_reminded, 'together', together)), '[]'::jsonb)
    into kept
  from public.events
  where owner_id = uid and source = 'roster' and starts_at >= p_from and starts_at <= p_to and (pickup or together);

  delete from public.events
  where owner_id = uid and source = 'roster' and starts_at >= p_from and starts_at <= p_to;

  insert into public.events
    (couple_id, owner_id, title, kind, starts_at, ends_at, all_day, together, duty_type, duty_code, route, source,
     pickup, pickup_minutes, pickup_reminded)
  select cid, uid, left(e->>'title', 120), 'busy', (e->>'starts_at')::timestamptz, (e->>'ends_at')::timestamptz,
         coalesce((e->>'all_day')::boolean, false), coalesce(k.together, false),
         e->>'duty_type', left(e->>'duty_code', 120), left(e->>'route', 60), 'roster',
         coalesce(k.pickup, false), coalesce(k.m, 60), coalesce(k.r, false)
  from jsonb_array_elements(p_events) e
  left join jsonb_to_recordset(kept) k(code text, d date, pickup boolean, m int, r boolean, together boolean)
    on k.code = e->>'duty_code' and k.d = ((e->>'starts_at')::timestamptz at time zone 'Asia/Bangkok')::date;
  get diagnostics n = row_count;

  perform public.call_notify(jsonb_build_object(
    'type', 'ROSTER', 'owner_id', uid, 'couple_id', cid, 'count', n, 'from', p_from, 'to', p_to));
  return n;
end $$;
revoke execute on function public.apply_roster(timestamptz, timestamptz, jsonb) from public, anon;
grant execute on function public.apply_roster(timestamptz, timestamptz, jsonb) to authenticated;
