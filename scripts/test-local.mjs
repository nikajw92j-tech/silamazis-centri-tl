// Smoke test for the bundled local server (npm run local must be running).
// Uses the real @supabase/supabase-js client over HTTP, then a real browser.
import { createClient } from '@supabase/supabase-js';
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BASE = process.env.BASE || 'http://localhost:3000';
const OUT = join(ROOT, 'scripts', 'out');
mkdirSync(OUT, { recursive: true });
const creds = readFileSync(join(ROOT, 'data', 'admin-login.txt'), 'utf8');
const EMAIL = creds.match(/Email: (.+)/)[1].trim();
const PASSWORD = creds.match(/Password: (.+)/)[1].trim();

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => {
  if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗', name, extra); }
};
const client = () => createClient(BASE, 'local-anon-key', { auth: { persistSession: false, autoRefreshToken: false } });

console.log('API (supabase-js → local server)');
const anon = client();
const svc = await anon.from('services').select('*').eq('is_active', true).order('sort_order');
check('anon reads active services', !svc.error && svc.data.length > 0, svc.error?.message);
const ap = await anon.from('appointments').select('*');
check('anon cannot read appointments', !!ap.error || ap.data.length === 0);
const bad = await client().from('services').select('*').setHeader?.('apikey', 'x');
void bad;

const d = new Date(); d.setDate(d.getDate() + 3); if (d.getDay() === 0) d.setDate(d.getDate() + 1);
const date = d.toISOString().slice(0, 10);
const sub = await anon.rpc('submit_appointment', { p_customer_name: 'ტესტი ლოკალური', p_phone: '+995 555 12 34 56', p_service_id: svc.data[0].id, p_preferred_date: date, p_preferred_time: '12:00', p_message: null });
check('anon submits appointment via RPC', !sub.error, sub.error?.message);
const slots = await anon.rpc('get_booked_slots', { p_date: date });
check('get_booked_slots works', !slots.error && Array.isArray(slots.data), slots.error?.message);

const wrong = await client().auth.signInWithPassword({ email: EMAIL, password: 'wrong-password' });
check('wrong password rejected', !!wrong.error);
const signup = await client().auth.signUp({ email: 'intruder@example.com', password: 'whatever123' });
check('public sign-up disabled', !!signup.error);

const admin = client();
const login = await admin.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
check('admin logs in', !login.error && !!login.data.session, login.error?.message);
const me = await admin.from('admins').select('*');
check('admin row visible to admin', me.data?.length === 1, me.error?.message);
const all = await admin.from('appointments').select('*').order('created_at', { ascending: false });
check('admin reads appointments', all.data?.some((a) => a.customer_name === 'ტესტი ლოკალური'), all.error?.message);
const appt = all.data.find((a) => a.customer_name === 'ტესტი ლოკალური');
const conf = await admin.from('appointments').update({ status: 'confirmed' }).eq('id', appt.id).select().single();
check('admin confirms appointment', conf.data?.status === 'confirmed', conf.error?.message);
const cnt = await admin.from('appointments').select('id', { count: 'exact', head: true }).eq('status', 'confirmed');
check('count=exact HEAD works', (cnt.count ?? 0) >= 1, cnt.error?.message);

const jpg = readFileSync(join(ROOT, 'public', 'images', 'nails-french.jpg'));
const file = new File([jpg], 'x.jpg', { type: 'image/jpeg' });
const anonUp = await anon.storage.from('media').upload('gallery/anon-test.jpg', file, { contentType: 'image/jpeg' });
check('anon upload denied', !!anonUp.error);
const fake = await admin.storage.from('media').upload('gallery/fake.jpg', new File([Buffer.from('not an image')], 'f.jpg', { type: 'image/jpeg' }), { contentType: 'image/jpeg' });
check('non-image bytes rejected', !!fake.error);
const up = await admin.storage.from('media').upload('gallery/local-test.jpg', file, { contentType: 'image/jpeg' });
check('admin uploads image', !up.error, up.error?.message);
const pub = admin.storage.from('media').getPublicUrl('gallery/local-test.jpg').data.publicUrl;
const got = await fetch(pub);
const gotBytes = Buffer.from(await got.arrayBuffer());
check('uploaded image served back byte-identical', got.ok && gotBytes.equals(jpg), `${got.status} ${gotBytes.length}/${jpg.length}`);
const anonDel = await anon.storage.from('media').remove(['gallery/local-test.jpg']);
check('anon delete removes nothing', (await fetch(pub)).ok && !anonDel.data?.length);
await admin.storage.from('media').remove(['gallery/local-test.jpg']);
check('admin delete removes file', (await fetch(pub)).status === 404);

const ref = await admin.auth.refreshSession();
check('session refresh works', !ref.error && !!ref.data.session, ref.error?.message);
const forged = createClient(BASE, 'local-anon-key', { global: { headers: { Authorization: 'Bearer ' + login.data.session.access_token.slice(0, -4) + 'AAAA' } }, auth: { persistSession: false } });
const f = await forged.from('appointments').select('*');
check('forged JWT rejected', !!f.error);
await admin.from('appointments').delete().eq('id', appt.id);
await admin.auth.signOut();

console.log('\nBrowser');
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/google|fonts|maps/i.test(m.text()) && errors.push(m.text()));
await page.setViewport({ width: 1440, height: 900 });
await page.goto(BASE, { waitUntil: 'networkidle0' });
const body = await page.evaluate(() => document.body.innerText);
check('home page renders services', body.includes('თმის შეჭრა'));
await page.screenshot({ path: join(OUT, 'local-home.png') });
await page.goto(BASE + '/admin', { waitUntil: 'networkidle0' });
await page.type('input[type=email]', EMAIL);
await page.type('input[type=password]', PASSWORD);
await page.click('button[type=submit]');
await page.waitForFunction(() => document.body.innerText.includes('სულ მომსახურება'), { timeout: 10000 }).catch(() => {});
check('admin dashboard after browser login', (await page.evaluate(() => document.body.innerText)).includes('სულ მომსახურება'));
await page.screenshot({ path: join(OUT, 'local-admin.png') });
for (const p of ['services', 'pricing', 'gallery', 'appointments', 'messages', 'settings']) {
  await page.goto(`${BASE}/admin/${p}`, { waitUntil: 'networkidle0' });
  check(`admin/${p} loads while signed in`, !page.url().includes('/login'));
}
await page.reload({ waitUntil: 'networkidle0' });
check('session survives reload', !page.url().includes('/login'));
check('no browser console errors', errors.length === 0, errors.join(' | '));
await browser.close();

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
