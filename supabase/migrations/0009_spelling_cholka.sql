-- =====================================================================
-- 0009 — Spelling: „ცოლკა“ → „ჩოლკა“ (e.g. „წინამოს (ჩოლკის) შეჭრა“).
-- Corrects the stored texts once (service names and descriptions,
-- categories, price labels, gallery captions and the service names saved
-- with booking requests). Text written by customers is left as it is.
-- =====================================================================
do $$
declare
  v_applied text;
begin
  insert into public.app_migrations (id) values ('0009_spelling_cholka')
  on conflict (id) do nothing
  returning id into v_applied;
  if v_applied is null then
    return;
  end if;

  update public.services           set name        = replace(name, 'ცოლკ', 'ჩოლკ')        where name        like '%ცოლკ%';
  update public.services           set description = replace(description, 'ცოლკ', 'ჩოლკ') where description like '%ცოლკ%';
  update public.service_categories set name        = replace(name, 'ცოლკ', 'ჩოლკ')        where name        like '%ცოლკ%';
  update public.service_categories set description = replace(description, 'ცოლკ', 'ჩოლკ') where description like '%ცოლკ%';
  update public.pricing            set label       = replace(label, 'ცოლკ', 'ჩოლკ')       where label       like '%ცოლკ%';
  update public.gallery            set title       = replace(title, 'ცოლკ', 'ჩოლკ')       where title       like '%ცოლკ%';
  update public.gallery            set description = replace(description, 'ცოლკ', 'ჩოლკ') where description like '%ცოლკ%';
  update public.appointments       set service_name = replace(service_name, 'ცოლკ', 'ჩოლკ') where service_name like '%ცოლკ%';
end $$;
