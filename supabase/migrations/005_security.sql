-- Security advisor fixes. Postgres grants EXECUTE to PUBLIC on new functions,
-- so every SECURITY DEFINER function in public was callable through /rest/v1/rpc.

-- Trigger functions: never called directly.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.events_notify() from public, anon, authenticated;
revoke execute on function public.touch_event() from public, anon, authenticated;

-- RPCs used by the signed-in app only (my_couple_id is also used inside RLS policies).
revoke execute on function public.my_couple_id() from public, anon;
revoke execute on function public.create_couple() from public, anon;
revoke execute on function public.join_couple(text) from public, anon;
grant execute on function public.my_couple_id(), public.create_couple(), public.join_couple(text) to authenticated;

alter function public.touch_event() set search_path = '';

-- Explicit caller checks inside the SECURITY DEFINER RPCs.
create or replace function public.create_couple() returns public.couples
language plpgsql security definer set search_path = public as $$
declare c public.couples;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if (select couple_id from public.profiles where id = auth.uid()) is not null then
    raise exception 'You are already in a calendar';
  end if;
  insert into public.couples default values returning * into c;
  update public.profiles set couple_id = c.id where id = auth.uid();
  return c;
end $$;

create or replace function public.join_couple(code text) returns public.couples
language plpgsql security definer set search_path = public as $$
declare c public.couples; n int;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into c from public.couples where invite_code = upper(trim(code));
  if c.id is null then raise exception 'Invite code not found'; end if;
  select count(*) into n from public.profiles where couple_id = c.id and id <> auth.uid();
  if n >= 2 then raise exception 'This calendar already has two people'; end if;
  update public.profiles set couple_id = c.id where id = auth.uid();
  return c;
end $$;
