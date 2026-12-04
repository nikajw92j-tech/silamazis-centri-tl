-- =====================================================================
-- 0011 — Booking requests per branch (on top of 0010's multi-service requests).
--
-- * appointments.branch_id / branch_name (snapshot, survives branch deletion)
-- * The double-booking guard is per branch: 12:00 confirmed in one branch no
--   longer blocks 12:00 in the other. Requests without a branch (older ones)
--   keep blocking the slot everywhere, as before.
-- * get_booked_slots / submit_appointment take an optional p_branch_id, so a
--   site version that does not send one keeps working.
-- Requires 0010. Safe to re-run, also after 0001 / 0010 (it removes their
-- older function signatures).
-- =====================================================================

alter table public.appointments
  add column if not exists branch_id uuid references public.branches (id) on delete set null;
alter table public.appointments
  add column if not exists branch_name text;
alter table public.appointments drop constraint if exists appointments_branch_name_len;
alter table public.appointments add constraint appointments_branch_name_len
  check (branch_name is null or char_length(branch_name) <= 120);
create index if not exists appointments_branch_idx on public.appointments (branch_id, preferred_date);

-- Same index name as before, so the admin's "already booked" message still matches.
drop index if exists public.appointments_one_confirmed_per_slot;
create unique index appointments_one_confirmed_per_slot
  on public.appointments (coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), preferred_date, preferred_time)
  where status in ('confirmed', 'completed');

-- ---------------------------------------------------------------------
-- Booked slots for a day (no personal data). With a branch: that branch's
-- confirmed slots plus any confirmed request that has no branch.
-- ---------------------------------------------------------------------
drop function if exists public.get_booked_slots(date);
drop function if exists public.get_booked_slots(date, uuid);
create function public.get_booked_slots(p_date date, p_branch_id uuid default null)
returns table (slot time)
language sql stable security definer
set search_path = public
as $$
  select distinct a.preferred_time
  from public.appointments a
  where a.preferred_date = p_date
    and a.status in ('confirmed', 'completed')
    and (p_branch_id is null or a.branch_id is null or a.branch_id = p_branch_id);
