-- =====================================================================
-- 0015 — Salon interior photos (files in public/images/interior, WebP).
--
-- Adds gallery.is_interior: photos of the space itself rather than of work.
-- The gallery shows them under their own filter (/gallery?filter=interior)
-- and the home page "Our Interior" section shows the first few of them.
-- Admins can tick or untick it per photo in the Gallery admin page.
--
-- The column is added on every run (idempotent); the photos are inserted
-- once (tracked in public.app_migrations) and can afterwards be edited,
-- hidden, reordered or deleted by admins like any other gallery photo.
-- =====================================================================
alter table public.gallery add column if not exists is_interior boolean not null default false;

do $$
declare
  v_applied text;
  v_base    integer;
begin
  insert into public.app_migrations (id) values ('0015_interior_photos')
  on conflict (id) do nothing
  returning id into v_applied;
  if v_applied is null then
    return;
  end if;

  select coalesce(max(sort_order), 0) into v_base from public.gallery;

  -- Order: the strongest photos first (the home page uses the first four),
  -- landscape and portrait mixed so the masonry stays varied.
  insert into public.gallery (category_id, title, title_en, description, image_url, is_featured, is_visible, is_interior, sort_order)
  select null, g.title, g.title_en, null, g.url, false, true, true, v_base + g.ord
  from (values
    ('მოსაცდელი ზონა',                 'Waiting lounge',             '/images/interior/interior-lounge-windows.webp',      1),
    ('მანიკურის სამუშაო სივრცე',       'Manicure studio',            '/images/interior/interior-nail-studio.webp',         2),
    ('თმის სამუშაო ადგილები',          'Hair styling stations',      '/images/interior/interior-hair-stations-marble.webp', 3),
    ('პედიკურის ზონა',                 'Pedicure area',              '/images/interior/interior-pedicure-chair.webp',      4),
    ('მისაღები',                       'Reception',                  '/images/interior/interior-reception-entrance.webp',  5),
    ('კოსმეტოლოგიის კაბინეტი',         'Cosmetology room',           '/images/interior/interior-cosmetology-room.webp',    6),
    ('სავარცხნილობო დარბაზი',          'Styling hall',               '/images/interior/interior-styling-mirrors.webp',     7),
    ('მისაღები და მანიკურის ზონა',     'Reception and nail area',    '/images/interior/interior-reception-nail-zone.webp', 8),
    ('მთავარი დარბაზი',                'Main hall',                  '/images/interior/interior-main-hall-tl.webp',        9),
    ('აპარატული პროცედურების კაბინეტი', 'Treatment room',             '/images/interior/interior-laser-room.webp',          10),
    ('დარბაზი ზემოდან',                'The salon from above',       '/images/interior/interior-salon-hall-above.webp',    11),
    ('სალონის ფასადი',                 'Salon storefront',           '/images/interior/interior-storefront.webp',          12)
  ) as g(title, title_en, url, ord);
end $$;
