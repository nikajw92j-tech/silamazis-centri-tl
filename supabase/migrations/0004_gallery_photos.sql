-- =====================================================================
-- 0004 — Salon work photos for the gallery (files in public/images/gallery).
-- Applied once (tracked in public.app_migrations); admins can edit, hide,
-- reorder or delete these rows afterwards in the Gallery admin page.
-- =====================================================================
do $$
declare
  v_applied text;
  v_base    integer;
begin
  insert into public.app_migrations (id) values ('0004_gallery_photos')
  on conflict (id) do nothing
  returning id into v_applied;
  if v_applied is null then
    return;
  end if;

  select coalesce(max(sort_order), 0) into v_base from public.gallery;

  insert into public.gallery (category_id, title, description, image_url, is_featured, is_visible, sort_order)
  select c.id, g.title, null, g.url, false, true, v_base + g.ord
  from (values
    ('hair',  'ბოლოებში დახვეული თმა',          '/images/gallery/tl-01.jpg', 1),
    ('hair',  'სადღესასწაულო ვარცხნილობა',      '/images/gallery/tl-04.jpg', 2),
    ('nails', 'ფრანგული მანიკური',              '/images/gallery/tl-18.jpg', 3),
    ('hair',  'ომბრე და ტალღები',               '/images/gallery/tl-07.jpg', 4),
    ('hair',  'ბავშვის შეჭრა ნახატით',           '/images/gallery/tl-02.jpg', 5),
    ('hair',  'ვარცხნილობა აქსესუარით',          '/images/gallery/tl-15.jpg', 6),
    ('hair',  'სპილენძისფერი შეღებვა',           '/images/gallery/tl-10.jpg', 7),
    ('nails', 'ფერადი ფრანგული მანიკური',        '/images/gallery/tl-19.jpg', 8),
    ('hair',  'რეტრო ვარცხნილობა',               '/images/gallery/tl-05.jpg', 9),
    ('hair',  'მამაკაცის შეჭრა',                 '/images/gallery/tl-06.jpg', 10),
    ('hair',  'ხვეული თმა მელირებით',            '/images/gallery/tl-11.jpg', 11),
    ('hair',  'საღამოს ვარცხნილობა',             '/images/gallery/tl-14.jpg', 12),
    ('nails', 'ფრჩხილის დიზაინი',                '/images/gallery/tl-16.jpg', 13),
    ('hair',  'ნაწნავები',                       '/images/gallery/tl-09.jpg', 14),
    ('hair',  'ბობ შეჭრა',                       '/images/gallery/tl-12.jpg', 15),
    ('hair',  'ვარდისფერი შეღებვა',              '/images/gallery/tl-13.jpg', 16),
    ('hair',  'დაბალი შეკრული ვარცხნილობა',      '/images/gallery/tl-17.jpg', 17),
    ('hair',  'დახვევა ბიგუდებით',               '/images/gallery/tl-03.jpg', 18),
    ('nails', 'გელ-ლაქის ფერთა პალიტრა',         '/images/gallery/tl-08.jpg', 19)
  ) as g(slug, title, url, ord)
  join public.service_categories c on c.slug = g.slug;
end $$;
