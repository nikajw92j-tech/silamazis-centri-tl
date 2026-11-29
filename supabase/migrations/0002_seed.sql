-- =====================================================================
-- Initial content. Safe to run once on an empty database.
-- PRICES ARE PROPOSED DEMO PRICES (is_demo = true) — verify before launch.
-- =====================================================================

insert into public.website_settings (
  id, business_name, founded_year, hero_title, hero_subtitle, hero_image_url,
  about_title, about_text, about_image_url,
  phone, email, address, opening_hours, contact_note,
  facebook_url, instagram_url, map_query,
  booking_start, booking_end, booking_interval_min, booking_max_days, closed_weekdays,
  show_demo_notice, demo_notice_text
) values (
  1,
  'სილამაზის ცენტრი T&L',
  2002,
  'სილამაზე, რომელსაც 2002 წლიდან ვქმნით',
  'თმა, მაკიაჟი, ფრჩხილები და ესთეტიკა — ერთ სივრცეში, გამოცდილი ოსტატების ხელით.',
  '/images/hero-updo.jpg',
  'ორ ათწლეულზე მეტი სილამაზის ხელოვნება',
  E'სილამაზის ცენტრი T&L 2002 წლიდან ქმნის სივრცეს, სადაც თითოეული სტუმარი განსაკუთრებულ ყურადღებას იღებს.\n\nჩვენი ოსტატები აერთიანებენ წლების გამოცდილებას და თანამედროვე ტექნიკას — ყოველდღიური მოვლიდან საქორწილო იმიჯამდე. ვმუშაობთ პროფესიონალური საშუალებებით, ვიცავთ ჰიგიენის უმაღლეს სტანდარტებს და ყოველ დეტალზე ვზრუნავთ, რომ თქვენ ჩვენგან თავდაჯერებული და ბედნიერი წახვიდეთ.',
  '/images/hair-long-layers.jpg',
  null,
  null,
  'თბილისი, საქართველო',
  E'ორშაბათი – შაბათი: 10:00 – 20:00\nკვირა: შეთანხმებით',
  'ჯავშნის მოთხოვნის მიღების შემდეგ ადმინისტრატორი დაგიკავშირდებათ დასადასტურებლად.',
  'https://www.facebook.com/silamazissalontl',
  'https://www.instagram.com/silamazis_centri_tl/',
  'Tbilisi, Georgia',
  '10:00', '20:00', 30, 90, '{}',
  true,
  'საიტზე მითითებული ფასები საწყისი სადემონსტრაციო ფასებია და არ არის დადასტურებული. გთხოვთ, გადაამოწმოთ ყველა ფასი, მისამართი და სამუშაო საათები, ხოლო დაუდასტურებელი მომსახურებები დამალოთ ან წაშალოთ საიტის გაშვებამდე.'
) on conflict (id) do nothing;

insert into public.service_categories (name, slug, description, sort_order) values
  ('თმის მოვლა და ვარცხნილობა', 'hair',       'შეჭრა, დავარცხნა და სადღესასწაულო ვარცხნილობები.', 1),
  ('მაკიაჟი',                    'makeup',     'ყოველდღიური, საღამოს და საქორწილო იმიჯი.',          2),
  ('მანიკური და პედიკური',       'nails',      'მოვლა, გელ-ლაქი და ფრჩხილის დიზაინი.',               3),
  ('სილამაზე და ესთეტიკა',       'aesthetics', 'სახის მოვლისა და ესთეტიკური პროცედურები.',           4)
on conflict (slug) do nothing;

