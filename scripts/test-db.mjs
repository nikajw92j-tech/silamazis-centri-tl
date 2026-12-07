// Runs the real migrations inside PGlite (Postgres compiled to WASM) with
// minimal stubs of Supabase's auth/storage schemas, then exercises RLS,
// validation RPCs and the double-booking guard.
import { PGlite } from '@electric-sql/pglite';
import { existsSync, readFileSync } from 'node:fs';

const db = new PGlite();
let passed = 0, failed = 0;
const ok = (name) => { passed++; console.log('  ✓', name); };
const bad = (name, e) => { failed++; console.log('  ✗', name, '\n     ', e?.message ?? e); };

async function expectOk(name, fn) { try { await fn(); ok(name); } catch (e) { bad(name, e); } }
async function expectFail(name, fn, match) {
  try { await fn(); bad(name, 'expected failure but succeeded'); }
  catch (e) { if (!match || String(e.message).match(match)) ok(name + '  →  ' + e.message.split('\n')[0]); else bad(name, e); }
}

const ADMIN = '11111111-1111-1111-1111-111111111111';
const USER = '22222222-2222-2222-2222-222222222222';

// --- Supabase platform stubs -------------------------------------------------
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public bool,
    file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant all on storage.objects to anon, authenticated;
  create publication supabase_realtime;
  grant usage on schema public to anon, authenticated;
  insert into auth.users values ('${ADMIN}', 'owner@example.com'), ('${USER}', 'random@example.com');
`);

console.log('\nMigrations');
for (const f of ['0001_schema.sql', '0002_seed.sql']) {
  await expectOk(f, () => db.exec(readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8')));
}
await expectOk('create_first_admin.sql', () => db.exec(readFileSync(new URL('../supabase/create_first_admin.sql', import.meta.url), 'utf8')));
await expectOk('re-running migrations is idempotent', async () => {
  for (const f of ['0001_schema.sql', '0002_seed.sql'])
    await db.exec(readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8'));
  const { rows } = await db.query('select count(*)::int n from public.services');
  if (rows[0].n !== 14) throw new Error('expected 14 services, got ' + rows[0].n);
});

const as = async (role, sub, sql, params) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${sub ?? ''}', false); set role ${role};`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role;'); }
};
const anon = (sql, p) => as('anon', null, sql, p);
const admin = (sql, p) => as('authenticated', ADMIN, sql, p);
const user = (sql, p) => as('authenticated', USER, sql, p);

console.log('\nSeed data');
await expectOk('14 services, 14 demo prices, 4 categories, 4 gallery images', async () => {
  const { rows } = await db.query(`select (select count(*) from services)::int s, (select count(*) from pricing where is_demo)::int p,
    (select count(*) from service_categories)::int c, (select count(*) from gallery)::int g`);
  const r = rows[0];
  if (r.s !== 14 || r.p !== 14 || r.c !== 4 || r.g !== 4) throw new Error(JSON.stringify(r));
});
await expectOk('first admin row created from auth.users', async () => {
  const { rows } = await db.query('select id from admins');
  if (rows.length !== 1 || rows[0].id !== ADMIN) throw new Error(JSON.stringify(rows));
});

console.log('\nRLS — public visitor (anon)');
await db.exec(`update services set is_active = false where name = 'პედიკური';
               update gallery set is_visible = false where title = 'ფრჩხილის ხელოვნება';
               update pricing set is_public = false where service_id = (select id from services where name = 'თმის შეჭრა');`);
await expectOk('sees only active services (13)', async () => {
  const { rows } = await anon('select count(*)::int n from services'); if (rows[0].n !== 13) throw new Error(rows[0].n);
});
await expectOk('sees only public prices of active services (12)', async () => {
  const { rows } = await anon('select count(*)::int n from pricing'); if (rows[0].n !== 12) throw new Error(rows[0].n);
});
await expectOk('sees only visible gallery items (3)', async () => {
  const { rows } = await anon('select count(*)::int n from gallery'); if (rows[0].n !== 3) throw new Error(rows[0].n);
});
await expectOk('can read website settings', async () => {
  const { rows } = await anon('select business_name from website_settings'); if (!rows[0]) throw new Error('none');
});
await expectFail('cannot read appointments', () => anon('select * from appointments'), /permission denied/);
await expectFail('cannot read contact messages', () => anon('select * from contact_messages'), /permission denied/);
await expectFail('cannot read admins', () => anon('select * from admins'), /permission denied/);
await expectFail('cannot update prices', () => anon('update pricing set price = 1'), /permission denied/);
await expectFail('cannot insert appointments directly', () =>
  anon(`insert into appointments (customer_name, phone, preferred_date, preferred_time) values ('X Y','555123456',current_date+1,'12:00')`), /permission denied/);

console.log('\nRLS — signed-in NON-admin user');
await expectOk('update of prices affects 0 rows', async () => {
  const r = await user('update pricing set price = 1'); if (r.affectedRows !== 0) throw new Error(r.affectedRows);
});
await expectOk('sees no appointments / messages', async () => {
  const a = await user('select count(*)::int n from appointments'); const m = await user('select count(*)::int n from contact_messages');
  if (a.rows[0].n || m.rows[0].n) throw new Error('leak');
});
await expectFail('cannot add self to admins', () => user(`insert into admins (id, email) values ('${USER}', 'x')`), /permission denied/);
await expectFail('cannot reorder items', () => user(`select reorder_items('services', array[]::uuid[])`), /წვდომა/);
await expectFail('cannot upload to storage', () => user(`insert into storage.objects (bucket_id, name) values ('media','x.jpg')`), /row-level security/);

