# სილამაზის ცენტრი T&L — ვებსაიტი + მართვის პანელი

A Georgian-language public website and admin dashboard for a beauty center.
Stack: React + TypeScript + Vite + Tailwind CSS + Framer Motion, with Supabase for PostgreSQL, Auth, Storage and Realtime.

- Public site: `/` (Hero, About, Services, Why T&L), `/services/<category>` (one page per service direction with its services and prices, e.g. `/services/hair`), `/gallery` (all photos, filter, lightbox), `/contact` (branches with maps, hours, contact form) and `/booking`. Prices appear only on the service and booking pages.
- Booking: on the service pages the visitor ticks any number of rows (service + price option, from any categories — each shows a green check; ticking again removes it). The choice is kept while moving between pages (for the browser session). A fixed „დაჯავშნა“ (Book Now) bar opens the booking modal on the same page (dark blurred overlay; closes with ×, Escape or a click outside), listing every chosen option. Inside, they choose **Online** (one request with all chosen services, saved to the database and confirmed by an admin) or **WhatsApp** (name, phone, date, time, then branch → WhatsApp opens with a ready-made message listing all services, to that branch's WhatsApp number). The general „ჩაწერა“ buttons (navbar, footer, home) open the same booking panel on `/booking`, where services can also be added or removed.
- Admin panel: `/admin`. Requires email and password; there is no public registration page.

All content comes from the database: services, prices, gallery, settings, appointments and messages.
When an admin saves a change, the public site updates immediately through Supabase Realtime. It also refetches when the browser tab regains focus.

---

## 0. Run it right now — no Supabase account needed

```bash
npm install
npm run local        # builds the site and starts it at http://localhost:3000
```

On the first start it creates the database in `data/` and an administrator. The login is printed in the terminal and saved to `data/admin-login.txt`.
Open <http://localhost:3000/admin> and sign in.

- `npm run local:start` starts it again without rebuilding. Everything you add (services, prices, photos, bookings) is kept in `data/`.
- `npm run local:admin -- you@example.ge YourPassword` creates another admin or resets a password.
- `$env:HOST="0.0.0.0"; npm run local:start` (PowerShell) opens it to phones on the same Wi-Fi at `http://<this-computer's-IP>:3000`.
- To start from scratch, stop the server and delete the `data/` folder.

This local mode uses the same database schema, security rules and validation as production. It runs on this computer only.
Bookings sent while the computer is off are not received, and admin changes appear on the public site within about 15 seconds instead of instantly.
**To put the site on the internet, follow steps 1–3 below** (Supabase + a static host). Content entered locally is not copied over automatically.

---

## 1. Set up Supabase (about 10 minutes)

1. Create a project at <https://supabase.com>. Choose region **Frankfurt (eu-central-1)**, the closest one to Tbilisi.
2. Open **SQL Editor**. Paste and run these files, in this order:
   1. `supabase/migrations/0001_schema.sql`: tables, constraints, RLS, storage bucket, RPCs and realtime.
   2. `supabase/migrations/0002_seed.sql`: initial content.
   3. `supabase/migrations/0003_official_pricing_branches.sql`: price types (fixed / range / from), the `branches` table, and the official T&L price list (91 services, 8 categories) and both branches. It replaces the demo services once and is safe to re-run.
   4. `0004_gallery_photos.sql` (19 salon photos in `public/images/gallery/`), `0005_price_corrections.sql` (ძაფები → 120 ₾; RF ლიფტინგი 120 ₾ confirmed for 5 sessions), `0006_service_photos.sql` (laser and cosmetology card photos), `0007_branch_maps.sql` (map and Google Maps link for both branches), `0008_branch_whatsapp.sql` (WhatsApp booking number per branch: ნაძალადევი 599 235 400, დიდი დიღომი 596 904 050), `0009_spelling_cholka.sql` (spelling „ჩოლკა“) and `0010_multi_service_appointments.sql` (several services in one booking request). 0007–0009 apply once; 0010 is safe to re-run.
   5. Then the later files in order, up to `0015_interior_photos.sql`: 12 photos of the salon interior (`public/images/interior/`, WebP) marked „ინტერიერი“. They have their own gallery filter (`/gallery?filter=interior`) and fill the home page section „ჩვენი ინტერიერი“ (Our Interior), below the services. Admins can mark or unmark any photo as interior in Gallery → edit.
3. Go to **Authentication → Sign In / Providers → Email** and turn **off** "Allow new users to sign up".
   Admins are created only by you (see step 3). Even if sign-ups stayed on, a new account would get no access: every permission check uses the `admins` table.
4. Go to **Project Settings → API** and copy the **Project URL** and the **anon public** key.

## 2. Run the website

```bash
cp .env.example .env        # then paste your URL and anon key into .env
npm install
npm run dev                 # http://localhost:5173  ·  admin: http://localhost:5173/admin
```

> ⚠️ Only the **anon** key belongs in `.env`. It is designed to be public, and Row Level Security protects the data.
> **Never** put the `service_role` key in this project or in any frontend code.

### Deploy

The repository is `github.com/nikajw92j-tech/silamazis-centri-tl` (private) and is connected to the Vercel project `silamazis-centri-tl`: every push to `main` deploys to production automatically, and other branches get preview URLs. Database migrations are not run by Vercel — apply new files in `supabase/migrations/` to Supabase yourself.

`npm run build` produces a static `dist/` folder. You can host it on Vercel, Netlify, Cloudflare Pages or similar.
Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as environment variables in the hosting dashboard.
SPA routing for `/admin` is already configured (`vercel.json`, `public/_redirects`).

## 3. Create the first administrator

1. Supabase Dashboard → **Authentication → Users → Add user → Create new user**.
   Enter the owner's email and a strong password, and tick **Auto Confirm User**.
2. **SQL Editor**: open `supabase/create_first_admin.sql`, replace `owner@example.com` with that email, and run it:

   ```sql
   insert into public.admins (id, email, full_name)
   select u.id, u.email, 'ადმინისტრატორი'
   from auth.users u
   where lower(u.email) = lower('owner@example.com')
   on conflict (id) do nothing;
   ```
3. Sign in at `/admin`. Repeat these steps for each additional admin.
   To revoke access: `delete from public.admins where email = '…';`

Passwords are hashed and sessions are managed by Supabase Auth (bcrypt, JWT with refresh tokens).
To reset a password: **Authentication → Users → … → Send password recovery**, or set a new one there.

---

## Prices and branches

Migration `0003` loads the official price list (kept verbatim in `scripts/official-price-list.txt`; `npm run test:db` checks the database against it line by line).

- **Price types** (`pricing.price_type`): `fixed` → „25 ₾“, `range` → „30–35 ₾“ (`price` = min, `price_max` = max), `from` → „70 ₾-დან“. Change the type at any time in **ფასების მართვა** or in the service editor. Promo prices apply only to fixed prices.
- **Flagged for review** (`pricing.needs_review` + `review_note`): values that were entered exactly as supplied but look ambiguous. They show a banner in **ფასების მართვა**; switch off „გადასამოწმებელი“ once checked.
- **Branches** (**ფილიალები**): name, address, any number of phone numbers, WhatsApp number for WhatsApp booking (empty = the branch is not offered there), Google Maps link and embed. The embed accepts Google's „Embed a map“ link (`https://www.google.com/maps/embed?pb=…`) or a simple `https://maps.google.com/maps?q=<lat>,<lng>&z=16&output=embed` link. Without a map the site shows a „რუკა მალე დაემატება“ placeholder. Text in brackets in a phone number, e.g. „(1)“, is shown but not dialled.
- **Still to check:** opening hours in **Website settings** are the original placeholder values. Replace or add photos in **Gallery**.

---

## What is included

| Area | Features |
|---|---|
| **Dashboard** | Stat cards (total/active services, appointment requests, new/confirmed, unread messages); chart of requests over the last 14 days; status breakdown; latest requests; demo-price notice |
| **Services** | Add / edit / delete; name, description, duration, category, image upload with preview; price + promo price; active and featured toggles; up/down reordering; category manager (add, rename, describe, hide, reorder, delete) |
| **Pricing** | Every price editable inline; price type fixed / range / from; several prices per service (e.g. "long hair"); promo price and discount on/off; public/hidden; demo/confirmed; review flag with note; currency GEL ₾; batch save with an unsaved-changes bar; filters (review / demo / promo / hidden) |
| **Branches** | Add / edit / delete / hide / reorder branches; name, address, multiple phone numbers (tel: links), Google Maps link and embed |
| **Gallery** | Multi-file upload (button or drag & drop); replace image; title, description, category; featured; show/hide; reorder; delete (the storage file is deleted too) |
| **Appointments** | Status tabs with counts (ახალი / დადასტურებული / უარყოფილი / დასრულებული); search by name or phone; date range filter; details view with an internal note; confirm / reject / complete / reopen / delete; "slot already taken" warning |
| **Messages** | Inbox with read/unread status, search, unread filter, mark read/unread, delete |
| **Settings** | Business name, founding year, hero title/subtitle/image, About text and image, phone, email, address, map, opening hours, social links, booking hours, slot interval, how far ahead bookings are allowed, closed weekdays, demo notice |

### Security model

- **RLS on every table.** Anonymous visitors can read only active services and categories, public prices of active services, visible gallery photos and the settings.
- Visitors **cannot** read appointments, messages or admins, and cannot write anything directly.
- Public forms go through `SECURITY DEFINER` RPCs that validate on the server:
  - `submit_appointment` checks name, phone format, that the service is active, a future date within the booking window, opening hours, closed days and the slot being free, and applies a rate limit (3 open requests per phone per 24 h).
  - `submit_contact_message` validates the fields and applies a rate limit.
- **Double booking is impossible.** A partial unique index allows only one `confirmed`/`completed` appointment per date and time:
  `appointments_one_confirmed_per_slot`.
  Until an admin confirms one, several *requests* for the same slot may coexist.
- **Storage:** the `media` bucket is publicly readable, and only admins can upload, replace or delete.
  The server enforces a 5 MB limit and JPG/PNG/WEBP/AVIF only; the client checks the same rules first.
- Admin checks use `public.is_admin()` in the database. The frontend never decides who is an admin.

### Database tables

`admins`, `service_categories`, `services`, `pricing` (→ services, cascade), `branches`, `gallery` (→ categories), `appointments` (→ services, with a "category — service" name snapshot and, from 0010, every requested service + option in `service_items`), `contact_messages`, `website_settings` (single row), `app_migrations` (internal).

---

## Tests

```bash
npm run test:db   # 90 checks: migrations, RLS (anon / non-admin / admin), validation RPCs, double-booking guard, rate limits
npm run test:ui   # 214 checks: builds the app and drives it in headless Chrome against the real schema
npm run test:local # 29 checks against the running local server, with the real supabase-js client and a browser
```

`test:ui` runs the real migrations in PGlite (Postgres in WebAssembly) behind a small Supabase API emulator.
It exercises booking, the contact form, login and logout, every admin page, uploads, double-booking and mobile layouts, and saves screenshots to `scripts/out/`.
It needs Google Chrome or Microsoft Edge installed.
