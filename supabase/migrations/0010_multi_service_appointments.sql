-- =====================================================================
-- 0010 — Several services in one booking request.
--
-- * appointments.service_items: every chosen service + price option of the
--   request, in the order chosen: [{"service_id", "price_id", "name"}, …].
--   "name" ("category — service · option") is built by the server from the
--   database, never taken from the visitor.
-- * appointments.service_name — the snapshot the admin lists show — now
--   names all of them, separated by "; ".
-- * submit_appointment gets an optional p_items: a jsonb array of
--   {"service_id", "price_id"}. Without it, it books p_service_id as before.
--   The same service + option is counted once; at most 20 per request.
-- Safe to re-run.
-- =====================================================================

alter table public.appointments add column if not exists service_items jsonb;
alter table public.appointments drop constraint if exists appointments_service_items_check;
alter table public.appointments add constraint appointments_service_items_check check (
  service_items is null
  or (jsonb_typeof(service_items) = 'array' and jsonb_array_length(service_items) between 1 and 20)
);

-- Snapshot of the requested services' names (survives later renames / deletions).
create or replace function public.appointment_service_snapshot()
returns trigger language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if new.service_items is not null and jsonb_array_length(new.service_items) > 0 then
    select string_agg(e.item->>'name', '; ' order by e.ord) into v
      from jsonb_array_elements(new.service_items) with ordinality as e(item, ord);
    if v is not null then new.service_name := v; end if;
  elsif new.service_id is not null then
    select coalesce(c.name || ' — ', '') || s.name into v
    from public.services s left join public.service_categories c on c.id = s.category_id
    where s.id = new.service_id;
    if v is not null then new.service_name := v; end if;
  end if;
  return new;
end $$;

drop function if exists public.submit_appointment(text, text, uuid, date, time, text);

create or replace function public.submit_appointment(
  p_customer_name  text,
  p_phone          text,
  p_service_id     uuid,
  p_preferred_date date,
  p_preferred_time time,
  p_message        text  default null,
  p_items          jsonb default null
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
  if exists (select 1 from public.appointments
             where preferred_date = p_preferred_date and preferred_time = p_preferred_time
               and status in ('confirmed', 'completed')) then
    raise exception 'ეს დრო უკვე დაკავებულია. გთხოვთ, აირჩიოთ სხვა დრო.' using errcode = 'P0001';
  end if;

  -- Basic abuse protection: max 3 open requests per phone per 24 h.
  select count(*) into v_recent from public.appointments
   where phone = v_phone and status = 'new' and created_at > now() - interval '24 hours';
  if v_recent >= 3 then
    raise exception 'ამ ნომრიდან უკვე გამოგზავნილია რამდენიმე მოთხოვნა. ჩვენ მალე დაგიკავშირდებით.' using errcode = 'P0001';
  end if;

  -- service_name is filled from service_items by the snapshot trigger.
  insert into public.appointments (customer_name, phone, service_id, service_items,
                                   preferred_date, preferred_time, message, status)
  values (v_name, v_phone, (v_items->0->>'service_id')::uuid, v_items,
          p_preferred_date, p_preferred_time, v_msg, 'new')
  returning id into v_id;

  return v_id;
end $$;

revoke all on function public.submit_appointment(text, text, uuid, date, time, text, jsonb) from public;
grant execute on function public.submit_appointment(text, text, uuid, date, time, text, jsonb) to anon, authenticated;

-- Let the Supabase API pick up the new function signature right away.
notify pgrst, 'reload schema';