console.log('\nRLS — admin');
await expectOk('sees all 14 services incl. inactive', async () => {
  const { rows } = await admin('select count(*)::int n from services'); if (rows[0].n !== 14) throw new Error(rows[0].n);
});
await expectOk('can edit price & set promo', async () => {
  const r = await admin(`update pricing set price = 45, promo_price = 39, discount_enabled = true, is_demo = false
                         where service_id = (select id from services where name = 'თმის შეჭრა')`);
  if (r.affectedRows !== 1) throw new Error(r.affectedRows);
});
await expectFail('promo price must be lower than price', () =>
  admin(`update pricing set promo_price = 999 where service_id = (select id from services where name = 'გელ-ლაქი')`), /pricing_promo_lower/);
await expectFail('discount requires a promo price', () =>
  admin(`update pricing set discount_enabled = true, promo_price = null where service_id = (select id from services where name = 'გელ-ლაქი')`), /pricing_discount_needs_promo/);
await expectFail('only GEL currency allowed', () => admin(`update pricing set currency = 'USD'`), /check constraint/);
await expectOk('can add / delete a service (pricing cascades)', async () => {
  const { rows } = await admin(`insert into services (name) values ('ტესტი') returning id`);
  await admin(`insert into pricing (service_id, price) values ($1, 10)`, [rows[0].id]);
  await admin(`delete from services where id = $1`, [rows[0].id]);
  const left = await db.query('select count(*)::int n from pricing where service_id = $1', [rows[0].id]);
  if (left.rows[0].n !== 0) throw new Error('orphan pricing');
});
await expectOk('can reorder services', async () => {
  const { rows } = await admin(`select id from services order by sort_order desc`);
  await admin(`select reorder_items('services', $1::uuid[])`, [rows.map(r => r.id)]);
});
await expectOk('can upload to storage', () => admin(`insert into storage.objects (bucket_id, name) values ('media','gallery/a.jpg')`));
await expectOk('can update settings', () => admin(`update website_settings set phone = '+995 555 00 00 00'`));
await expectFail('settings rejects non-http social links', () => admin(`update website_settings set facebook_url = 'javascript:alert(1)'`), /check constraint/);

console.log('\nAppointment requests (submit_appointment RPC as anon)');
const svc = (await db.query(`select id from services where name = 'საღამოს მაკიაჟი'`)).rows[0].id;
const inactive = (await db.query(`select id from services where name = 'პედიკური'`)).rows[0].id;
const call = (name, phone, sid, date, time, msg = null) =>
  anon(`select submit_appointment($1,$2,$3,$4::date,$5::time,$6) id`, [name, phone, sid, date, time, msg]);
let apptId;
await expectOk('valid request accepted with status "new"', async () => {
  const { rows } = await call('ნინო ბერიძე', '+995 555 12 34 56', svc, 'tomorrow', '12:00', 'გამარჯობა');
  apptId = rows[0].id;
  const st = (await db.query('select status, service_name from appointments where id = $1', [apptId])).rows[0];
  if (st.status !== 'new' || st.service_name !== 'საღამოს მაკიაჟი') throw new Error(JSON.stringify(st));
});
await expectFail('rejects empty name', () => call(' ', '555123456', svc, 'tomorrow', '12:00'), /სახელი/);
await expectFail('rejects bad phone', () => call('ნინო', 'call me', svc, 'tomorrow', '12:00'), /ტელეფონ/);
await expectFail('rejects past date', () => call('ნინო', '555123456', svc, 'yesterday', '12:00'), /მომავალი/);
await expectFail('rejects time outside hours', () => call('ნინო', '555123456', svc, 'tomorrow', '23:00'), /სამუშაო/);
await expectFail('rejects inactive service', () => call('ნინო', '555123456', inactive, 'tomorrow', '12:00'), /ხელმისაწვდომი/);
await expectFail('rejects date too far ahead', () => call('ნინო', '555123456', svc, '2099-01-01', '12:00'), /ჯერ არ/);

console.log('\nDouble-booking guard');
const second = (await call('ანა', '599000111', svc, 'tomorrow', '12:00')).rows[0].id;
await expectOk('two pending requests for the same slot are allowed', () => Promise.resolve());
await expectOk('admin confirms the first', () => admin(`update appointments set status = 'confirmed' where id = $1`, [apptId]));
await expectFail('confirming the second for the same slot is blocked', () =>
  admin(`update appointments set status = 'confirmed' where id = $1`, [second]), /appointments_one_confirmed_per_slot/);
await expectFail('new public request for a confirmed slot is refused', () => call('გიორგი', '577000222', svc, 'tomorrow', '12:00'), /დაკავებულია/);
await expectOk('get_booked_slots returns the slot, without personal data', async () => {
  const { rows, fields } = await anon(`select * from get_booked_slots(current_date + 1)`);
  if (rows.length !== 1 || fields.length !== 1) throw new Error(JSON.stringify(rows));
});
await expectOk('rejecting & completing work', async () => {
  await admin(`update appointments set status = 'rejected' where id = $1`, [second]);
  await admin(`update appointments set status = 'completed' where id = $1`, [apptId]);
});
await expectOk('rate limit: 4th open request from same phone in 24h refused', async () => {
  for (const t of ['13:00', '14:00', '15:00']) await call('ლიკა', '511111111', svc, 'tomorrow', t);
  try { await call('ლიკა', '511111111', svc, 'tomorrow', '16:00'); throw new Error('not limited'); }
  catch (e) { if (!/რამდენიმე/.test(e.message)) throw e; }
});