with c as (select id, slug from public.service_categories),
src(slug, name, description, duration, image, featured, ord, price) as (values
  ('hair', 'თმის შეჭრა', 'ინდივიდუალური ფორმა, რომელიც თქვენს სახის ნაკვთებსა და თმის ტექსტურას ერგება.', 60, '/images/hair-long-layers.jpg', true, 1, 40),
  ('hair', 'თმის დავარცხნა', 'მოცულობითი, გლუვი ან ტალღოვანი დავარცხნა ნებისმიერი დღისთვის.', 45, null, false, 2, 35),
  ('hair', 'საღამოს ვარცხნილობა', 'ელეგანტური აწეული ან ნახევრად აწეული ვარცხნილობა განსაკუთრებული საღამოსთვის.', 90, '/images/hero-updo.jpg', true, 3, 100),
  ('hair', 'თმის დაგრძელებული ვარცხნილობა', 'რთული ვარცხნილობა გრძელი თმისთვის — ქორწილის, ნიშნობისა და ღონისძიებისთვის.', 120, null, false, 4, 120),
  ('makeup', 'ყოველდღიური მაკიაჟი', 'მსუბუქი, ბუნებრივი იმიჯი, რომელიც თქვენს სილამაზეს ხაზს უსვამს.', 45, null, false, 1, 70),
  ('makeup', 'საღამოს მაკიაჟი', 'გამომსახველი, მდგრადი მაკიაჟი საღამოს ღონისძიებებისთვის.', 60, null, true, 2, 100),
  ('makeup', 'საქორწილო მაკიაჟი', 'საქორწილო იმიჯი, რომელიც მთელი დღე უნაკლოდ გამოიყურება.', 90, null, false, 3, 150),
  ('nails', 'კლასიკური მანიკური', 'ფრჩხილისა და კუტიკულის ფრთხილი მოვლა, ფორმის მიცემა.', 45, null, false, 1, 35),
  ('nails', 'გელ-ლაქი', 'მდგრადი, ბზინვარე საფარი ფართო ფერთა პალიტრით.', 60, '/images/nails-french.jpg', true, 2, 50),
  ('nails', 'პედიკური', 'ფეხის სრული მოვლა კომფორტულ, ჰიგიენურ გარემოში.', 60, null, false, 3, 55),
  ('nails', 'მანიკური + გელ-ლაქი', 'კლასიკური მანიკური და გელ-ლაქის საფარი ერთ ვიზიტში.', 75, '/images/nails-butterfly.jpg', false, 4, 65),
  ('aesthetics', 'სახის მოვლის პროცედურა', 'კანის ღრმა წმენდა და მოვლა ინდივიდუალური საჭიროების მიხედვით.', 60, null, true, 1, 80),
  ('aesthetics', 'დამატენიანებელი მოვლა', 'ინტენსიური დატენიანება კანის სიგლუვისა და ბზინვარებისთვის.', 60, null, false, 2, 90),
  ('aesthetics', 'ესთეტიკური მოვლის პროცედურა', 'კომპლექსური ესთეტიკური მოვლა კანის განახლებისთვის.', 75, null, false, 3, 100)
),
ins as (
  insert into public.services (category_id, name, description, duration_minutes, image_url, is_featured, sort_order)
  select c.id, s.name, s.description, s.duration, s.image, s.featured, s.ord
  from src s join c on c.slug = s.slug
  where not exists (select 1 from public.services)
  returning id, name
)
insert into public.pricing (service_id, price, currency, is_public, is_demo, sort_order)
select ins.id, src.price, 'GEL', true, true, 1
from ins join src on src.name = ins.name;

insert into public.gallery (category_id, title, description, image_url, is_featured, sort_order)
select c.id, g.title, g.description, g.url, g.featured, g.ord
from (values
  ('hair',  'საღამოს ვარცხნილობა', 'რბილი, ტექსტურირებული აწეული ვარცხნილობა.', '/images/hero-updo.jpg', true, 1),
  ('nails', 'ფრანგული მანიკური',   'ნატიფი ვარდისფერი ბაზა და თეთრი კიდე.',       '/images/nails-french.jpg', true, 2),
  ('hair',  'მრავალშრიანი შეჭრა',  'თბილი ბალაიაჟი და მსუბუქი ტალღები.',         '/images/hair-long-layers.jpg', false, 3),
  ('nails', 'ფრჩხილის ხელოვნება',  'ხელით მოხატული პეპლის ფრთის დიზაინი.',        '/images/nails-butterfly.jpg', true, 4)
) as g(slug, title, description, url, featured, ord)
join public.service_categories c on c.slug = g.slug
where not exists (select 1 from public.gallery);
