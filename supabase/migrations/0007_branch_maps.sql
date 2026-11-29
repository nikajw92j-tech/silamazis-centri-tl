-- =====================================================================
-- 0007 — Map locations for both branches (coordinates supplied by the
-- business, 2026-11-29).
--
-- * branches.map_embed_url now also accepts the simple Google Maps embed
--   form  https://maps.google.com/maps?q=<lat>,<lng>&z=16&output=embed
--   next to the "Share → Embed a map" form  https://www.google.com/maps/embed?pb=…
--   The host must be a real google.<tld> domain (look-alikes such as
--   google.com.evil.example are rejected).
-- * The two maps (and an "open in Google Maps" link) are filled in once and
--   only where a branch has none yet, so later edits made in the admin panel
--   are never overwritten.
-- =====================================================================

alter table public.branches drop constraint if exists branches_map_embed_url_check;
alter table public.branches add constraint branches_map_embed_url_check check (
  map_embed_url is null or (
    char_length(map_embed_url) <= 2000
    and map_embed_url ~* '^https://((www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?/maps/embed|(maps|www)\.google\.[a-z]{2,3}(\.[a-z]{2})?/maps\?([^#]*&)?output=embed(&|$))'
  )
);

do $$
declare
  v_applied text;
begin
  insert into public.app_migrations (id) values ('0007_branch_maps')
  on conflict (id) do nothing
  returning id into v_applied;
  if v_applied is null then
    return;
  end if;

  update public.branches b
     set map_embed_url = coalesce(b.map_embed_url, v.embed),
         map_url       = coalesce(b.map_url, v.link)
    from (values
      ('%ნაძალადევ%',
       'https://maps.google.com/maps?q=41.7297594,44.7984403&z=16&output=embed',
       'https://www.google.com/maps/search/?api=1&query=41.7297594,44.7984403'),
      ('%დიღმ%',
       'https://maps.google.com/maps?q=41.7891265,44.7549889&z=16&output=embed',
       'https://www.google.com/maps/search/?api=1&query=41.7891265,44.7549889')
    ) as v(name_like, embed, link)
   where b.name like v.name_like;
end $$;