console.log('\nContact messages (submit_contact_message RPC as anon)');
await expectOk('valid message accepted', () => anon(`select submit_contact_message('თამარი','555 11 22 33',null,'კითხვა','გამარჯობა, როდის ხართ ღია?')`));
await expectFail('requires phone or email', () => anon(`select submit_contact_message('თამარი',null,null,null,'ტექსტი')`), /ტელეფონი ან/);
await expectFail('rejects invalid email', () => anon(`select submit_contact_message('თამარი',null,'nope',null,'ტექსტი')`), /ელ. ფოსტ/);
await expectOk('admin can mark read & delete', async () => {
  const r = await admin(`update contact_messages set is_read = true`); if (r.affectedRows !== 1) throw new Error(r.affectedRows);
  await admin(`delete from contact_messages`);
});

// =====================================================================
// 0003 — official price list, price types, branches
// =====================================================================
console.log('\n0003 — official price list & branches');
const M3 = () => db.exec(readFileSync(new URL('../supabase/migrations/0003_official_pricing_branches.sql', import.meta.url), 'utf8'));
const apptCountBefore = (await db.query('select count(*)::int n from appointments')).rows[0].n;
await expectOk('0003_official_pricing_branches.sql', M3);

const fmt = (r) => {
  const n = (v) => String(Number(v));
  if (r.price_type === 'range') return `${n(r.price)}–${n(r.price_max)} ₾`;
  if (r.price_type === 'from') return `${n(r.price)} ₾-დან`;
  return `${n(r.price)} ₾`;
};
const official = [];
{
  let cat = null;
  for (const line of readFileSync(new URL('./official-price-list.txt', import.meta.url), 'utf8').split(/\r?\n/)) {
    if (line.startsWith('## ')) cat = line.slice(3).trim();
    const m = line.match(/^(\d+)\. (.+) — (.+)$/);
    if (m) official.push({ cat, ord: Number(m[1]), name: m[2].trim(), price: m[3].trim() });
  }
}
const dbRows = (await db.query(`
  select c.name cat, c.sort_order cat_order, s.name, s.sort_order, s.is_active, p.price, p.price_type, p.price_max,
         p.currency, p.is_public, p.is_demo, p.promo_price, p.discount_enabled
  from services s join service_categories c on c.id = s.category_id join pricing p on p.service_id = s.id
  order by s.sort_order`)).rows;

await expectOk(`all ${official.length} official services exist with the exact price`, async () => {
  if (official.length !== 91) throw new Error('price list parse: ' + official.length);
  const problems = [];
  for (const o of official) {
    const hit = dbRows.filter((r) => r.cat === o.cat && r.name === o.name);
    if (hit.length !== 1) { problems.push(`${o.cat} / ${o.name}: ${hit.length} rows`); continue; }
    if (fmt(hit[0]) !== o.price) problems.push(`${o.cat} / ${o.name}: ${fmt(hit[0])} ≠ ${o.price}`);
  }
  if (problems.length) throw new Error(problems.join('; '));
});
await expectOk('no other services or prices remain (no demo data)', async () => {
  const n = (await db.query('select (select count(*) from services)::int s, (select count(*) from pricing)::int p, (select count(*) from pricing where is_demo)::int d')).rows[0];
  if (n.s !== 91 || n.p !== 91 || n.d !== 0) throw new Error(JSON.stringify(n));
  for (const old of ['თმის დავარცხნა', 'ყოველდღიური მაკიაჟი', 'საქორწილო მაკიაჟი', 'გელ-ლაქი', 'დამატენიანებელი მოვლა', 'სახის მოვლის პროცედურა'])
    if (dbRows.some((r) => r.name === old)) throw new Error('demo service left: ' + old);
});
await expectOk('8 categories in the official order; services ordered as in the list', async () => {
  const cats = (await db.query('select name from service_categories where is_active order by sort_order')).rows.map((r) => r.name);
  const expected = [...new Set(official.map((o) => o.cat))];
  if (JSON.stringify(cats) !== JSON.stringify(expected)) throw new Error(cats.join(', '));
  for (const c of expected) {
    const a = dbRows.filter((r) => r.cat === c).map((r) => r.name);
    const b = official.filter((o) => o.cat === c).map((o) => o.name);
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(c);
  }
});
await expectOk('all prices: GEL, numeric, public, active, confirmed, no promos', async () => {
  const bad = dbRows.filter((r) => r.currency !== 'GEL' || !r.is_public || !r.is_active || r.is_demo || r.promo_price !== null || r.discount_enabled);
  if (bad.length) throw new Error(bad.map((r) => r.name).join(', '));
  const types = (await db.query(`select data_type from information_schema.columns where table_name = 'pricing' and column_name in ('price','price_max')`)).rows;
  if (!types.every((t) => t.data_type === 'numeric')) throw new Error(JSON.stringify(types));
});
await expectOk('ambiguous values flagged for admin review, values unchanged', async () => {
  const { rows } = await db.query(`select s.name from pricing p join services s on s.id = p.service_id where p.needs_review order by s.sort_order`);
  const names = rows.map((r) => r.name).join(' | ');
  if (names !== 'წამწამების დაგრძელება (კლასიკური) | წამწამების დაგრძელება') throw new Error(names);
});
await expectOk('demo notice switched off; legacy placeholder address cleared', async () => {
  const s = (await db.query('select show_demo_notice, phone, address, map_query from website_settings')).rows[0];
  if (s.show_demo_notice || s.phone || s.address || s.map_query) throw new Error(JSON.stringify(s));
});
await expectOk('existing admins & appointments preserved', async () => {
  if ((await db.query('select count(*)::int n from admins')).rows[0].n !== 1) throw new Error('admins');
  if ((await db.query('select count(*)::int n from appointments')).rows[0].n !== apptCountBefore) throw new Error('appointments');
});

