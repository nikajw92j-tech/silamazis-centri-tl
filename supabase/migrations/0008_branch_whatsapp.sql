-- =====================================================================
-- 0008 — WhatsApp number per branch, for "Book via WhatsApp".
--
-- * branches.whatsapp: the number WhatsApp booking requests for that branch
--   are sent to (e.g. "599 235 400" or "+995 599 235 400"). Empty = the
--   branch is not offered for WhatsApp booking.
-- * Filled once with the branch mobile numbers confirmed by the business
--   (2026-11-29), only where a branch has no WhatsApp number yet; later
--   changes made in the admin panel are never overwritten.
-- =====================================================================

alter table public.branches add column if not exists whatsapp text;

alter table public.branches drop constraint if exists branches_whatsapp_check;
alter table public.branches add constraint branches_whatsapp_check check (
  whatsapp is null or (
    char_length(whatsapp) <= 30
    and whatsapp ~ '^\+?[0-9() -]+$'
    and char_length(regexp_replace(whatsapp, '\D', '', 'g')) between 9 and 15
  )
);

do $$
declare
  v_applied text;
begin
  insert into public.app_migrations (id) values ('0008_branch_whatsapp')
  on conflict (id) do nothing
  returning id into v_applied;
  if v_applied is null then
    return;
  end if;

  update public.branches b
     set whatsapp = v.number
    from (values
      ('%ნაძალადევ%', '599 235 400'),
      ('%დიღმ%',      '596 904 050')
    ) as v(name_like, number)
   where b.name like v.name_like and b.whatsapp is null;
end $$;
