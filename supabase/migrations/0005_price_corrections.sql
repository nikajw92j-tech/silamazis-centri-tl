-- =====================================================================
-- 0005 — Price corrections confirmed by the business (2026-11-29):
--   * ძაფები: fixed 120 ₾ (was the range 17–200 ₾ from the first list)
--   * RF ლიფტინგი (5 სეანსი): 120 ₾ is the price for all 5 sessions — confirmed
-- Applied once; only touches rows that still hold the old values, so later
-- edits made in the admin panel are never overwritten.
-- =====================================================================
do $$
declare
  v_applied text;
begin
  insert into public.app_migrations (id) values ('0005_price_corrections')
  on conflict (id) do nothing
  returning id into v_applied;
  if v_applied is null then
    return;
  end if;

  update public.pricing p
     set price_type = 'fixed', price = 120, price_max = null, needs_review = false, review_note = null
    from public.services s
   where s.id = p.service_id and s.name = 'ძაფები'
     and p.price_type = 'range' and p.price = 17 and p.price_max = 200;

  update public.pricing p
     set needs_review = false, review_note = null
    from public.services s
   where s.id = p.service_id and s.name = 'RF ლიფტინგი (5 სეანსი)'
     and p.needs_review;
end $$;