await expectOk('price type constraints: range needs max > min', async () => {
  const sid = (await db.query(`select id from services where name = 'წვერი'`)).rows[0].id;
  for (const [sql, re] of [
    [`update pricing set price_type = 'range' where service_id = $1`, /pricing_range_max/],
    [`update pricing set price_type = 'range', price_max = 5 where service_id = $1`, /pricing_range_max/],
    [`update pricing set price_type = 'from', price_max = 50 where service_id = $1`, /pricing_range_max/],
    [`update pricing set price_type = 'range', price_max = 20, promo_price = 5 where service_id = $1`, /pricing_promo_fixed_only/],
    [`update pricing set price_type = 'other' where service_id = $1`, /pricing_price_type_valid/],
  ]) {
    try { await admin(sql, [sid]); throw new Error('accepted: ' + sql); } catch (e) { if (!re.test(e.message)) throw e; }
  }
  await admin(`update pricing set price_type = 'range', price_max = 20 where service_id = $1`, [sid]);
  await admin(`update pricing set price_type = 'from', price_max = null where service_id = $1`, [sid]);
  await admin(`update pricing set price_type = 'fixed' where service_id = $1`, [sid]);
});

await expectOk('branches: 2 seeded with official addresses & phones', async () => {
  const { rows } = await anon('select name, address, phones from branches order by sort_order');
  const want = [
    { name: 'T&L — ნაძალადევის ფილიალი', address: 'თბილისი, ც. დადიანის გამზირი 105', phones: ['032 269 40 50 (1)', '599 235 400'] },
    { name: 'T&L — დიდი დიღმის ფილიალი', address: 'თბილისი, პეტრე იბერის ქუჩა 4', phones: ['032 269 40 50 (2)', '596 904 050'] },
  ];
  if (JSON.stringify(rows) !== JSON.stringify(want)) throw new Error(JSON.stringify(rows));
  const maps = (await db.query('select count(*)::int n from branches where map_url is not null or map_embed_url is not null')).rows[0].n;
  if (maps !== 0) throw new Error('map locations must not be invented');
});
await expectFail('anon cannot modify branches', () => anon(`update branches set name = 'x'`), /permission denied/);
await expectOk('non-admin update of branches affects 0 rows', async () => {
  const r = await user(`update branches set name = 'x'`); if (r.affectedRows !== 0) throw new Error(r.affectedRows);
});
await expectOk('admin can edit branch, add/remove phones, reorder', async () => {
  await admin(`update branches set phones = array_append(phones, '+995 555 00 00 00') where sort_order = 1`);
  await admin(`update branches set phones = array_remove(phones, '+995 555 00 00 00') where sort_order = 1`);
  const ids = (await admin('select id from branches order by sort_order desc')).rows.map((r) => r.id);
  await admin(`select reorder_items('branches', $1::uuid[])`, [ids]);
  await admin(`select reorder_items('branches', $1::uuid[])`, [[...ids].reverse()]);
});
await expectFail('branch phones reject letters', () => admin(`update branches set phones = array['call me']`), /check constraint/);
await expectFail('branch map embed must be a Google Maps embed URL', () =>
  admin(`update branches set map_embed_url = 'https://evil.example/x'`), /check constraint/);
