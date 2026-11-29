-- Manual duty icons: add 'office' (💻 Work) to the allowed duty types.
alter table public.events
  drop constraint if exists events_duty_type_check,
  add constraint events_duty_type_check
    check (duty_type in ('flight', 'standby', 'training', 'away', 'leave', 'rest', 'office'));
