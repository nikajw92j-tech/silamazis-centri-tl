-- =====================================================================
-- 0013 — English version of the public site.
--
-- * English columns next to every visitor-facing text: *_en. An empty English
--   field falls back to the Georgian one on the site, so nothing is ever blank.
-- * English translations of the current content (91 services, 8 categories,
--   gallery titles, both branches, hero / about / hours texts). Applied once and
--   only into empty English fields whose Georgian original is unchanged, so
--   translations edited in the admin panel are never overwritten.
-- Safe to re-run.
-- =====================================================================

alter table public.service_categories add column if not exists name_en text;
alter table public.service_categories add column if not exists description_en text;
alter table public.services           add column if not exists name_en text;
alter table public.services           add column if not exists description_en text;
alter table public.pricing            add column if not exists label_en text;
alter table public.gallery            add column if not exists title_en text;
alter table public.gallery            add column if not exists description_en text;
alter table public.branches           add column if not exists name_en text;
alter table public.branches           add column if not exists address_en text;
alter table public.website_settings   add column if not exists business_name_en text;
alter table public.website_settings   add column if not exists hero_title_en text;
alter table public.website_settings   add column if not exists hero_subtitle_en text;
alter table public.website_settings   add column if not exists about_title_en text;
alter table public.website_settings   add column if not exists about_text_en text;
alter table public.website_settings   add column if not exists opening_hours_en text;
alter table public.website_settings   add column if not exists contact_note_en text;

-- Same length limits as the Georgian fields.
do $$
declare c record;
begin
  for c in select * from (values
    ('service_categories', 'name_en', 80), ('service_categories', 'description_en', 500),
    ('services', 'name_en', 120), ('services', 'description_en', 1500),
    ('pricing', 'label_en', 80),
    ('gallery', 'title_en', 120), ('gallery', 'description_en', 500),
    ('branches', 'name_en', 120), ('branches', 'address_en', 300),
    ('website_settings', 'business_name_en', 120), ('website_settings', 'hero_title_en', 200),
    ('website_settings', 'hero_subtitle_en', 500), ('website_settings', 'about_title_en', 200),
    ('website_settings', 'about_text_en', 4000), ('website_settings', 'opening_hours_en', 500),
    ('website_settings', 'contact_note_en', 500)
  ) as t(tbl, col, len)
  loop
    execute format('alter table public.%I drop constraint if exists %I', c.tbl, c.tbl || '_' || c.col || '_len');
    execute format('alter table public.%I add constraint %I check (%I is null or char_length(%I) <= %s)',
                   c.tbl, c.tbl || '_' || c.col || '_len', c.col, c.col, c.len);
  end loop;
end $$;

do $$
declare
  v_applied text;