await expectOk('hidden branch is invisible to visitors', async () => {
  await admin(`update branches set is_active = false where sort_order = 2`);
  const n = (await anon('select count(*)::int n from branches')).rows[0].n;
  await admin(`update branches set is_active = true where sort_order = 2`);
  if (n !== 1) throw new Error(String(n));
});
await expectOk('appointment snapshot includes the category (duplicate names)', async () => {
  const sid = (await db.query(`select s.id from services s join service_categories c on c.id = s.category_id where c.slug = 'laser-epilation' and s.name = 'სახე'`)).rows[0].id;
  const { rows } = await call('მარიამი', '577123123', sid, 'tomorrow', '17:00');
  const n = (await db.query('select service_name from appointments where id = $1', [rows[0].id])).rows[0].service_name;
  if (n !== 'ლაზერული ეპილაცია — სახე') throw new Error(n);
});
await expectOk('re-running all migrations keeps admin edits (0003 applies once)', async () => {
  await admin(`update pricing set price = 16 where service_id = (select id from services where name = 'მამაკაცის თმის შეჭრა')`);
  for (const f of ['0001_schema.sql', '0002_seed.sql', '0003_official_pricing_branches.sql', '0005_price_corrections.sql', '0006_service_photos.sql', '0007_branch_maps.sql', '0008_branch_whatsapp.sql', '0009_spelling_cholka.sql', '0010_multi_service_appointments.sql'])
    await db.exec(readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8'));
  const r = (await db.query(`select (select count(*) from services)::int s, (select count(*) from branches)::int b,
    (select p.price from pricing p join services s on s.id = p.service_id where s.name = 'მამაკაცის თმის შეჭრა') price`)).rows[0];
  if (r.s !== 91 || r.b !== 2 || Number(r.price) !== 16) throw new Error(JSON.stringify(r));
});
console.log('\n0004 — gallery photos');
await expectOk('0004_gallery_photos.sql adds 19 visible photos once', async () => {
  const before = (await db.query('select count(*)::int n from gallery')).rows[0].n;
  for (let k = 0; k < 2; k++) await db.exec(readFileSync(new URL('../supabase/migrations/0004_gallery_photos.sql', import.meta.url), 'utf8'));
  const r = (await db.query(`select count(*)::int n, count(*) filter (where image_url like '/images/gallery/tl-%' and is_visible and category_id is not null)::int ok from gallery`)).rows[0];
  if (r.n !== before + 19 || r.ok !== 19) throw new Error(JSON.stringify({ before, ...r }));
  const files = (await db.query(`select image_url from gallery where image_url like '/images/gallery/%'`)).rows;
  for (const f of files) readFileSync(new URL('../public' + f.image_url, import.meta.url));
});
await expectOk('0006: laser & cosmetology cards get a photo that exists on disk', async () => {
  const { rows } = await db.query(`select c.slug, s.name, s.image_url from services s join service_categories c on c.id = s.category_id where s.image_url like '/images/services/%' order by s.sort_order`);
  if (rows.length !== 3) throw new Error(JSON.stringify(rows));
  for (const r of rows) readFileSync(new URL('../public' + r.image_url, import.meta.url));
});
console.log('\n0007 — branch maps');
const M7 = () => db.exec(readFileSync(new URL('../supabase/migrations/0007_branch_maps.sql', import.meta.url), 'utf8'));
await expectOk('0007: both branches get their map embed and Google Maps link', async () => {
  const { rows } = await anon('select map_embed_url, map_url from branches order by sort_order');
  const want = [
    { map_embed_url: 'https://maps.google.com/maps?q=41.7297594,44.7984403&z=16&output=embed', map_url: 'https://www.google.com/maps/search/?api=1&query=41.7297594,44.7984403' },
    { map_embed_url: 'https://maps.google.com/maps?q=41.7891265,44.7549889&z=16&output=embed', map_url: 'https://www.google.com/maps/search/?api=1&query=41.7891265,44.7549889' },
  ];
  if (JSON.stringify(rows) !== JSON.stringify(want)) throw new Error(JSON.stringify(rows));
});
await expectOk('0007 applies once (a map removed in the admin panel stays removed)', async () => {
  const keep = (await db.query('select map_embed_url from branches where sort_order = 2')).rows[0].map_embed_url;
  await admin('update branches set map_embed_url = null where sort_order = 2');
  await M7(); await M7();
  const v = (await db.query('select map_embed_url from branches where sort_order = 2')).rows[0].map_embed_url;
  await admin('update branches set map_embed_url = $1 where sort_order = 2', [keep]);
  if (v !== null) throw new Error(v);
});
await expectOk('map embed accepts "Embed a map" and …&output=embed links', async () => {
  const keep = (await db.query('select map_embed_url from branches where sort_order = 1')).rows[0].map_embed_url;
  for (const u of ['https://www.google.com/maps/embed?pb=!1m18!1m12', 'https://www.google.ge/maps?q=41.7,44.8&output=embed', 'https://maps.google.com/maps?output=embed&q=x'])
    await admin('update branches set map_embed_url = $1 where sort_order = 1', [u]);
  await admin('update branches set map_embed_url = $1 where sort_order = 1', [keep]);
});
for (const [label, u] of [
  ['look-alike host', 'https://maps.google.com.evil.example/maps?q=1&output=embed'],
  ['plain (non-embed) maps link', 'https://maps.google.com/maps?q=41.7297594,44.7984403'],
  ['http://', 'http://maps.google.com/maps?q=1&output=embed'],
]) await expectFail(`map embed rejects ${label}`, () => admin('update branches set map_embed_url = $1 where sort_order = 1', [u]), /check constraint/);

console.log('\n0008 — branch WhatsApp numbers');
const M8 = () => db.exec(readFileSync(new URL('../supabase/migrations/0008_branch_whatsapp.sql', import.meta.url), 'utf8'));
await expectOk('0008: both branches get their confirmed WhatsApp number (visible to visitors)', async () => {
  const { rows } = await anon('select whatsapp from branches order by sort_order');
  if (rows.map((r) => r.whatsapp).join() !== '599 235 400,596 904 050') throw new Error(JSON.stringify(rows));
});
await expectOk('0008 applies once (a number removed in the admin panel stays removed)', async () => {
  await admin('update branches set whatsapp = null where sort_order = 2');
  await M8(); await M8();
  const v = (await db.query('select whatsapp from branches where sort_order = 2')).rows[0].whatsapp;
  await admin(`update branches set whatsapp = '596 904 050' where sort_order = 2`);
  if (v !== null) throw new Error(v);
});
await expectOk('WhatsApp number accepts local and international formats', async () => {
  for (const v of ['+995 599 235 400', '(599) 23-54-00', '995599235400']) await admin('update branches set whatsapp = $1 where sort_order = 1', [v]);
  await admin(`update branches set whatsapp = '599 235 400' where sort_order = 1`);
});
for (const [label, v] of [['letters', 'call me'], ['too short', '12345'], ['too long', '1234567890123456']])
  await expectFail(`WhatsApp number rejects ${label}`, () => admin('update branches set whatsapp = $1 where sort_order = 1', [v]), /check constraint/);

console.log('\n0009 — spelling „ჩოლკა“');
const spelling = async () => {
  const r = (await db.query(`select (select count(*) from services where name = 'წინამოს (ჩოლკის) შეჭრა')::int ok,
    (select count(*) from services where name like '%ცოლკ%')::int bad`)).rows[0];
  if (r.ok !== 1 || r.bad !== 0) throw new Error(JSON.stringify(r));
};
await expectOk('the price list spells „წინამოს (ჩოლკის) შეჭრა“, nothing says „ცოლკ“', spelling);
await expectOk('0009 corrects a database that still has „ცოლკა“', async () => {
  await db.exec(`update services set name = 'წინამოს (ცოლკის) შეჭრა' where name = 'წინამოს (ჩოლკის) შეჭრა';
                 delete from app_migrations where id = '0009_spelling_cholka';`);
  await db.exec(readFileSync(new URL('../supabase/migrations/0009_spelling_cholka.sql', import.meta.url), 'utf8'));
  await spelling();
});

console.log('\n0010 — several services in one request');
const book = (name, phone, sid, items, msg = null) =>
  anon(`select submit_appointment($1,$2,$3,'tomorrow'::date,'16:00'::time,$4,$5::jsonb) id`, [name, phone, sid, msg, items === null ? null : JSON.stringify(items)]);
const svcPrice = async (name) => (await db.query(`select s.id sid, p.id pid from services s join pricing p on p.service_id = s.id where s.name = $1 order by p.sort_order limit 1`, [name])).rows[0];
const hair = await svcPrice('ქალის თმის შეჭრა');
const nails = await svcPrice('მანიკური გელ-ლაქით');
const apptOf = async (id) => (await db.query('select service_id, service_name, service_items, message from appointments where id = $1', [id])).rows[0];
await expectOk('one request books several services from different categories (duplicates once)', async () => {
  const items = [{ service_id: hair.sid, price_id: hair.pid }, { service_id: nails.sid, price_id: nails.pid }, { service_id: hair.sid, price_id: hair.pid }];
  const a = await apptOf((await book('მრავალი მომსახურება', '+995 555 70 00 01', hair.sid, items, 'გამარჯობა')).rows[0].id);
  if (a.service_name !== 'თმის მომსახურება — ქალის თმის შეჭრა; ფრჩხილის მომსახურება — მანიკური გელ-ლაქით'
    || a.service_items.length !== 2 || a.service_items[1].price_id !== nails.pid || a.service_id !== hair.sid || a.message !== 'გამარჯობა') throw new Error(JSON.stringify(a));
});
await expectOk('the chosen price option is named in the request', async () => {
  const v = (await db.query(`insert into pricing (service_id, label, price, price_type, currency, is_public, is_demo, sort_order)
    values ($1, 'გრძელი ფრჩხილი', 40, 'fixed', 'GEL', true, false, 2) returning id`, [nails.sid])).rows[0].id;
  try {
    const a = await apptOf((await book('ვარიანტი', '+995 555 70 00 02', nails.sid, [{ service_id: nails.sid, price_id: v }, { service_id: nails.sid, price_id: nails.pid }])).rows[0].id);
    if (a.service_name !== 'ფრჩხილის მომსახურება — მანიკური გელ-ლაქით · გრძელი ფრჩხილი; ფრჩხილის მომსახურება — მანიკური გელ-ლაქით · ძირითადი') throw new Error(a.service_name);
  } finally {
    await db.query('delete from pricing where id = $1', [v]);
  }
});
await expectOk('without p_items it books p_service_id as before', async () => {
  const a = await apptOf((await book('ერთი მომსახურება', '+995 555 70 00 03', nails.sid, null)).rows[0].id);
  if (a.service_name !== 'ფრჩხილის მომსახურება — მანიკური გელ-ლაქით' || a.service_items.length !== 1) throw new Error(JSON.stringify(a));
});
await expectFail('rejects a price option of another service', () => book('ცუდი', '+995 555 70 00 04', hair.sid, [{ service_id: hair.sid, price_id: nails.pid }]), /ხელმისაწვდომი/);
await expectFail('rejects an inactive service in the list', () => book('ცუდი', '+995 555 70 00 05', hair.sid, [{ service_id: hair.sid }, { service_id: inactive }]), /ხელმისაწვდომი/);
await expectFail('rejects more than 20 services', () => book('ცუდი', '+995 555 70 00 06', hair.sid, Array.from({ length: 21 }, () => ({ service_id: hair.sid }))), /მაქსიმუმ 20/);
await expectFail('anon still cannot write appointments directly', () => anon(`insert into appointments (customer_name, phone, preferred_date, preferred_time, service_items) values ('x y', '555123456', 'tomorrow', '12:00', '[]')`), /permission denied|row-level security/);
await db.query(`delete from appointments where phone like '+995 555 70 00 0%'`);

await expectFail('anon cannot read migration bookkeeping', () => anon('select * from app_migrations'), /permission denied/);

console.log('\n0011 — booking requests per branch');
await expectOk('0011_branch_bookings.sql', () => db.exec(readFileSync(new URL('../supabase/migrations/0011_branch_bookings.sql', import.meta.url), 'utf8')));
const [brA, brB] = (await db.query('select id, name from branches order by sort_order')).rows;
const svcB = (await db.query(`select id from services where name = 'წვერი'`)).rows[0].id;
const callB = (name, phone, time, branch) =>
  anon(`select submit_appointment($1,$2,$3,(current_date + 2),$4::time,null,null,$5) id`, [name, phone, svcB, time, branch]);
let reqA, reqB;
await expectOk('request with a branch stores the branch and its name', async () => {
  reqA = (await callB('ნათია', '555700001', '18:00', brA.id)).rows[0].id;
  const r = (await db.query('select branch_id, branch_name from appointments where id = $1', [reqA])).rows[0];
  if (r.branch_id !== brA.id || r.branch_name !== brA.name) throw new Error(JSON.stringify(r));
});
await expectOk('same slot in the other branch is accepted', async () => {
  reqB = (await callB('ეკა', '555700002', '18:00', brB.id)).rows[0].id;
});
await expectOk('both branches can confirm 18:00 on the same day', async () => {
  await admin(`update appointments set status = 'confirmed' where id = any($1::uuid[])`, [[reqA, reqB]]);
});
await expectFail('a third request for 18:00 in branch A is refused', () => callB('სოფო', '555700003', '18:00', brA.id), /დაკავებულია/);
await expectFail('confirming a second 18:00 in branch A is blocked', async () => {
  const id = (await admin(`insert into appointments (customer_name, phone, preferred_date, preferred_time, branch_id) values ('ტესტი','555700004', current_date + 2, '18:00', $1) returning id`, [brA.id])).rows[0].id;
  await admin(`update appointments set status = 'confirmed' where id = $1`, [id]);
}, /appointments_one_confirmed_per_slot/);
await expectOk('booked slots are per branch (no personal data)', async () => {
  const a = (await anon(`select * from get_booked_slots(current_date + 2, $1)`, [brA.id])).rows.map((r) => r.slot);
  const all = (await anon(`select * from get_booked_slots(current_date + 2)`)).rows;
  if (!a.includes('18:00:00') || all.length !== 1 || Object.keys(all[0]).length !== 1) throw new Error(JSON.stringify({ a, all }));
  await admin(`update appointments set status = 'rejected' where id = $1`, [reqB]);
  const b = (await anon(`select * from get_booked_slots(current_date + 2, $1)`, [brB.id])).rows;
  if (b.length !== 0) throw new Error('branch B should be free again: ' + JSON.stringify(b));
});
await expectFail('a hidden branch cannot be booked', async () => {
  await admin(`update branches set is_active = false where id = $1`, [brB.id]);
  try { await callB('ლალი', '555700005', '18:30', brB.id); } finally { await admin(`update branches set is_active = true where id = $1`, [brB.id]); }
}, /ფილიალი/);
await expectOk('a request without a branch still works (older site version)', async () => {
  const { rows } = await anon(`select submit_appointment('გიგი','555700006',$1,(current_date + 2),'19:00'::time,null) id`, [svcB]);
  if (!rows[0].id) throw new Error('no id');
});
await expectOk('re-running every migration leaves exactly one booking function of each kind', async () => {
  for (const f of ['0001_schema.sql', '0002_seed.sql', '0003_official_pricing_branches.sql', '0004_gallery_photos.sql', '0005_price_corrections.sql', '0006_service_photos.sql', '0007_branch_maps.sql', '0008_branch_whatsapp.sql', '0009_spelling_cholka.sql', '0010_multi_service_appointments.sql', '0011_branch_bookings.sql', '0012_service_photos_more.sql', '0013_english.sql', '0014_opening_hours.sql', '0015_interior_photos.sql'])
    await db.exec(readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8'));
  const n = (await db.query(`select proname, count(*)::int n from pg_proc where proname in ('submit_appointment','get_booked_slots') group by proname order by 1`)).rows;
  if (n.some((r) => r.n !== 1)) throw new Error(JSON.stringify(n));
  await anon(`select * from get_booked_slots(current_date + 2)`);
});

await expectOk('several services + a branch in one request', async () => {
  const two = (await db.query(`select id from services where name in ('წვერი', 'მამაკაცის თმის შეჭრა') order by sort_order`)).rows;
  const items = JSON.stringify(two.map((r) => ({ service_id: r.id })));
  const { rows } = await anon(`select submit_appointment('თამთა','555700007',$1,(current_date + 3),'12:00'::time,null,$2::jsonb,$3) id`, [two[0].id, items, brB.id]);
  const r = (await db.query('select branch_name, jsonb_array_length(service_items) n from appointments where id = $1', [rows[0].id])).rows[0];
  if (r.branch_name !== brB.name || r.n !== 2) throw new Error(JSON.stringify(r));
});

console.log('\n0012 — photos for every service card');
await expectOk('all 8 category cards have a photo, and every photo file exists', async () => {
  const { rows } = await db.query(`
    select c.slug, (select s.image_url from services s where s.category_id = c.id and s.image_url is not null order by s.sort_order limit 1) url
    from service_categories c where c.is_active order by c.sort_order`);
  const missing = rows.filter((r) => !r.url).map((r) => r.slug);
  if (rows.length !== 8 || missing.length) throw new Error('no photo: ' + missing.join(', '));
  for (const r of rows) readFileSync(new URL('../public' + r.url, import.meta.url));
});
await expectOk('0012 photos are not added to the gallery', async () => {
  const n = (await db.query(`select count(*)::int n from gallery where image_url like '/images/services/%'`)).rows[0].n;
  if (n !== 0) throw new Error(String(n));
});

console.log('\n0013 — English version');
await expectOk('0013_english.sql', () => db.exec(readFileSync(new URL('../supabase/migrations/0013_english.sql', import.meta.url), 'utf8')));
await expectOk('every service, category and branch has an English name', async () => {
  const r = (await db.query(`select
      (select count(*) from services where name_en is null)::int s,
      (select count(*) from service_categories where name_en is null)::int c,
      (select count(*) from branches where name_en is null or address_en is null)::int b,
      (select count(*) from gallery where title is not null and title_en is null)::int g`)).rows[0];
  if (r.s || r.c || r.b || r.g) throw new Error('untranslated: ' + JSON.stringify(r));
});
await expectOk('spot checks: names, prices untouched', async () => {
  const q = async (slug, ka) => (await db.query(`select s.name_en from services s join service_categories c on c.id = s.category_id where c.slug = $1 and s.name = $2`, [slug, ka])).rows[0]?.name_en;
  const want = [['laser-epilation', 'სახე', 'Full face'], ['bio-epilation', 'ბიკინი', 'Bikini'], ['makeup', 'საპატარძლო მაკიაჟი', 'Bridal makeup'], ['aesthetics', 'RF ლიფტინგი (5 სეანსი)', 'RF lifting (5 sessions)']];
  for (const [slug, ka, en] of want) { const got = await q(slug, ka); if (got !== en) throw new Error(`${ka}: ${got}`); }
  const fringe = (await db.query(`select name_en from services where name like '%ოლკ%'`)).rows[0]?.name_en;
  if (fringe !== 'Fringe (bangs) trim') throw new Error('fringe: ' + fringe);
});
await expectOk('site texts translated (hero, about, hours, note)', async () => {
  const st = (await db.query('select business_name_en, hero_title_en, about_text_en, opening_hours_en, contact_note_en from website_settings')).rows[0];
  if (Object.values(st).some((v) => !v)) throw new Error(JSON.stringify(st));
});
await expectOk('translations edited in the admin are kept on re-run', async () => {
  await admin(`update services set name_en = 'Edited' where name = 'წვერი'`);
  await db.query(`delete from app_migrations where id = '0013_english'`);
  await db.exec(readFileSync(new URL('../supabase/migrations/0013_english.sql', import.meta.url), 'utf8'));
  const n = (await db.query(`select name_en from services where name = 'წვერი'`)).rows[0].name_en;
  if (n !== 'Edited') throw new Error(n);
  await admin(`update services set name_en = 'Beard trim' where name = 'წვერი'`);
});
await expectOk('visitors can read the English columns; only admins can change them', async () => {
  const r = (await anon(`select name_en from service_categories where slug = 'nails'`)).rows[0];
  if (r?.name_en !== 'Nails') throw new Error(JSON.stringify(r));
  const u = await user(`update services set name_en = 'x'`);
  if (u.affectedRows !== 0) throw new Error('non-admin updated ' + u.affectedRows);
});
await expectFail('English texts have length limits', () => admin(`update services set name_en = repeat('a', 121) where name = 'წვერი'`), /check constraint/);

console.log('\n0014 — Opening hours: Monday – Sunday 10:00 – 20:00');
await expectOk('0014_opening_hours.sql', () => db.exec(readFileSync(new URL('../supabase/migrations/0014_opening_hours.sql', import.meta.url), 'utf8')));
await expectOk('hours text in both languages, every day bookable 10:00 – 20:00', async () => {
  const s = (await db.query(`select opening_hours, opening_hours_en, booking_start::text, booking_end::text, closed_weekdays from website_settings`)).rows[0];
  if (s.opening_hours !== 'ორშაბათი – კვირა: 10:00 – 20:00' || s.opening_hours_en !== 'Monday – Sunday: 10:00 – 20:00' || s.booking_start !== '10:00:00' || s.booking_end !== '20:00:00' || s.closed_weekdays.length) throw new Error(JSON.stringify(s));
});
await expectOk('a Sunday booking request is accepted', async () => {
  const d = new Date(); d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7));
  const day = d.toISOString().slice(0, 10);
  const svc = (await db.query(`select id from services where is_active limit 1`)).rows[0].id;
  await anon(`select public.submit_appointment('კვირა ტესტი', '599111222', '${svc}', '${day}', '19:30', null)`);
});
await expectOk('re-running 0014 keeps hours edited in the admin', async () => {
  await admin(`update website_settings set opening_hours = 'სხვა' where id = 1`);
  await db.exec(readFileSync(new URL('../supabase/migrations/0014_opening_hours.sql', import.meta.url), 'utf8'));
  const h = (await db.query(`select opening_hours from website_settings`)).rows[0].opening_hours;
  if (h !== 'სხვა') throw new Error(h);
  await admin(`update website_settings set opening_hours = 'ორშაბათი – კვირა: 10:00 – 20:00' where id = 1`);
});

