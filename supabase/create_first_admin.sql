-- =====================================================================
-- Grant admin rights to an existing Supabase Auth user.
--
-- 1. Supabase Dashboard → Authentication → Users → "Add user"
--    → "Create new user", enter e-mail + strong password,
--    tick "Auto Confirm User".
-- 2. Replace the e-mail below and run this in the SQL Editor.
-- =====================================================================
insert into public.admins (id, email, full_name)
select u.id, u.email, 'ადმინისტრატორი'
from auth.users u
where lower(u.email) = lower('owner@example.com')   -- ← change me
on conflict (id) do nothing;

-- Check:
select a.email, a.created_at from public.admins a;

-- To revoke access later:
-- delete from public.admins where email = 'owner@example.com';
