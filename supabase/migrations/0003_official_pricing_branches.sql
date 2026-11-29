-- =====================================================================
-- 0003 — Official services & prices, price types, branches.
--
-- * pricing.price_type: 'fixed' (25 ₾) | 'range' (30–35 ₾) | 'from' (70 ₾-დან)
--   pricing.price      = the price (fixed) / lower bound (range, from)
--   pricing.price_max  = upper bound, only for 'range'
-- * pricing.needs_review / review_note: values kept exactly as supplied by the
--   business but flagged for an administrator to double-check.
-- * public.branches: the two locations with their phone numbers.
-- * Replaces the demo services/prices from 0002 with the official price list
--   (runs ONCE, tracked in public.app_migrations — re-running this file is safe
--   and never overwrites later edits made in the admin panel).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Migration bookkeeping (not exposed through the API).
-- ---------------------------------------------------------------------
create table if not exists public.app_migrations (
  id         text primary key,
  applied_at timestamptz not null default now()
);
alter table public.app_migrations enable row level security;
revoke all on public.app_migrations from anon, authenticated;

-- ---------------------------------------------------------------------
-- pricing — price types
-- ---------------------------------------------------------------------
alter table public.pricing add column if not exists price_type   text not null default 'fixed';
alter table public.pricing add column if not exists price_max    numeric(10,2);
alter table public.pricing add column if not exists needs_review boolean not null default false;
alter table public.pricing add column if not exists review_note  text;

alter table public.pricing drop constraint if exists pricing_price_type_valid;
alter table public.pricing add constraint pricing_price_type_valid
  check (price_type in ('fixed', 'range', 'from'));

alter table public.pricing drop constraint if exists pricing_range_max;
alter table public.pricing add constraint pricing_range_max check (
  (price_type = 'range' and price_max is not null and price_max > price and price_max <= 100000)
  or (price_type <> 'range' and price_max is null)
);

-- A promo price only makes sense for a single fixed price.
alter table public.pricing drop constraint if exists pricing_promo_fixed_only;
alter table public.pricing add constraint pricing_promo_fixed_only
  check (promo_price is null or price_type = 'fixed');

alter table public.pricing drop constraint if exists pricing_review_note_len;
alter table public.pricing add constraint pricing_review_note_len
  check (review_note is null or char_length(review_note) <= 500);

-- ---------------------------------------------------------------------
-- branches
-- ---------------------------------------------------------------------
create table if not exists public.branches (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  address       text check (address is null or char_length(address) <= 300),
  phones        text[] not null default '{}'
                check (cardinality(phones) <= 10 and array_to_string(phones, '') !~ '[^0-9+() -]'),
  map_url       text check (map_url is null or (char_length(map_url) <= 1000 and map_url ~* '^https://')),
  map_embed_url text check (map_embed_url is null or (char_length(map_embed_url) <= 2000
                            and map_embed_url ~* '^https://(www\.)?google\.[a-z.]+/maps/embed')),
  is_active     boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

drop trigger if exists trg_branches_updated on public.branches;
create trigger trg_branches_updated before update on public.branches
  for each row execute function public.set_updated_at();

alter table public.branches enable row level security;
drop policy if exists branches_public_read on public.branches;
create policy branches_public_read on public.branches
  for select to anon, authenticated using (is_active or public.is_admin());
drop policy if exists branches_admin_write on public.branches;
create policy branches_admin_write on public.branches
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.branches to anon, authenticated;
grant insert, update, delete on public.branches to authenticated;

-- Allow the admin reorder helper to sort branches too.
create or replace function public.reorder_items(p_table text, p_ids uuid[])
returns void
language plpgsql volatile security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'წვდომა აკრძალულია.' using errcode = '42501';
  end if;
  if p_table not in ('services', 'gallery', 'service_categories', 'pricing', 'branches') then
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

-- Several categories now share service names (e.g. "სახე" in wax and laser
-- epilation), so the appointment snapshot also records the category.
create or replace function public.appointment_service_snapshot()
returns trigger language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if new.service_id is not null then
    select coalesce(c.name || ' — ', '') || s.name into v
    from public.services s left join public.service_categories c on c.id = s.category_id
    where s.id = new.service_id;
    if v is not null then new.service_name := v; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_appointments_service_snapshot on public.appointments;
create trigger trg_appointments_service_snapshot before insert on public.appointments
  for each row execute function public.appointment_service_snapshot();

-- Realtime for branches.
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'branches') then
    alter publication supabase_realtime add table public.branches;
  end if;
exception when undefined_object then
  raise notice 'supabase_realtime publication not found — skipping realtime setup';
end $$;

-- =====================================================================
-- Official content — applied exactly once.
-- =====================================================================
do $$
declare
  v_applied text;
