-- =====================================================================
-- სილამაზის ცენტრი T&L — database schema
-- Tables, constraints, Row Level Security, storage, public RPCs.
-- Run in Supabase → SQL Editor (or `supabase db push`).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 1. admins — which auth users may manage the site.
--    No INSERT/UPDATE/DELETE policies: rows can only be added from the
--    SQL editor / service role. There is no public registration.
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  full_name   text,
  created_at  timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.admins a where a.id = auth.uid());
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. service_categories
-- ---------------------------------------------------------------------
create table if not exists public.service_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{1,60}$'),
  description text check (description is null or char_length(description) <= 500),
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 3. services
-- ---------------------------------------------------------------------
create table if not exists public.services (
  id               uuid primary key default gen_random_uuid(),
  category_id      uuid references public.service_categories (id) on delete set null,
  name             text not null check (char_length(btrim(name)) between 1 and 120),
  description      text check (description is null or char_length(description) <= 1500),
  duration_minutes integer check (duration_minutes is null or duration_minutes between 5 and 600),
  image_url        text check (image_url is null or char_length(image_url) <= 1000),
  image_path       text,
  is_active        boolean not null default true,
  is_featured      boolean not null default false,
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists services_category_idx on public.services (category_id, sort_order);

-- ---------------------------------------------------------------------
-- 4. pricing — one or more prices per service (e.g. short / long hair).
-- ---------------------------------------------------------------------
create table if not exists public.pricing (
  id               uuid primary key default gen_random_uuid(),
  service_id       uuid not null references public.services (id) on delete cascade,
  label            text check (label is null or char_length(label) <= 80),
  price            numeric(10,2) not null check (price >= 0 and price <= 100000),
  promo_price      numeric(10,2) check (promo_price is null or promo_price >= 0),
  discount_enabled boolean not null default false,
  currency         text not null default 'GEL' check (currency in ('GEL')),
  is_public        boolean not null default true,
  is_demo          boolean not null default false,   -- unverified demo price
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint pricing_promo_lower check (promo_price is null or promo_price < price),
  constraint pricing_discount_needs_promo check (not discount_enabled or promo_price is not null)
);
create index if not exists pricing_service_idx on public.pricing (service_id, sort_order);

-- ---------------------------------------------------------------------
-- 5. gallery
-- ---------------------------------------------------------------------
create table if not exists public.gallery (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid references public.service_categories (id) on delete set null,
  title        text check (title is null or char_length(title) <= 120),
  description  text check (description is null or char_length(description) <= 500),
  image_url    text not null check (char_length(image_url) between 1 and 1000),
  storage_path text,
  is_featured  boolean not null default false,
  is_visible   boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists gallery_order_idx on public.gallery (sort_order);

-- ---------------------------------------------------------------------
-- 6. appointments — REQUESTS. Not a booking until an admin confirms.
-- ---------------------------------------------------------------------
create table if not exists public.appointments (
  id             uuid primary key default gen_random_uuid(),
  customer_name  text not null check (char_length(btrim(customer_name)) between 2 and 100),
  phone          text not null check (phone ~ '^[0-9+() -]{6,25}$'),
  service_id     uuid references public.services (id) on delete set null,
  service_name   text,                         -- snapshot, survives service deletion
  preferred_date date not null,
  preferred_time time not null,
  message        text check (message is null or char_length(message) <= 1000),
  status         text not null default 'new'
                 check (status in ('new', 'confirmed', 'rejected', 'completed')),
  admin_note     text check (admin_note is null or char_length(admin_note) <= 1000),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists appointments_date_idx   on public.appointments (preferred_date, preferred_time);
create index if not exists appointments_status_idx on public.appointments (status);

-- Double-booking guard: only ONE confirmed (or completed) appointment per slot.
create unique index if not exists appointments_one_confirmed_per_slot
  on public.appointments (preferred_date, preferred_time)
  where status in ('confirmed', 'completed');

-- ---------------------------------------------------------------------
-- 7. contact_messages
-- ---------------------------------------------------------------------
create table if not exists public.contact_messages (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 2 and 100),
  phone      text check (phone is null or phone ~ '^[0-9+() -]{6,25}$'),
  email      text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  subject    text check (subject is null or char_length(subject) <= 150),
  message    text not null check (char_length(btrim(message)) between 2 and 3000),
  is_read    boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists contact_messages_created_idx on public.contact_messages (created_at desc);

-- ---------------------------------------------------------------------
-- 8. website_settings — single row (id = 1)
-- ---------------------------------------------------------------------
create table if not exists public.website_settings (
  id                    integer primary key default 1 check (id = 1),
  business_name         text not null default 'სილამაზის ცენტრი T&L',
  founded_year          integer not null default 2002 check (founded_year between 1900 and 2100),
  hero_title            text not null default '',
  hero_subtitle         text not null default '',
  hero_image_url        text,
  hero_image_path       text,
  about_title           text not null default '',
  about_text            text not null default '',
  about_image_url       text,
  about_image_path      text,
  phone                 text,
  email                 text,
  address               text,
  opening_hours         text,
  contact_note          text,
  facebook_url          text check (facebook_url is null or facebook_url ~* '^https?://'),
  instagram_url         text check (instagram_url is null or instagram_url ~* '^https?://'),
  map_query             text,
  booking_start         time not null default '10:00',
  booking_end           time not null default '20:00',
  booking_interval_min  integer not null default 30 check (booking_interval_min between 10 and 240),
  booking_max_days      integer not null default 90 check (booking_max_days between 1 and 365),
  closed_weekdays       integer[] not null default '{}',   -- ISO: 1=Mon … 7=Sun
  show_demo_notice      boolean not null default true,
  demo_notice_text      text,
  updated_at            timestamptz not null default now(),
  constraint booking_window check (booking_start < booking_end)
);

-- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array['service_categories','services','pricing','gallery','appointments','website_settings']
  loop
    execute format('drop trigger if exists trg_%1$s_updated on public.%1$s', t);
    execute format('create trigger trg_%1$s_updated before update on public.%1$s
                    for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- =====================================================================
-- ROW LEVEL SECURITY
-- Public (anon): read active/visible content only. Never writes directly.
-- Admins: full access. Public submissions go through validated RPCs.
-- =====================================================================
alter table public.admins             enable row level security;
alter table public.service_categories enable row level security;
alter table public.services           enable row level security;
alter table public.pricing            enable row level security;
alter table public.gallery            enable row level security;
alter table public.appointments       enable row level security;
alter table public.contact_messages   enable row level security;
alter table public.website_settings   enable row level security;

-- admins: a signed-in user may read only their own admin row.
drop policy if exists admins_self_read on public.admins;
create policy admins_self_read on public.admins
  for select to authenticated using (id = auth.uid());

-- service_categories
drop policy if exists categories_public_read on public.service_categories;
create policy categories_public_read on public.service_categories
  for select to anon, authenticated using (is_active or public.is_admin());
drop policy if exists categories_admin_write on public.service_categories;
create policy categories_admin_write on public.service_categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- services
drop policy if exists services_public_read on public.services;
create policy services_public_read on public.services
  for select to anon, authenticated using (is_active or public.is_admin());
drop policy if exists services_admin_write on public.services;
create policy services_admin_write on public.services
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- pricing: public sees public prices of active services only.
drop policy if exists pricing_public_read on public.pricing;
create policy pricing_public_read on public.pricing
  for select to anon, authenticated using (
    public.is_admin()
    or (is_public and exists (select 1 from public.services s where s.id = service_id and s.is_active))
  );
drop policy if exists pricing_admin_write on public.pricing;
create policy pricing_admin_write on public.pricing
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- gallery
drop policy if exists gallery_public_read on public.gallery;
create policy gallery_public_read on public.gallery
  for select to anon, authenticated using (is_visible or public.is_admin());
drop policy if exists gallery_admin_write on public.gallery;
create policy gallery_admin_write on public.gallery
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- website_settings
drop policy if exists settings_public_read on public.website_settings;
create policy settings_public_read on public.website_settings
  for select to anon, authenticated using (true);
drop policy if exists settings_admin_write on public.website_settings;
create policy settings_admin_write on public.website_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- appointments & messages: admin only (public inserts via RPC below).
drop policy if exists appointments_admin_all on public.appointments;
create policy appointments_admin_all on public.appointments
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists messages_admin_all on public.contact_messages;
create policy messages_admin_all on public.contact_messages
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Table privileges (RLS still applies on top).
grant select on public.service_categories, public.services, public.pricing,
               public.gallery, public.website_settings to anon, authenticated;
grant select on public.admins to authenticated;
grant insert, update, delete on public.service_categories, public.services, public.pricing,
               public.gallery, public.website_settings, public.appointments,
               public.contact_messages to authenticated;
grant select on public.appointments, public.contact_messages to authenticated;

-- =====================================================================
-- PUBLIC RPCs — server-side validation for customer submissions
-- =====================================================================

-- Taken slots for a given day (no personal data is returned).
create or replace function public.get_booked_slots(p_date date)
returns table (slot time)
language sql stable security definer
set search_path = public
as $$
  select a.preferred_time
  from public.appointments a
  where a.preferred_date = p_date
    and a.status in ('confirmed', 'completed');
$$;

create or replace function public.submit_appointment(
  p_customer_name  text,
  p_phone          text,
  p_service_id     uuid,
  p_preferred_date date,
  p_preferred_time time,
  p_message        text default null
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
  v_service_name text;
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

  select name into v_service_name from public.services where id = p_service_id and is_active;
  if v_service_name is null then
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

  insert into public.appointments (customer_name, phone, service_id, service_name,
                                   preferred_date, preferred_time, message, status)
  values (v_name, v_phone, p_service_id, v_service_name,
          p_preferred_date, p_preferred_time, v_msg, 'new')
  returning id into v_id;

  return v_id;
end $$;

create or replace function public.submit_contact_message(
  p_name    text,
  p_phone   text,
  p_email   text,
  p_subject text,
  p_message text
)
returns uuid
language plpgsql volatile security definer
set search_path = public
as $$
declare
  v_name  text := btrim(coalesce(p_name, ''));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_subj  text := nullif(btrim(coalesce(p_subject, '')), '');
  v_msg   text := btrim(coalesce(p_message, ''));
  v_id    uuid;
  v_recent integer;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception 'გთხოვთ, მიუთითოთ სახელი (2–100 სიმბოლო).' using errcode = 'P0001';
  end if;
  if v_phone is null and v_email is null then
    raise exception 'მიუთითეთ ტელეფონი ან ელ. ფოსტა, რომ დაგიკავშირდეთ.' using errcode = 'P0001';
  end if;
  if v_phone is not null and v_phone !~ '^[0-9+() -]{6,25}$' then
    raise exception 'ტელეფონის ნომერი არასწორია.' using errcode = 'P0001';
  end if;
  if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'ელ. ფოსტის მისამართი არასწორია.' using errcode = 'P0001';
  end if;
  if v_subj is not null and char_length(v_subj) > 150 then
    raise exception 'თემა ძალიან გრძელია.' using errcode = 'P0001';
  end if;
  if char_length(v_msg) < 2 or char_length(v_msg) > 3000 then
    raise exception 'შეტყობინება უნდა იყოს 2–3000 სიმბოლო.' using errcode = 'P0001';
  end if;

  select count(*) into v_recent from public.contact_messages
   where created_at > now() - interval '1 hour'
     and ((v_phone is not null and phone = v_phone) or (v_email is not null and email = v_email));
  if v_recent >= 3 then
    raise exception 'თქვენი შეტყობინებები უკვე მივიღეთ. გთხოვთ, ცოტა ხანში სცადოთ.' using errcode = 'P0001';
  end if;

  insert into public.contact_messages (name, phone, email, subject, message)
  values (v_name, v_phone, v_email, v_subj, v_msg)
  returning id into v_id;
  return v_id;
end $$;

revoke all on function public.get_booked_slots(date) from public;
revoke all on function public.submit_appointment(text, text, uuid, date, time, text) from public;
revoke all on function public.submit_contact_message(text, text, text, text, text) from public;
grant execute on function public.get_booked_slots(date) to anon, authenticated;
grant execute on function public.submit_appointment(text, text, uuid, date, time, text) to anon, authenticated;
grant execute on function public.submit_contact_message(text, text, text, text, text) to anon, authenticated;

-- Admin helper: persist a new order for services / gallery / categories / pricing.
create or replace function public.reorder_items(p_table text, p_ids uuid[])
returns void
language plpgsql volatile security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'წვდომა აკრძალულია.' using errcode = '42501';
  end if;
  if p_table not in ('services', 'gallery', 'service_categories', 'pricing') then
    raise exception 'invalid table' using errcode = '22023';
  end if;
  execute format(
    'update public.%I t set sort_order = o.ord
       from unnest($1) with ordinality as o(id, ord)
      where t.id = o.id', p_table)
  using p_ids;
end $$;
revoke all on function public.reorder_items(text, uuid[]) from public;
grant execute on function public.reorder_items(text, uuid[]) to authenticated;

-- =====================================================================
-- STORAGE — public "media" bucket, admin-only writes.
-- Server-side limits: 5 MB, images only.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists media_public_read on storage.objects;
create policy media_public_read on storage.objects
  for select to anon, authenticated using (bucket_id = 'media');
drop policy if exists media_admin_insert on storage.objects;
create policy media_admin_insert on storage.objects
  for insert to authenticated with check (bucket_id = 'media' and public.is_admin());
drop policy if exists media_admin_update on storage.objects;
create policy media_admin_update on storage.objects
  for update to authenticated using (bucket_id = 'media' and public.is_admin())
  with check (bucket_id = 'media' and public.is_admin());
drop policy if exists media_admin_delete on storage.objects;
create policy media_admin_delete on storage.objects
  for delete to authenticated using (bucket_id = 'media' and public.is_admin());

-- =====================================================================
-- REALTIME — public site refreshes when admins change content.
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['services','pricing','gallery','website_settings','service_categories']
  loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
exception when undefined_object then
  raise notice 'supabase_realtime publication not found — skipping realtime setup';
end $$;
