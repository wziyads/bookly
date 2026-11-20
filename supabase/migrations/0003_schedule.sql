create table shifts (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff(id) on delete cascade,
  schedule schedule_kind not null default 'regular',
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  check (start_time <> end_time)
);
create index shifts_staff_idx on shifts (staff_id, schedule, weekday);

create table shift_overrides (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff(id) on delete cascade,
  day date not null,
  start_time time not null,
  end_time time not null,
  check (start_time <> end_time)
);
create index shift_overrides_idx on shift_overrides (staff_id, day);

create table time_off (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  staff_id uuid references staff(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null default '',
  check (ends_at > starts_at)
);
create index time_off_idx on time_off (business_id, starts_at);

create function _staff_shifts(p_staff_id uuid, p_day date)
returns table (shift_start timestamptz, shift_end timestamptz)
language sql stable set search_path = public as $$
  with src as (
    select o.start_time, o.end_time from shift_overrides o
     where o.staff_id = p_staff_id and o.day = p_day
    union all
    select s.start_time, s.end_time from shifts s
     where s.staff_id = p_staff_id
       and not exists (select 1 from shift_overrides o where o.staff_id = p_staff_id and o.day = p_day)
       and s.weekday = extract(dow from p_day)::int
       and s.schedule = case
         when exists (select 1 from calendar_periods c
                       where c.kind = 'ramadan' and p_day between c.starts_on and c.ends_on)
          and exists (select 1 from shifts r where r.staff_id = p_staff_id and r.schedule = 'ramadan')
         then 'ramadan'::schedule_kind else 'regular'::schedule_kind end
  )
  select ((p_day + start_time) at time zone 'Asia/Riyadh') as shift_start,
         ((p_day + case when end_time < start_time then 1 else 0 end + end_time) at time zone 'Asia/Riyadh') as shift_end
    from src order by 1;
$$;