begin
  insert into public.app_migrations (id) values ('0003_official_pricing')
  on conflict (id) do nothing
  returning id into v_applied;
  if v_applied is null then
    return; -- already applied; keep whatever the administrators changed since
  end if;

  -- 1. Remove ALL demo services (their prices cascade). Existing appointment
  --    requests keep their service-name snapshot.
  delete from public.services;

  -- 2. The 8 official categories (existing slugs are reused so gallery photos
  --    keep their category).
  insert into public.service_categories (name, slug, description, sort_order, is_active) values
    ('თმის მომსახურება',               'hair',             null, 1, true),
    ('ფრჩხილის მომსახურება',           'nails',            null, 2, true),
    ('კოსმეტოლოგიური მომსახურება',     'aesthetics',       null, 3, true),
    ('ბიო ეპილაცია (ცვილი)',           'bio-epilation',    null, 4, true),
    ('ლაზერული ეპილაცია',              'laser-epilation',  null, 5, true),
    ('პერმანენტული მაკიაჟი',           'permanent-makeup', null, 6, true),
    ('ვიზაჟი',                         'makeup',           null, 7, true),
    ('წამწამების დაგრძელება',          'lashes',           null, 8, true)
  on conflict (slug) do update
    set name = excluded.name, description = excluded.description,
        sort_order = excluded.sort_order, is_active = true;

  -- 3. Services + prices.
  with src(slug, ord, name, ptype, pmin, pmax, featured, image, note) as (values
    -- თმის მომსახურება
    ('hair', 1,  'მამაკაცის თმის შეჭრა',                 'fixed', 15, null, false, null, null),
    ('hair', 2,  'წვერი',                                 'fixed', 10, null, false, null, null),
    ('hair', 3,  'მამაკაცის თმის გადაპარსვა',            'fixed', 15, null, false, null, null),
    ('hair', 4,  'მამაკაცის გრძელი თმის შეჭრა',          'fixed', 20, null, false, null, null),
    ('hair', 5,  'ქალის თმის შეჭრა',                      'fixed', 25, null, true,  '/images/hair-long-layers.jpg', null),
    ('hair', 6,  'წინამოს (ჩოლკის) შეჭრა',               'fixed', 10, null, false, null, null),
    ('hair', 7,  'ქალის თმის დავარცხნა / გასწორება',     'fixed', 25, null, false, null, null),
    ('hair', 8,  'ქალის თმის ფენით დახვევა',             'range', 30, 35,   false, null, null),
    ('hair', 9,  'ქალის თმის აპარატით დახვევა',          'range', 40, 50,   false, null, null),
    ('hair', 10, 'სადღესასწაულო ვარცხნილობა',            'from',  70, null, true,  '/images/hero-updo.jpg', null),
    ('hair', 11, 'ბავშვის ვარცხნილობა',                   'range', 40, 50,   false, null, null),
    ('hair', 12, 'ქალის თმის ძირების შეღებვა',           'fixed', 60, null, false, null, null),
    ('hair', 13, 'ქალის თმის შეღებვა',                    'range', 80, 120,  false, null, null),
    ('hair', 14, 'ქალის თმის მელირება',                   'range', 200, 250, false, null, null),
    ('hair', 15, 'ქალის თმის კერატინით გასწორება',       'range', 250, 300, false, null, null),
    ('hair', 16, 'ქალის თმის ბოტოქსი',                    'range', 180, 200, false, null, null),
    ('hair', 17, 'ქალის თმის ნანოპლასტიკა',               'range', 250, 300, false, null, null),
    ('hair', 18, 'თმის დაბანა',                           'fixed', 5,  null, false, null, null),
    -- ფრჩხილის მომსახურება
    ('nails', 1,  'კლასიკური მანიკური',                   'fixed', 20, null, false, null, null),
    ('nails', 2,  'მანიკური გელ-ლაქით',                   'fixed', 30, null, true,  '/images/nails-french.jpg', null),
    ('nails', 3,  'მანიკური გელით გამაგრება',             'fixed', 45, null, false, null, null),
    ('nails', 4,  'ფრჩხილის დაგრძელება',                  'from',  70, null, false, null, null),
    ('nails', 5,  'ფრჩხილის დაგრძელების კორექცია',        'fixed', 55, null, false, null, null),
    ('nails', 6,  'აპარატურული მანიკური',                 'fixed', 25, null, false, null, null),
    ('nails', 7,  'გელ-ლაქის მოხსნა',                     'range', 10, 15,   false, null, null),
    ('nails', 8,  'პედიკური',                             'fixed', 50, null, false, null, null),
    ('nails', 9,  'პედიკური გელ-ლაქით',                   'fixed', 70, null, false, null, null),
    ('nails', 10, 'პარაფინის პროცედურები',                'range', 15, 20,   false, null, null),
    ('nails', 11, 'დიზაინი',                              'range', 5,  10,   false, '/images/nails-butterfly.jpg', null),
    ('nails', 12, 'დაზიანებული ფრჩხილის აღდგენა',         'from',  5,  null, false, null, null),
    ('nails', 13, 'იაპონური მანიკური',                    'fixed', 40, null, false, null, null),
    -- კოსმეტოლოგიური მომსახურება
    ('aesthetics', 1,  'წარბის კორექცია',                                'fixed', 20,  null, false, null, null),
    ('aesthetics', 2,  'წარბის შეღებვა',                                 'fixed', 10,  null, false, null, null),
    ('aesthetics', 3,  'სახის წმენდა (მექანიკური და ულტრაბგერითი)',     'range', 120, 150,  false, null, null),
    ('aesthetics', 4,  'სახის პილინგი',                                  'fixed', 100, null, false, null, null),
    ('aesthetics', 5,  'სახის მასაჟი (დეკოლტე)',                         'fixed', 30,  null, false, null, null),
    ('aesthetics', 6,  'სახის ნიღბები',                                  'range', 50,  100,  false, null, null),
    ('aesthetics', 7,  'სახის ფილერი',                                   'range', 250, 550,  false, null, null),
    ('aesthetics', 8,  'სახის ბოტოქსი',                                  'range', 260, 450,  false, null, null),
    ('aesthetics', 9,  'ძაფები',                                         'fixed', 120, null, false, null, null),
    ('aesthetics', 10, 'კოლაგენ სტიმულატორები',                          'range', 500, 1000, false, null, null),
    ('aesthetics', 11, 'ბუსტერები',                                      'range', 200, 600,  false, null, null),
    ('aesthetics', 12, 'მეზოთერაპია',                                    'range', 200, 300,  false, null, null),
    ('aesthetics', 13, 'პლაზმოლიფტინგი',                                 'fixed', 70,  null, false, null, null),
    ('aesthetics', 14, 'PDRW',                                           'range', 170, 350,  false, null, null),
    ('aesthetics', 15, 'ბიორევიტალიზაცია',                               'range', 170, 500,  false, null, null),
    ('aesthetics', 16, 'PDRW თვალის გარშემო',                            'range', 240, 300,  false, null, null),
    ('aesthetics', 17, 'RF ლიფტინგი (5 სეანსი)',                         'fixed', 120, null, false, null, null),
    ('aesthetics', 18, 'ფოტო გაახალგაზრდავება',                          'fixed', 100, null, false, null, null),
    ('aesthetics', 19, 'ლიპოლიტიკი',                                     'range', 150, 300,  false, null, null),
    -- ბიო ეპილაცია (ცვილი)
    ('bio-epilation', 1,  'სახე',            'fixed', 25, null, false, null, null),
    ('bio-epilation', 2,  'შუბლი',           'fixed', 10, null, false, null, null),
    ('bio-epilation', 3,  'ბაკები',          'fixed', 10, null, false, null, null),
    ('bio-epilation', 4,  'ღაბაბი',          'fixed', 10, null, false, null, null),
    ('bio-epilation', 5,  'ნიკაპი',          'fixed', 7,  null, false, null, null),
    ('bio-epilation', 6,  'ტუჩი',            'fixed', 7,  null, false, null, null),
    ('bio-epilation', 7,  'ცხვირი',          'fixed', 10, null, false, null, null),
    ('bio-epilation', 8,  'ყურები',          'fixed', 10, null, false, null, null),
    ('bio-epilation', 9,  'ლოყა + ბაკები',   'fixed', 15, null, false, null, null),
    ('bio-epilation', 10, 'ხელები სრულად',   'fixed', 25, null, false, null, null),
    ('bio-epilation', 11, 'ფეხები სრულად',   'fixed', 40, null, false, null, null),
    ('bio-epilation', 12, 'ბიკინი',          'fixed', 40, null, false, null, null),
    ('bio-epilation', 13, 'იღლია',           'fixed', 10, null, false, null, null),
    -- ლაზერული ეპილაცია
    ('laser-epilation', 1,  'სახე',              'fixed', 20, null, false, null, null),
    ('laser-epilation', 2,  'ტუჩი',              'fixed', 8,  null, false, null, null),
    ('laser-epilation', 3,  'ნიკაპი',            'fixed', 8,  null, false, null, null),
    ('laser-epilation', 4,  'ბაკები / ლოყები',   'fixed', 15, null, false, null, null),
    ('laser-epilation', 5,  'შუბლი',             'fixed', 10, null, false, null, null),
    ('laser-epilation', 6,  'ღაბაბი',            'fixed', 10, null, false, null, null),
    ('laser-epilation', 7,  'კისერი',            'fixed', 15, null, false, null, null),
    ('laser-epilation', 8,  'ყელი',              'fixed', 15, null, false, null, null),
    ('laser-epilation', 9,  'სხეული სრულად',     'fixed', 70, null, false, null, null),
    ('laser-epilation', 10, 'ხელები სრულად',     'fixed', 20, null, false, null, null),
    ('laser-epilation', 11, 'ფეხები სრულად',     'fixed', 35, null, false, null, null),
    ('laser-epilation', 12, 'იღლია',             'fixed', 10, null, false, null, null),
    ('laser-epilation', 13, 'ბიკინი',            'fixed', 35, null, false, null, null),
    ('laser-epilation', 14, 'ზურგი მთლიანად',    'fixed', 30, null, false, null, null),
    -- პერმანენტული მაკიაჟი
    ('permanent-makeup', 1, 'წარბის დაფერვა (პერმანენტი)',              'fixed', 150, null, false, null, null),
    ('permanent-makeup', 2, 'წარბის დაფერვა (კორექცია)',                'fixed', 90,  null, false, null, null),
    ('permanent-makeup', 3, 'ტუჩის კონტური და დაფერვა',                 'fixed', 150, null, false, null, null),
    ('permanent-makeup', 4, 'ტუჩის კონტური და დაფერვა (კორექცია)',      'fixed', 90,  null, false, null, null),
    ('permanent-makeup', 5, 'წამწამების შიგნით დაფერვა',                'fixed', 150, null, false, null, null),
    ('permanent-makeup', 6, 'წამწამების შიგნით დაფერვა (კორექცია)',     'fixed', 90,  null, false, null, null),
    -- ვიზაჟი
    ('makeup', 1, 'საღამოს მაკიაჟი',                              'from',  70,  null, false, null, null),
    ('makeup', 2, 'საპატარძლო მაკიაჟი',                           'from',  100, null, false, null, null),
    ('makeup', 3, 'საღამოს მაკიაჟი + დეკოლტე + წამწამები',        'fixed', 150, null, false, null, null),
    -- წამწამების დაგრძელება
    ('lashes', 1, 'წამწამების დაგრძელება (კლასიკური)',  'from',  60, null, false, null,
       'სიაში ორი მსგავსი პოზიციაა: „(კლასიკური) — 60 ₾-დან“ და „წამწამების დაგრძელება — 70 ₾“. ორივე შენარჩუნებულია; საჭიროების შემთხვევაში დააზუსტეთ სახელები.'),
    ('lashes', 2, 'წამწამების დაგრძელება',              'fixed', 70, null, false, null,
       'სიაში ორი მსგავსი პოზიციაა: „(კლასიკური) — 60 ₾-დან“ და „წამწამების დაგრძელება — 70 ₾“. ორივე შენარჩუნებულია; საჭიროების შემთხვევაში დააზუსტეთ სახელები.'),
    ('lashes', 3, 'წამწამების მოხსნა',                  'fixed', 20, null, false, null, null),
    ('lashes', 4, 'ფერადი წამწამები',                   'fixed', 35, null, false, null, null),
    ('lashes', 5, 'წამწამების კორექცია',                'fixed', 50, null, false, null, null)
  ),
  ins as (
    insert into public.services (category_id, name, description, duration_minutes, image_url, is_active, is_featured, sort_order)
    select c.id, s.name, null, null, s.image, true, s.featured, c.sort_order * 100 + s.ord
    from src s join public.service_categories c on c.slug = s.slug
    returning id, category_id, sort_order
  )
  insert into public.pricing (service_id, label, price, price_type, price_max, promo_price, discount_enabled,
                              currency, is_public, is_demo, needs_review, review_note, sort_order)
  select ins.id, null, s.pmin, s.ptype, s.pmax, null, false,
         'GEL', true, false, s.note is not null, s.note, 1
  from ins
  join public.service_categories c on c.id = ins.category_id
  join src s on s.slug = c.slug and c.sort_order * 100 + s.ord = ins.sort_order;

  -- Any pricing row that survived (none expected) is no longer a demo price.
  update public.pricing set is_demo = false where is_demo;

  -- 4. Branches.
  insert into public.branches (name, address, phones, sort_order) values
    ('T&L — ნაძალადევის ფილიალი', 'თბილისი, ც. დადიანის გამზირი 105', array['032 269 40 50 (1)', '599 235 400'], 1),
    ('T&L — დიდი დიღმის ფილიალი', 'თბილისი, პეტრე იბერის ქუჩა 4',      array['032 269 40 50 (2)', '596 904 050'], 2);

  -- 5. Site settings: the demo-price notice is no longer needed; contact
  --    details now live in branches (the old placeholder address is cleared).
  update public.website_settings
     set show_demo_notice = false,
         demo_notice_text = null,
         phone = null,
         address = null,
         map_query = null
   where id = 1;
end $$;
