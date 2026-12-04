-- =====================================================================
-- 0012 — Photos for the four remaining service cards (files in
-- public/images/services): bio epilation, permanent make-up, make-up and
-- eyelash extensions. Like 0006, a category card shows the photo of its first
-- service that has one, so each photo is attached to one fitting service.
-- Applied once and only where that service has no photo yet; admins can change
-- them in Services → edit → photo.
-- =====================================================================
do $$
declare
  v_applied text;
begin
  insert into public.app_migrations (id) values ('0012_service_photos_more')
  on conflict (id) do nothing
  returning id into v_applied;
  if v_applied is null then
    return;
  end if;

  update public.services s
     set image_url = v.url
    from (values
      ('bio-epilation',    'ფეხები სრულად',                       '/images/services/bio-epilation-wax.jpg'),
      ('permanent-makeup', 'წარბის დაფერვა (პერმანენტი)',          '/images/services/permanent-brows.jpg'),
      ('makeup',           'საღამოს მაკიაჟი',                      '/images/services/makeup-evening.jpg'),
      ('lashes',           'წამწამების დაგრძელება (კლასიკური)',    '/images/services/lashes-eye.jpg')
    ) as v(slug, name, url)
    join public.service_categories c on c.slug = v.slug
   where s.category_id = c.id and s.name = v.name and s.image_url is null;
end $$;