begin
  insert into public.app_migrations (id) values ('0013_english')
  on conflict (id) do nothing
  returning id into v_applied;
  if v_applied is null then
    return;
  end if;

  -- categories
  update public.service_categories c set name_en = v.en from (values
    ('hair', 'Hair'),
    ('nails', 'Nails'),
    ('aesthetics', 'Cosmetology'),
    ('bio-epilation', 'Waxing'),
    ('laser-epilation', 'Laser hair removal'),
    ('permanent-makeup', 'Permanent makeup'),
    ('makeup', 'Makeup'),
    ('lashes', 'Eyelash extensions')
  ) as v(slug, en) where c.slug = v.slug and c.name_en is null;

  -- services (matched by category + Georgian name; '%ოლკ%' covers both spellings of the fringe trim)
  update public.services s set name_en = v.en from (values
    ('hair', 'მამაკაცის თმის შეჭრა', 'Men''s haircut'),
    ('hair', 'წვერი', 'Beard trim'),
    ('hair', 'მამაკაცის თმის გადაპარსვა', 'Men''s head shave'),
    ('hair', 'მამაკაცის გრძელი თმის შეჭრა', 'Men''s long haircut'),
    ('hair', 'ქალის თმის შეჭრა', 'Women''s haircut'),
    ('hair', '%ოლკ%', 'Fringe (bangs) trim'),
    ('hair', 'ქალის თმის დავარცხნა / გასწორება', 'Blow-dry / straightening'),
    ('hair', 'ქალის თმის ფენით დახვევა', 'Blow-dry curls'),
    ('hair', 'ქალის თმის აპარატით დახვევა', 'Curling-iron styling'),
    ('hair', 'სადღესასწაულო ვარცხნილობა', 'Special-occasion hairstyle'),
    ('hair', 'ბავშვის ვარცხნილობა', 'Children''s hairstyle'),
    ('hair', 'ქალის თმის ძირების შეღებვა', 'Root coloring'),
    ('hair', 'ქალის თმის შეღებვა', 'Hair coloring'),
    ('hair', 'ქალის თმის მელირება', 'Highlights'),
    ('hair', 'ქალის თმის კერატინით გასწორება', 'Keratin straightening'),
    ('hair', 'ქალის თმის ბოტოქსი', 'Hair botox'),
    ('hair', 'ქალის თმის ნანოპლასტიკა', 'Hair nanoplasty'),
    ('hair', 'თმის დაბანა', 'Hair wash'),
    ('nails', 'კლასიკური მანიკური', 'Classic manicure'),
    ('nails', 'მანიკური გელ-ლაქით', 'Gel polish manicure'),
    ('nails', 'მანიკური გელით გამაგრება', 'Manicure with gel strengthening'),
    ('nails', 'ფრჩხილის დაგრძელება', 'Nail extensions'),
    ('nails', 'ფრჩხილის დაგრძელების კორექცია', 'Nail extension refill'),
    ('nails', 'აპარატურული მანიკური', 'E-file (machine) manicure'),
    ('nails', 'გელ-ლაქის მოხსნა', 'Gel polish removal'),
    ('nails', 'პედიკური', 'Pedicure'),
    ('nails', 'პედიკური გელ-ლაქით', 'Gel polish pedicure'),
    ('nails', 'პარაფინის პროცედურები', 'Paraffin treatments'),
    ('nails', 'დიზაინი', 'Nail design'),
    ('nails', 'დაზიანებული ფრჩხილის აღდგენა', 'Broken nail repair'),
    ('nails', 'იაპონური მანიკური', 'Japanese manicure'),
    ('aesthetics', 'წარბის კორექცია', 'Eyebrow shaping'),
    ('aesthetics', 'წარბის შეღებვა', 'Eyebrow tinting'),
    ('aesthetics', 'სახის წმენდა (მექანიკური და ულტრაბგერითი)', 'Facial cleansing (manual and ultrasonic)'),
    ('aesthetics', 'სახის პილინგი', 'Facial peel'),
    ('aesthetics', 'სახის მასაჟი (დეკოლტე)', 'Facial massage (incl. décolleté)'),
    ('aesthetics', 'სახის ნიღბები', 'Face masks'),
    ('aesthetics', 'სახის ფილერი', 'Dermal fillers'),
    ('aesthetics', 'სახის ბოტოქსი', 'Botox'),
    ('aesthetics', 'ძაფები', 'Thread lift'),
    ('aesthetics', 'კოლაგენ სტიმულატორები', 'Collagen stimulators'),
    ('aesthetics', 'ბუსტერები', 'Skin boosters'),
    ('aesthetics', 'მეზოთერაპია', 'Mesotherapy'),
    ('aesthetics', 'პლაზმოლიფტინგი', 'Plasma lifting (PRP)'),
    ('aesthetics', 'PDRW', 'PDRW'),
    ('aesthetics', 'ბიორევიტალიზაცია', 'Biorevitalization'),
    ('aesthetics', 'PDRW თვალის გარშემო', 'PDRW around the eyes'),
    ('aesthetics', 'RF ლიფტინგი (5 სეანსი)', 'RF lifting (5 sessions)'),
    ('aesthetics', 'ფოტო გაახალგაზრდავება', 'Photorejuvenation'),
    ('aesthetics', 'ლიპოლიტიკი', 'Lipolytics'),
    ('bio-epilation', 'სახე', 'Full face'),
    ('bio-epilation', 'შუბლი', 'Forehead'),
    ('bio-epilation', 'ბაკები', 'Sideburns'),
    ('bio-epilation', 'ღაბაბი', 'Under-chin'),
    ('bio-epilation', 'ნიკაპი', 'Chin'),
    ('bio-epilation', 'ტუჩი', 'Upper lip'),
    ('bio-epilation', 'ცხვირი', 'Nose'),
    ('bio-epilation', 'ყურები', 'Ears'),
    ('bio-epilation', 'ლოყა + ბაკები', 'Cheeks + sideburns'),
    ('bio-epilation', 'ხელები სრულად', 'Full arms'),
    ('bio-epilation', 'ფეხები სრულად', 'Full legs'),
    ('bio-epilation', 'ბიკინი', 'Bikini'),
    ('bio-epilation', 'იღლია', 'Underarms'),
    ('laser-epilation', 'სახე', 'Full face'),
    ('laser-epilation', 'ტუჩი', 'Upper lip'),
    ('laser-epilation', 'ნიკაპი', 'Chin'),
    ('laser-epilation', 'ბაკები / ლოყები', 'Sideburns / cheeks'),
    ('laser-epilation', 'შუბლი', 'Forehead'),
    ('laser-epilation', 'ღაბაბი', 'Under-chin'),
    ('laser-epilation', 'კისერი', 'Neck'),
    ('laser-epilation', 'ყელი', 'Front of the neck'),
    ('laser-epilation', 'სხეული სრულად', 'Full body'),
    ('laser-epilation', 'ხელები სრულად', 'Full arms'),
    ('laser-epilation', 'ფეხები სრულად', 'Full legs'),
    ('laser-epilation', 'იღლია', 'Underarms'),
    ('laser-epilation', 'ბიკინი', 'Bikini'),
    ('laser-epilation', 'ზურგი მთლიანად', 'Full back'),
    ('permanent-makeup', 'წარბის დაფერვა (პერმანენტი)', 'Permanent eyebrows'),
    ('permanent-makeup', 'წარბის დაფერვა (კორექცია)', 'Permanent eyebrows (touch-up)'),
    ('permanent-makeup', 'ტუჩის კონტური და დაფერვა', 'Lip liner and lip blush'),
    ('permanent-makeup', 'ტუჩის კონტური და დაფერვა (კორექცია)', 'Lip liner and lip blush (touch-up)'),
    ('permanent-makeup', 'წამწამების შიგნით დაფერვა', 'Lash-line enhancement'),
    ('permanent-makeup', 'წამწამების შიგნით დაფერვა (კორექცია)', 'Lash-line enhancement (touch-up)'),
    ('makeup', 'საღამოს მაკიაჟი', 'Evening makeup'),
    ('makeup', 'საპატარძლო მაკიაჟი', 'Bridal makeup'),
    ('makeup', 'საღამოს მაკიაჟი + დეკოლტე + წამწამები', 'Evening makeup + décolleté + lashes'),
    ('lashes', 'წამწამების დაგრძელება (კლასიკური)', 'Lash extensions (classic)'),
    ('lashes', 'წამწამების დაგრძელება', 'Lash extensions'),
    ('lashes', 'წამწამების მოხსნა', 'Lash removal'),
    ('lashes', 'ფერადი წამწამები', 'Colored lashes'),
    ('lashes', 'წამწამების კორექცია', 'Lash refill')
  ) as v(slug, ka, en)
  join public.service_categories c on c.slug = v.slug
  where s.category_id = c.id and s.name_en is null and (s.name = v.ka or (position('%' in v.ka) > 0 and s.name like v.ka));

  -- gallery
  update public.gallery g set title_en = v.en, description_en = case when g.description is not distinct from v.ka_desc then v.en_desc else g.description_en end from (values
    ('საღამოს ვარცხნილობა', 'Evening updo', 'რბილი, ტექსტურირებული აწეული ვარცხნილობა.', 'A soft, textured updo.'),
    ('ფრანგული მანიკური', 'French manicure', 'ნატიფი ვარდისფერი ბაზა და თეთრი კიდე.', 'A delicate pink base with a white tip.'),
    ('მრავალშრიანი შეჭრა', 'Layered cut', 'თბილი ბალაიაჟი და მსუბუქი ტალღები.', 'Warm balayage and soft waves.'),
    ('ფრჩხილის ხელოვნება', 'Nail art', 'ხელით მოხატული პეპლის ფრთის დიზაინი.', 'A hand-painted butterfly-wing design.'),
    ('ბოლოებში დახვეული თმა', 'Curled ends', null, null),
    ('სადღესასწაულო ვარცხნილობა', 'Special-occasion updo', null, null),
    ('ომბრე და ტალღები', 'Ombré and waves', null, null),
    ('ბავშვის შეჭრა ნახატით', 'Kids'' cut with a design', null, null),
    ('ვარცხნილობა აქსესუარით', 'Updo with hair accessories', null, null),
    ('სპილენძისფერი შეღებვა', 'Copper hair color', null, null),
    ('ფერადი ფრანგული მანიკური', 'Colored French manicure', null, null),
    ('რეტრო ვარცხნილობა', 'Retro updo', null, null),
    ('მამაკაცის შეჭრა', 'Men''s cut', null, null),
    ('ხვეული თმა მელირებით', 'Curls with highlights', null, null),
    ('ფრჩხილის დიზაინი', 'Nail design', null, null),
    ('ნაწნავები', 'Braids', null, null),
    ('ბობ შეჭრა', 'Bob cut', null, null),
    ('ვარდისფერი შეღებვა', 'Pink hair color', null, null),
    ('დაბალი შეკრული ვარცხნილობა', 'Low messy bun', null, null),
    ('დახვევა ბიგუდებით', 'Roller set', null, null),
    ('გელ-ლაქის ფერთა პალიტრა', 'Gel polish color palette', null, null)
  ) as v(ka, en, ka_desc, en_desc) where g.title = v.ka and g.title_en is null;

  -- branches
  update public.branches set name_en = 'T&L — Nadzaladevi branch', address_en = '105 Ts. Dadiani Ave, Tbilisi'
   where name like '%ნაძალადევ%' and name_en is null;
  update public.branches set name_en = 'T&L — Didi Dighomi branch', address_en = '4 Petre Iberi St, Tbilisi'
   where name like '%დიღმ%' and name_en is null;

  -- site texts
  update public.website_settings set business_name_en = E'T&L Beauty Center' where id = 1 and business_name_en is null and business_name = 'სილამაზის ცენტრი T&L';
  update public.website_settings set hero_title_en = E'Beauty we have been creating since 2002' where id = 1 and hero_title_en is null and hero_title = 'სილამაზე, რომელსაც 2002 წლიდან ვქმნით';
  update public.website_settings set hero_subtitle_en = E'Hair, makeup, nails and aesthetics — all in one place, in the hands of experienced specialists.' where id = 1 and hero_subtitle_en is null and hero_subtitle = 'თმა, მაკიაჟი, ფრჩხილები და ესთეტიკა — ერთ სივრცეში, გამოცდილი ოსტატების ხელით.';
  update public.website_settings set about_title_en = E'More than two decades of the art of beauty' where id = 1 and about_title_en is null and about_title = 'ორ ათწლეულზე მეტი სილამაზის ხელოვნება';
  update public.website_settings set about_text_en = E'Since 2002, T&L Beauty Center has been a place where every guest receives special attention.\n\nOur specialists combine years of experience with modern techniques — from everyday care to bridal looks. We work with professional products, keep the highest standards of hygiene and take care of every detail, so that you leave feeling confident and happy.' where id = 1 and about_text_en is null and about_text like 'სილამაზის ცენტრი T&L 2002 წლიდან ქმნის სივრცეს%';
  update public.website_settings set opening_hours_en = E'Monday – Saturday: 10:00 – 20:00\nSunday: by appointment' where id = 1 and opening_hours_en is null and opening_hours like 'ორშაბათი – შაბათი: 10:00 – 20:00%';
  update public.website_settings set contact_note_en = E'Once we receive your booking request, an administrator will contact you to confirm it.' where id = 1 and contact_note_en is null and contact_note = 'ჯავშნის მოთხოვნის მიღების შემდეგ ადმინისტრატორი დაგიკავშირდებათ დასადასტურებლად.';
end $$;

notify pgrst, 'reload schema';