$$;
revoke all on function public.get_booked_slots(date, uuid) from public;
grant execute on function public.get_booked_slots(date, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- submit_appointment — 0010's validation and service items, plus the branch.
-- ---------------------------------------------------------------------
drop function if exists public.submit_appointment(text, text, uuid, date, time, text);
drop function if exists public.submit_appointment(text, text, uuid, date, time, text, jsonb);
drop function if exists public.submit_appointment(text, text, uuid, date, time, text, jsonb, uuid);
create function public.submit_appointment(
  p_customer_name  text,
  p_phone          text,
  p_service_id     uuid,
  p_preferred_date date,
  p_preferred_time time,
  p_message        text  default null,
  p_items          jsonb default null,
  p_branch_id      uuid  default null
)
returns uuid
language plpgsql volatile security definer
set search_path = public
as $$
declare
  s        public.website_settings%rowtype;
  v_today  date := (now() at time zone 'Asia/Tbilisi')::date;
  v_now    time := (now() at time zone 'Asia/Tbilisi')::time;
  v_name   text := btrim(coalesce(p_customer_name, ''));
  v_phone  text := btrim(coalesce(p_phone, ''));
  v_msg    text := nullif(btrim(coalesce(p_message, '')), '');
  v_req    jsonb := p_items;
  v_items  jsonb;
  v_bad    integer;
  v_branch_name text;
  v_id     uuid;
  v_recent integer;
begin
  select * into s from public.website_settings where id = 1;

  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception 'გთხოვთ, მიუთითოთ სახელი (2–100 სიმბოლო).' using errcode = 'P0001';
  end if;
  if v_phone !~ '^[0-9+() -]{6,25}$' or char_length(regexp_replace(v_phone, '\D', '', 'g')) < 6 then
    raise exception 'ტელეფონის ნომერი არასწორია.' using errcode = 'P0001';
  end if;
  if v_msg is not null and char_length(v_msg) > 1000 then
    raise exception 'შეტყობინება ძალიან გრძელია (მაქს. 1000 სიმბოლო).' using errcode = 'P0001';
  end if;

  -- The chosen services: p_items, or just p_service_id (one service, as before).
  if v_req is not null and jsonb_typeof(v_req) = 'string' then
    v_req := (v_req #>> '{}')::jsonb;
  end if;
  if v_req is null or jsonb_typeof(v_req) <> 'array' or jsonb_array_length(v_req) = 0 then
    v_req := jsonb_build_array(jsonb_build_object('service_id', p_service_id));
  end if;
  if jsonb_array_length(v_req) > 20 then
    raise exception 'ერთ მოთხოვნაში შესაძლებელია მაქსიმუმ 20 მომსახურება.' using errcode = 'P0001';
  end if;

  with req as (
    select r.ord,
           nullif(r.item->>'service_id', '')::uuid as service_id,
           nullif(r.item->>'price_id', '')::uuid   as price_id
      from jsonb_array_elements(v_req) with ordinality as r(item, ord)
  ), uniq as (            -- the same service + option only once
    select distinct on (service_id, price_id) * from req order by service_id, price_id, ord
  ), res as (
    select u.ord, u.price_id as wanted, sv.id as sid, p.id as pid,
           coalesce(c.name || ' — ', '') || sv.name
             || case when p.label is not null then ' · ' || p.label
                     when p.id is not null and (select count(*) from public.pricing x
                                                 where x.service_id = sv.id and x.is_public) > 1 then ' · ძირითადი'
                     else '' end as label
      from uniq u
      left join public.services sv on sv.id = u.service_id and sv.is_active
      left join public.service_categories c on c.id = sv.category_id
      left join public.pricing p on p.id = u.price_id and p.service_id = sv.id and p.is_public
  )
  select count(*) filter (where sid is null or (wanted is not null and pid is null)),
         jsonb_agg(jsonb_build_object('service_id', sid, 'price_id', pid, 'name', label) order by ord)
    into v_bad, v_items
    from res;
  if v_bad > 0 or v_items is null then
    raise exception 'არჩეული მომსახურება ხელმისაწვდომი არ არის.' using errcode = 'P0001';
  end if;

  if p_branch_id is not null then
    select name into v_branch_name from public.branches where id = p_branch_id and is_active;
    if v_branch_name is null then
      raise exception 'არჩეული ფილიალი ხელმისაწვდომი არ არის.' using errcode = 'P0001';
    end if;
  end if;

  if p_preferred_date is null or p_preferred_date < v_today then
    raise exception 'გთხოვთ, აირჩიოთ მომავალი თარიღი.' using errcode = 'P0001';
  end if;
  if p_preferred_date > v_today + coalesce(s.booking_max_days, 90) then
    raise exception 'ამ თარიღზე ჯავშნის მოთხოვნა ჯერ არ მიიღება.' using errcode = 'P0001';
  end if;
  if extract(isodow from p_preferred_date)::int = any (coalesce(s.closed_weekdays, '{}')) then
    raise exception 'ამ დღეს ცენტრი დახურულია.' using errcode = 'P0001';
  end if;
  if p_preferred_time is null
     or p_preferred_time < coalesce(s.booking_start, '10:00')
     or p_preferred_time >= coalesce(s.booking_end, '20:00') then
    raise exception 'არჩეული დრო სამუშაო საათებს გარეთაა.' using errcode = 'P0001';
  end if;
  if p_preferred_date = v_today and p_preferred_time <= v_now then
    raise exception 'არჩეული დრო უკვე გავიდა.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.appointments a
             where a.preferred_date = p_preferred_date and a.preferred_time = p_preferred_time
               and a.status in ('confirmed', 'completed')
               and (p_branch_id is null or a.branch_id is null or a.branch_id = p_branch_id)) then
    raise exception 'ეს დრო უკვე დაკავებულია. გთხოვთ, აირჩიოთ სხვა დრო.' using errcode = 'P0001';
  end if;

  -- Basic abuse protection: max 3 open requests per phone per 24 h.
  select count(*) into v_recent from public.appointments
   where phone = v_phone and status = 'new' and created_at > now() - interval '24 hours';
  if v_recent >= 3 then
    raise exception 'ამ ნომრიდან უკვე გამოგზავნილია რამდენიმე მოთხოვნა. ჩვენ მალე დაგიკავშირდებით.' using errcode = 'P0001';
  end if;

  -- service_name is filled from service_items by the snapshot trigger.
  insert into public.appointments (customer_name, phone, service_id, service_items, branch_id, branch_name,
                                   preferred_date, preferred_time, message, status)
  values (v_name, v_phone, (v_items->0->>'service_id')::uuid, v_items, p_branch_id, v_branch_name,
          p_preferred_date, p_preferred_time, v_msg, 'new')
  returning id into v_id;

  return v_id;
end $$;

revoke all on function public.submit_appointment(text, text, uuid, date, time, text, jsonb, uuid) from public;
grant execute on function public.submit_appointment(text, text, uuid, date, time, text, jsonb, uuid) to anon, authenticated;

-- Keep branch_name filled when an admin assigns / changes the branch.
create or replace function public.appointment_branch_snapshot()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Without a branch the existing snapshot is kept (it records where the request was for).
  if new.branch_id is not null and (tg_op = 'INSERT' or new.branch_id is distinct from old.branch_id) then
    select name into new.branch_name from public.branches where id = new.branch_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_appointments_branch_snapshot on public.appointments;
create trigger trg_appointments_branch_snapshot before insert or update of branch_id on public.appointments
  for each row execute function public.appointment_branch_snapshot();

-- Let the Supabase API pick up the new function signatures right away.
notify pgrst, 'reload schema';