console.log('\n0015 — Salon interior photos');
await expectOk('0015_interior_photos.sql', () => db.exec(readFileSync(new URL('../supabase/migrations/0015_interior_photos.sql', import.meta.url), 'utf8')));
await expectOk('12 visible interior photos with Georgian and English titles, after the work photos', async () => {
  const r = (await anon(`select title, title_en, image_url, sort_order, is_interior from gallery where is_interior order by sort_order`)).rows;
  const work = (await anon(`select max(sort_order) m from gallery where not is_interior`)).rows[0].m;
  if (r.length !== 12 || r.some((x) => !x.title || !x.title_en || !x.image_url.startsWith('/images/interior/')) || r[0].sort_order <= work) throw new Error(JSON.stringify(r.slice(0, 2)));
  for (const x of r) if (!existsSync(new URL(`../public${x.image_url}`, import.meta.url))) throw new Error('missing file ' + x.image_url);
});
await expectOk('re-running 0015 adds no duplicates', async () => {
  await db.exec(readFileSync(new URL('../supabase/migrations/0015_interior_photos.sql', import.meta.url), 'utf8'));
  const n = (await db.query(`select count(*)::int n from gallery where is_interior`)).rows[0].n;
  if (n !== 12) throw new Error(String(n));
});
await expectOk('only admins can mark a photo as interior', async () => {
  const u = await user(`update gallery set is_interior = true where not is_interior`);
  if (u.affectedRows !== 0) throw new Error('non-admin updated ' + u.affectedRows);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
