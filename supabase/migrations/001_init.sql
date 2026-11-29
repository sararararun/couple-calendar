-- Couple Calendar schema
create extension if not exists pgcrypto;

create table public.couples (
  id uuid primary key default gen_random_uuid(),
  invite_code text unique not null default upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 6)),
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Me',
  color text not null default '#e8577e',
  couple_id uuid references public.couples(id) on delete set null,
  created_at timestamptz not null default now()
);

create type public.event_kind as enum ('busy', 'activity', 'appointment');

create table public.events (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  kind public.event_kind not null default 'appointment',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  together boolean not null default false,
  location text,
  notes text,
  remind_minutes int,
  reminded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at >= starts_at)
);
create index events_couple_time on public.events (couple_id, starts_at);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text unique not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- Helper: current user's couple
create or replace function public.my_couple_id() returns uuid
language sql stable security definer set search_path = public as $$
  select couple_id from public.profiles where id = auth.uid()
$$;

-- Auto-create profile on signup
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(split_part(new.email, '@', 1), 'Me'));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Create a couple and join it
create or replace function public.create_couple() returns public.couples
language plpgsql security definer set search_path = public as $$
declare c public.couples;
begin
  insert into public.couples default values returning * into c;
  update public.profiles set couple_id = c.id where id = auth.uid();
  return c;
end $$;

-- Join partner's couple by invite code (max 2 people)
create or replace function public.join_couple(code text) returns public.couples
language plpgsql security definer set search_path = public as $$
declare c public.couples; n int;
begin
  select * into c from public.couples where invite_code = upper(trim(code));
  if c.id is null then raise exception 'Invite code not found'; end if;
  select count(*) into n from public.profiles where couple_id = c.id and id <> auth.uid();
  if n >= 2 then raise exception 'This calendar already has two people'; end if;
  update public.profiles set couple_id = c.id where id = auth.uid();
  return c;
end $$;

-- Row level security
alter table public.couples enable row level security;
alter table public.profiles enable row level security;
alter table public.events enable row level security;
alter table public.push_subscriptions enable row level security;

create policy "see own couple" on public.couples for select using (id = public.my_couple_id());

create policy "see self and partner" on public.profiles for select
  using (id = auth.uid() or couple_id = public.my_couple_id());
create policy "update self" on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

create policy "couple reads events" on public.events for select using (couple_id = public.my_couple_id());
create policy "couple adds events" on public.events for insert
  with check (couple_id = public.my_couple_id() and owner_id = auth.uid());
create policy "couple edits events" on public.events for update
  using (couple_id = public.my_couple_id()) with check (couple_id = public.my_couple_id());
create policy "couple deletes events" on public.events for delete using (couple_id = public.my_couple_id());

create policy "own push subs" on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Keep updated_at fresh, reset reminder when time changes
create or replace function public.touch_event() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  if new.starts_at <> old.starts_at or new.remind_minutes is distinct from old.remind_minutes then
    new.reminded = false;
  end if;
  return new;
end $$;
create trigger events_touch before update on public.events
  for each row execute function public.touch_event();

-- Live updates
alter publication supabase_realtime add table public.events;
alter publication supabase_realtime add table public.profiles;
