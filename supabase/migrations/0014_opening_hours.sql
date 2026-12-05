-- =====================================================================
-- 0014 — Opening hours confirmed by the business (2026-12-05):
-- every day, Monday to Sunday, 10:00 – 20:00.
--
-- * The displayed text (Georgian and English) is replaced once.
-- * Booking already matches (10:00 – 20:00, no closed weekdays); this only
--   makes sure no weekday is closed.
-- =====================================================================

do $$
declare
  v_applied text;
begin
  insert into public.app_migrations (id) values ('0014_opening_hours')
  on conflict (id) do nothing
  returning id into v_applied;
  if v_applied is null then
    return;
  end if;

  update public.website_settings
     set opening_hours = 'ორშაბათი – კვირა: 10:00 – 20:00',
         booking_start = '10:00',
         booking_end = '20:00',
         closed_weekdays = '{}'
   where id = 1;

  -- English text (migration 0013), when that column exists.
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'website_settings' and column_name = 'opening_hours_en') then
    execute $q$update public.website_settings set opening_hours_en = 'Monday – Sunday: 10:00 – 20:00' where id = 1$q$;
  end if;
end $$;
