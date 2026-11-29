-- =====================================================================
-- 0006 — Photos for the laser-epilation and cosmetology category cards
-- (salon photos in public/images/services). A category card shows the photo
-- of its first service that has one, so these are attached to services.
-- Applied once and only where a service has no photo yet; admins can change
-- them in Services → edit → photo.
-- =====================================================================
do $$
declare
  v_applied text;
begin
  insert into public.app_migrations (id) values ('0006_service_photos')
  on conflict (id) do nothing
  returning id into v_applied;
  if v_applied is null then
    return;
  end if;

  update public.services s
     set image_url = v.url
    from (values
      ('laser-epilation', 'სახე',                   '/images/services/laser-face.jpg'),
      ('laser-epilation', 'ფეხები სრულად',          '/images/services/laser-legs.jpg'),
      ('aesthetics',      'ფოტო გაახალგაზრდავება',  '/images/services/cosmetology-device.jpg')
    ) as v(slug, name, url)
    join public.service_categories c on c.slug = v.slug
   where s.category_id = c.id and s.name = v.name and s.image_url is null;
end $$;
