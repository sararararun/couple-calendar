-- Quick-add presets: one-tap templates for routine events, stored per person.
-- Item shape: {"id","title","duty_type","kind","start","end"} with start/end as "HH:MM" local time.
alter table public.profiles
  add column if not exists presets jsonb not null default '[]'::jsonb;
alter table public.profiles
  drop constraint if exists profiles_presets_check,
  add constraint profiles_presets_check check (jsonb_typeof(presets) = 'array' and jsonb_array_length(presets) <= 12);
