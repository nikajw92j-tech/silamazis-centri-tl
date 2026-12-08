// End-to-end UI test.
// - Builds the app pointed at a fake Supabase host.
// - Serves dist/ and emulates Supabase (PostgREST subset, Auth, Storage) through
//   Chrome request interception, backed by PGlite running the REAL migrations
//   with real RLS (anon vs admin role per request).
// - Drives the public site and every admin page, takes screenshots, and checks
//   the database after each action.
import { PGlite } from '@electric-sql/pglite';
import puppeteer from 'puppeteer-core';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'scripts', 'out');
const DIST = join(OUT, 'dist');
const APP = 'http://app.test';
const SB = 'https://mock.supabase.test';
const ADMIN = '11111111-1111-1111-1111-111111111111';
const ADMIN_EMAIL = 'owner@example.com';
const ADMIN_PASSWORD = 'correct-horse-battery';
mkdirSync(OUT, { recursive: true });

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => {
  if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗', name, extra); }
};

// ---------------------------------------------------------------- build
console.log('Building app against mock Supabase…');
execSync(`npx vite build --outDir "${DIST}" --emptyOutDir`, {
  cwd: ROOT, stdio: 'pipe',
  env: { ...process.env, VITE_SUPABASE_URL: SB, VITE_SUPABASE_ANON_KEY: 'anon-test-key' },
});

// ---------------------------------------------------------------- database
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public bool, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant all on storage.objects to anon, authenticated;
  create publication supabase_realtime;
  grant usage on schema public to anon, authenticated;
  insert into auth.users values ('${ADMIN}', '${ADMIN_EMAIL}');
`);
for (const f of ['migrations/0001_schema.sql', 'migrations/0002_seed.sql', 'migrations/0003_official_pricing_branches.sql', 'migrations/0004_gallery_photos.sql', 'migrations/0005_price_corrections.sql', 'migrations/0006_service_photos.sql', 'migrations/0007_branch_maps.sql', 'migrations/0008_branch_whatsapp.sql', 'migrations/0009_spelling_cholka.sql', 'migrations/0010_multi_service_appointments.sql', 'migrations/0011_branch_bookings.sql', 'migrations/0012_service_photos_more.sql', 'migrations/0013_english.sql', 'migrations/0014_opening_hours.sql', 'migrations/0015_interior_photos.sql', 'create_first_admin.sql'])
  await db.exec(readFileSync(join(ROOT, 'supabase', f), 'utf8'));
// Map embeds set by 0007 (ნაძალადევი, დიდი დიღომი).
const BRANCH_MAPS = [
  'https://maps.google.com/maps?q=41.7297594,44.7984403&z=16&output=embed',
  'https://maps.google.com/maps?q=41.7891265,44.7549889&z=16&output=embed',
];

// ---------------------------------------------------------------- mini PostgREST
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const ADMIN_JWT = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ADMIN, email: ADMIN_EMAIL, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
const ident = (s) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error('bad ident ' + s); return `"${s}"`; };

function subFromAuth(headers) {
  const tok = (headers.authorization || '').replace(/^Bearer /, '');
  try { return JSON.parse(Buffer.from(tok.split('.')[1], 'base64url').toString()).sub ?? null; } catch { return null; }
}

function parseFilters(params, args) {
  const where = [];
  const cond = (col, op, val) => {
    const c = `t.${ident(col)}`;
    if (op === 'eq') { args.push(val); return `${c}::text = $${args.length}`; }
    if (op === 'neq') { args.push(val); return `${c}::text <> $${args.length}`; }
    if (op === 'gte' || op === 'lte' || op === 'gt' || op === 'lt') {
      args.push(val); const o = { gte: '>=', lte: '<=', gt: '>', lt: '<' }[op];
      return `${c} ${o} $${args.length}::${col.endsWith('_at') ? 'timestamptz' : 'date'}`;
    }
    if (op === 'ilike') { args.push(val.replace(/\*/g, '%')); return `${c}::text ilike $${args.length}`; }
    if (op === 'is') return `${c} is ${val === 'null' ? 'null' : val}`;
    if (op === 'in') { args.push(val.replace(/^\(|\)$/g, '').split(',').map((v) => v.replace(/^"|"$/g, ''))); return `${c}::text = any($${args.length}::text[])`; }
    throw new Error('unsupported op ' + op);
  };
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
    if (k === 'or') {
      const parts = v.replace(/^\(|\)$/g, '').split(',').map((p) => { const [col, op, ...rest] = p.split('.'); return cond(col, op, rest.join('.')); });
      where.push(`(${parts.join(' or ')})`);
      continue;
    }
    const [op, ...rest] = v.split('.');
    where.push(cond(k, op, rest.join('.')));
  }
  return where.length ? ` where ${where.join(' and ')}` : '';
}

const apiErrors = [];
const pgErr = (e) => {
  apiErrors.push(`${e.code} ${e.message}`);
  if (process.env.DEBUG_API) console.log('    [api error]', e.code, e.message);
  const status = e.code === '23505' ? 409 : e.code === '42501' ? 403 : 400;
  return { status, body: { code: e.code, message: e.message, details: e.detail ?? null, hint: null } };
};

async function asRole(sub, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub ?? '']);
    await tx.exec(`set local role ${sub ? 'authenticated' : 'anon'}`);
    return fn(tx);
  });
}

async function rest(method, url, headers, body) {
  const sub = subFromAuth(headers);
  const path = url.pathname.replace('/rest/v1/', '');
  const params = [...url.searchParams.entries()];
  const prefer = headers.prefer || '';
  const wantsObject = (headers.accept || '').includes('vnd.pgrst.object');
  try {
    if (path.startsWith('rpc/')) {
      const fn = path.slice(4);
      const data = body ? JSON.parse(body) : {};
      const keys = Object.keys(data);
      const args = keys.map((k) => data[k]);
      const sql = `select * from public.${ident(fn)}(${keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(', ')})`;
      const res = await asRole(sub, (tx) => tx.query(sql, args));
      const out = fn === 'get_booked_slots' ? res.rows : res.rows[0] ? Object.values(res.rows[0])[0] : null;
      return { status: 200, body: out };
    }
    const table = `public.${ident(path)}`;
    const args = [];
    if (method === 'GET' || method === 'HEAD') {
      let sql = `select t.* from ${table} t${parseFilters(params, args)}`;
      const order = url.searchParams.get('order');
      if (order) sql += ' order by ' + order.split(',').map((o) => { const [c, dir] = o.split('.'); return `t.${ident(c)} ${dir === 'desc' ? 'desc' : 'asc'}`; }).join(', ');
      const res = await asRole(sub, (tx) => tx.query(sql, args));
      let rows = res.rows;
      const total = rows.length;
      if (url.searchParams.get('limit')) rows = rows.slice(0, Number(url.searchParams.get('limit')));
      const hdr = { 'content-range': `0-${Math.max(0, rows.length - 1)}/${prefer.includes('count=exact') ? total : '*'}` };
      if (method === 'HEAD') return { status: 200, body: null, headers: hdr };
      if (wantsObject) return rows.length === 1 ? { status: 200, body: rows[0] } : { status: 406, body: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } };
      return { status: 200, body: rows, headers: hdr };
    }
    if (method === 'POST') {
      const data = JSON.parse(body);
      const list = Array.isArray(data) ? data : [data];
      const cols = [...new Set(list.flatMap(Object.keys))];
      const upsert = prefer.includes('resolution=merge-duplicates');
      const out = [];
      await asRole(sub, async (tx) => {
        for (const row of list) {
          const c = Object.keys(row);
          let sql = `insert into ${table} (${c.map(ident).join(', ')}) select ${c.map((k) => `r.${ident(k)}`).join(', ')} from jsonb_populate_record(null::${table}, $1::jsonb) r`;
          if (upsert) sql += ` on conflict (id) do update set ${cols.filter((k) => k !== 'id').map((k) => `${ident(k)} = excluded.${ident(k)}`).join(', ')}`;
          const res = await tx.query(sql + ' returning *', [JSON.stringify(row)]);
          out.push(...res.rows);
        }
      });
      const rep = prefer.includes('return=representation');
      return { status: 201, body: rep ? (wantsObject ? out[0] : out) : null };
    }
    if (method === 'PATCH') {
      const data = JSON.parse(body);
      args.push(JSON.stringify(data));
      const sql = `update ${table} t set ${Object.keys(data).map((k) => `${ident(k)} = r.${ident(k)}`).join(', ')} from jsonb_populate_record(null::${table}, $1::jsonb) r${parseFilters(params, args)} returning t.*`;
      const res = await asRole(sub, (tx) => tx.query(sql, args));
      const rep = prefer.includes('return=representation');
      return { status: rep ? 200 : 204, body: rep ? (wantsObject ? res.rows[0] ?? null : res.rows) : null };
    }
    if (method === 'DELETE') {
      await asRole(sub, (tx) => tx.query(`delete from ${table} t${parseFilters(params, args)}`, args));
      return { status: 204, body: null };
    }
  } catch (e) {
    return pgErr(e);
  }
  return { status: 405, body: { message: 'unsupported' } };
}

// ---------------------------------------------------------------- auth & storage
const storage = new Map();
const userObj = { id: ADMIN, aud: 'authenticated', role: 'authenticated', email: ADMIN_EMAIL, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
let loginAttempts = [];

async function auth(method, url, headers, body) {
  if (url.pathname.endsWith('/token')) {
    const { email, password } = JSON.parse(body || '{}');
    loginAttempts.push(email);
    if (email !== ADMIN_EMAIL || password !== ADMIN_PASSWORD)
      return { status: 400, body: { error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials', msg: 'Invalid login credentials' } };
    return { status: 200, body: { access_token: ADMIN_JWT, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'refresh', user: userObj } };
  }
  if (url.pathname.endsWith('/user')) return subFromAuth(headers) ? { status: 200, body: userObj } : { status: 401, body: { message: 'no session' } };
  if (url.pathname.endsWith('/logout')) return { status: 204, body: null };
  return { status: 404, body: {} };
}

async function storageApi(method, url, headers, postData) {
  const m = url.pathname.match(/^\/storage\/v1\/object\/(public\/)?media\/?(.*)$/);
  if (!m) return { status: 404, body: {} };
  if (m[1] && method === 'GET') {
    const f = storage.get(m[2]);
    return f ? { status: 200, raw: f.bytes, type: f.type } : { status: 404, body: {} };
  }
  if (method === 'POST') {
    const sub = subFromAuth(headers);
    try {
      await asRole(sub, (tx) => tx.query(`insert into storage.objects (bucket_id, name) values ('media', $1)`, [m[2]]));
    } catch (e) { return { status: 403, body: { statusCode: '403', error: 'Unauthorized', message: e.message } }; }
    storage.set(m[2], { bytes: postData, type: headers['content-type'] });
    return { status: 200, body: { Key: `media/${m[2]}`, Id: m[2] } };
  }
  if (method === 'DELETE') {
    const { prefixes } = JSON.parse(postData?.toString() || '{}');
    for (const p of prefixes ?? []) storage.delete(p);
    return { status: 200, body: [] };
  }
  return { status: 405, body: {} };
}

// ---------------------------------------------------------------- browser
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range' };

const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--lang=ka'] });
const consoleErrors = [];

async function newPage(viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setRequestInterception(true);
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/realtime|websocket|ERR_NAME|fonts\.g|google\.com\/maps|ERR_FAILED|Failed to load resource/i.test(m.text())) consoleErrors.push(m.text());
  });
  page.on('request', async (req) => {
    const url = new URL(req.url());
    try {
      if (url.origin === APP) {
        const file = join(DIST, url.pathname === '/' || !extname(url.pathname) ? 'index.html' : url.pathname);
        if (!existsSync(file)) return req.respond({ status: 404, body: '' });
        return req.respond({ status: 200, contentType: MIME[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) });
      }
      if (url.origin === SB) {
        if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: CORS, body: '' });
        const h = req.headers();
        const raw = req.postData();
        let r;
        if (url.pathname.startsWith('/rest/v1/')) r = await rest(req.method(), url, h, raw);
        else if (url.pathname.startsWith('/auth/v1/')) r = await auth(req.method(), url, h, raw);
        else if (url.pathname.startsWith('/storage/v1/')) {
          const bytes = req.hasPostData() ? Buffer.from(raw ?? '', 'latin1') : null;
          r = await storageApi(req.method(), url, h, bytes);
        } else r = { status: 404, body: {} };
        if (process.env.DEBUG_API && !url.pathname.includes('/rest/v1/') ) console.log('    [sb]', req.method(), url.pathname, r.status, req.hasPostData() ? (raw ?? '').length : '', JSON.stringify(r.body ?? '').slice(0,200));
        if (r.raw) return req.respond({ status: r.status, headers: CORS, contentType: r.type, body: r.raw });
        return req.respond({ status: r.status, headers: { ...CORS, ...(r.headers ?? {}) }, contentType: 'application/json', body: r.body === null ? '' : JSON.stringify(r.body) });
      }
      if (/fonts\.(googleapis|gstatic)\.com/.test(url.host)) return req.continue();
      return req.abort();
    } catch (e) {
      console.error('handler error', e);
      return req.respond({ status: 500, body: String(e) });
    }
  });
  return page;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function scrollThrough(page) {
  const h = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < h; y += 500) { await page.evaluate((yy) => window.scrollTo(0, yy), y); await wait(60); }
  await page.evaluate(() => window.scrollTo(0, 0));
  await wait(400);
}
const text = (page) => page.evaluate(() => document.body.innerText.replace(/ /g, ' '));
async function setReactValue(page, selector, value) {
  await page.waitForSelector(selector, { timeout: 5000 });
  await page.evaluate((sel, v) => {
    const el = document.querySelector(sel);
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, selector, value);
}
async function clickText(page, tag, label) {
  const ok = await page.evaluate((t, l) => {
    const el = [...document.querySelectorAll(t)].find((e) => e.textContent.trim().includes(l) && !e.disabled);
    if (el) { el.click(); return true; }
    return false;
  }, tag, label);
  if (!ok) throw new Error(`no ${tag} with text "${label}"`);
}
const q1 = async (sql, p) => (await db.query(sql, p)).rows[0];

try {
  // ============================================================ PUBLIC SITE
  console.log('\nPublic website');
  const galleryRows = (await db.query('select image_url, category_id from gallery where is_visible order by sort_order')).rows;
  const nailsId = (await q1(`select id from service_categories where slug = 'nails'`)).id;
  const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const at = (page, path) => page.waitForFunction((p) => location.pathname + location.hash === p, { timeout: 8000 }, path);
  {
    // Entering the site always starts at the top — also with a #section in the address and after a reload.
    const page = await newPage({ width: 1440, height: 900 });
    await page.goto(APP + '/#services', { waitUntil: 'networkidle0' });
    await page.waitForSelector('#services');
    await wait(1200);
    const entry = await page.evaluate(() => ({ y: Math.round(window.scrollY), hash: location.hash }));
    check('opening the site with #services lands at the very top, hash dropped', entry.y === 0 && entry.hash === '', JSON.stringify(entry));
    await page.evaluate(() => window.scrollTo(0, 2500));
    await wait(400);
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('#services');
    await wait(1200);
    check('reloading in the middle of the page starts at the top again', (await page.evaluate(() => Math.round(window.scrollY))) === 0);
    await page.evaluate(() => window.scrollTo(0, 1800));
    await wait(400);
    await page.evaluate(() => document.querySelector('a[href="/gallery"]').click());
    await at(page, '/gallery');
    await wait(800);
    const onGallery = await page.evaluate(() => Math.round(window.scrollY));
    await page.goBack();
    await at(page, '/');
    await wait(1500);
    const back = await page.evaluate(() => Math.round(window.scrollY));
    check('new page opens at the top; Back returns to the same place', onGallery === 0 && Math.abs(back - 1800) < 5, JSON.stringify({ onGallery, back }));
    await page.close();
  }
  {
    // Home page: the interior slider (12 photos from migration 0015).
    const state = (page) => page.evaluate(() => {
      const s = document.querySelector('#interior [role=region]');
      const vp = s.querySelector('[data-slide]').parentElement.parentElement.getBoundingClientRect();
      const slides = [...s.querySelectorAll('[data-slide]')];
      const active = slides.find((x) => x.getAttribute('aria-hidden') === 'false');
      const r = active.getBoundingClientRect();
      return {
        count: slides.length,
        active: Number(active.dataset.slide),
        caption: s.querySelector('[data-caption]')?.textContent,
        centred: Math.abs(r.left + r.width / 2 - (vp.left + vp.width / 2)) < 4,
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]) {
      const page = await newPage(vp);
      await page.goto(APP + '/', { waitUntil: 'networkidle0' });
      await page.waitForSelector('#interior [data-slide]');
      await page.evaluate(() => document.querySelector('#interior [role=region]').scrollIntoView({ block: 'center' }));
      await wait(1500);
      let st = await state(page);
      check(`interior slider (${vp.width}px): 12 photos, the first centred with its caption, no overflow`, st.count === 12 && st.active === 0 && st.centred && st.caption === 'მოსაცდელი ზონა' && !st.overflow, JSON.stringify(st));
      await page.screenshot({ path: join(OUT, `interior-slider-${vp.width}.png`) });
      await page.click('#interior button[aria-label="შემდეგი ფოტო"]');
      await wait(900);
      st = await state(page);
      check(`interior slider (${vp.width}px): "next" brings the second photo to the centre`, st.active === 1 && st.centred && st.caption === 'მანიკურის სამუშაო სივრცე', JSON.stringify(st));
      await page.click('#interior button[aria-label="წინა ფოტო"]');
      await page.click('#interior button[aria-label="წინა ფოტო"]');
      await wait(900);
      st = await state(page);
      check(`interior slider (${vp.width}px): "previous" from the first photo goes round to the last`, st.active === 11 && st.centred && st.caption === 'სალონის ფასადი', JSON.stringify(st));
      if (vp.width === 1440) {
        await page.focus('#interior [role=region]');
        await page.keyboard.press('ArrowRight');
        await wait(900);
        st = await state(page);
        check('interior slider: → key moves on (and wraps to the first photo)', st.active === 0 && st.centred, JSON.stringify(st));
        await page.evaluate(() => document.querySelector('#interior [data-slide="1"]').click());
        await wait(900);
        st = await state(page);
        check('interior slider: tapping the neighbouring photo brings it to the centre', st.active === 1 && st.centred, JSON.stringify(st));
      } else {
        // Swipe left on the current photo.
        const box = await page.$eval('#interior [data-slide="11"]', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        await page.mouse.move(box.x, box.y);
        await page.mouse.down();
        for (let k = 1; k <= 8; k++) await page.mouse.move(box.x - k * 20, box.y);
        await page.mouse.up();
        await wait(1000);
        st = await state(page);
        check('interior slider (phone): swiping left shows the next photo', st.active === 0 && st.centred, JSON.stringify(st));
      }
      await page.close();
    }
    // With motion allowed it moves on by itself; English captions.
    const page = await newPage({ width: 1440, height: 900 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await page.goto(APP + '/?lang=en', { waitUntil: 'networkidle0' });
    await page.waitForSelector('#interior [data-slide]');
    await page.evaluate(() => document.querySelector('#interior [role=region]').scrollIntoView({ block: 'center' }));
    await page.mouse.move(5, 5);
    await wait(2000);
    const first = await state(page);
    await wait(5500);
    const later = await state(page);
    check('interior slider: plays by itself with motion allowed, English captions', first.caption === 'Waiting lounge' && later.active === first.active + 1 && later.caption === 'Manicure studio', JSON.stringify({ first, later }));
    await page.evaluate(() => localStorage.setItem('tl-lang', 'ka'));
    await page.close();
  }
  {
    // Home page: both branches with their Google Map.
    for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]) {
      const page = await newPage(vp);
      await page.goto(APP + '/', { waitUntil: 'networkidle0' });
      await page.waitForSelector('#locations');
      await page.evaluate(() => document.querySelector('#locations').scrollIntoView());
      await wait(1200);
      const loc = await page.evaluate(() => {
        const s = document.querySelector('#locations');
        return {
          maps: [...s.querySelectorAll('iframe')].map((f) => f.src),
          links: s.querySelectorAll('a[href*="google.com/maps"]').length,
          text: s.innerText,
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });
      check(`home page (${vp.width}px): both branches with their own Google Map and "open in Google Maps"`,
        loc.maps.length === 2 && loc.maps[0].includes('41.7297594,44.7984403') && loc.maps[1].includes('41.7891265,44.7549889') && loc.links === 2
          && loc.text.includes('დადიანის გამზირი 105') && loc.text.includes('პეტრე იბერის ქუჩა 4') && !loc.overflow, JSON.stringify({ ...loc, text: undefined }));
      await page.screenshot({ path: join(OUT, `home-locations-${vp.width}.png`) });
      await page.close();
    }
  }
  {
    // English version: the switch, the fade, every page, persistence and ?lang=en.
    const georgian = (s) => s.split('\n').filter((l) => /[\u10A0-\u10FF]/.test(l) && l.trim() !== 'ქარ');
    const page = await newPage({ width: 1440, height: 900 });
    // The fade is skipped for visitors who prefer reduced motion; test it with motion on.
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await page.goto(APP + '/', { waitUntil: 'networkidle0' });
    await page.waitForSelector('#services');
    check('language switch shows ქარ | EN with Georgian active', await page.evaluate(() => {
      const r = [...document.querySelectorAll('header [role=radio]')];
      return r.map((b) => b.textContent).join('|') === 'ქარ|EN' && r[0].getAttribute('aria-checked') === 'true' && document.documentElement.lang === 'ka';
    }));
    await page.evaluate(() => [...document.querySelectorAll('header [role=radio]')].find((b) => b.textContent === 'EN').click());
    await wait(120);
    const veil = await page.evaluate(() => Boolean(document.querySelector('[data-lang-veil]')));
    await wait(1200);
    await scrollThrough(page);
    let tx = await text(page);
    check('switching to EN fades the page and swaps the language', veil && (await page.evaluate(() => document.documentElement.lang)) === 'en' && tx.includes('Beauty we have been creating since 2002') && tx.includes('Laser hair removal') && tx.includes('Details and prices'), String(veil));
    check('home page in English: no Georgian text left', georgian(tx).length === 0, georgian(tx).slice(0, 8).join(' || '));
    await page.screenshot({ path: join(OUT, 'english-home.png') });
    for (const [path, needle] of [['/services/hair', "Women's haircut"], ['/services/makeup', 'from 70 ₾'], ['/gallery', 'Our work'], ['/contact', 'T&L — Nadzaladevi branch'], ['/booking', 'Choose how to book']]) {
      await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }, path);
      await wait(900);
      await scrollThrough(page);
      tx = await text(page);
      check(`EN ${path}: translated ("${needle}"), no Georgian left`, tx.includes(needle) && georgian(tx).length === 0, (tx.includes(needle) ? '' : `missing "${needle}" `) + georgian(tx).slice(0, 8).join(' || '));
    }
    await page.screenshot({ path: join(OUT, 'english-booking.png') });
    await clickText(page, '#booking label', 'Online booking');
    await wait(600);
    await clickText(page, '#booking button[type=submit]', 'Send request');
    await wait(300);
    tx = await text(page);
    check('EN booking form: English validation messages', tx.includes('Please enter your name') && tx.includes('Please choose a branch') && georgian(tx).length === 0, georgian(tx).slice(0, 6).join(' || '));
    await page.reload({ waitUntil: 'networkidle0' });
    await wait(800);
    check('the chosen language is remembered after a reload', (await page.evaluate(() => document.documentElement.lang)) === 'en' && (await text(page)).includes('Choose how to book'));
    await page.evaluate(() => [...document.querySelectorAll('header [role=radio]')].find((b) => b.textContent === 'ქარ').click());
    await wait(1200);
    check('switching back to Georgian', (await page.evaluate(() => document.documentElement.lang)) === 'ka' && (await text(page)).includes('აირჩიეთ ჯავშნის მეთოდი'));
    await page.close();
    const mob = await newPage({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await mob.goto(APP + '/?lang=en', { waitUntil: 'networkidle0' });
    await mob.waitForSelector('#services');
    await wait(800);
    const m = await mob.evaluate(() => ({ lang: document.documentElement.lang, url: location.search, sw: Boolean(document.querySelector('header [role=radio][aria-checked=true]')?.textContent === 'EN') }));
    check('?lang=en opens the English site (mobile, switch visible in the header)', m.lang === 'en' && m.url === '' && m.sw, JSON.stringify(m));
    check('English mobile: no horizontal overflow', await mob.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await mob.screenshot({ path: join(OUT, 'english-mobile.png') });
    await mob.evaluate(() => localStorage.setItem('tl-lang', 'ka'));
    await mob.close();
  }
  for (const [name, vp] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
    const page = await newPage(vp);
    // Uses the visible navigation: desktop header links, or the phone menu.
    const navTo = async (label) => {
      if (name === 'mobile') {
        await page.click('button[aria-label="მენიუს გახსნა"]');
        await wait(900);
        await clickText(page, 'nav[aria-label="მობილური ნავიგაცია"] a', label);
        await wait(900);
      } else await clickText(page, 'header nav a', label);
    };

    // ---- home page: offers without prices
    await page.goto(APP + '/', { waitUntil: 'networkidle0' });
    await page.waitForSelector('#services');
    await scrollThrough(page);
    await page.screenshot({ path: join(OUT, `public-${name}-hero.png`) });
    await page.screenshot({ path: join(OUT, `public-${name}-full.png`), fullPage: true });
    const t = await text(page);
    check(`${name}: hero title from database`, t.includes('სილამაზე, რომელსაც 2002 წლიდან ვქმნით'));
    const ids = await page.$$eval('main section[id]', (s) => s.map((x) => x.id));
    check(`${name}: home has about / services, no pricing / gallery / contact / booking`, ['about', 'services'].every((i) => ids.includes(i)) && !['pricing', 'gallery', 'contact', 'booking'].some((i) => ids.includes(i)), ids.join(','));
    const html = await page.evaluate(() => document.body.innerHTML);
    check(`${name}: no prices anywhere on the home page`, !t.includes('₾') && !html.includes('₾') && !/\d\s*(ლარი|GEL)/.test(t), t.split('\n').filter((l) => /₾/.test(l)).join(' | '));
    const hrefs = await page.$$eval('#services a[href^="/services/"]', (a) => a.map((x) => x.getAttribute('href')));
    const cardHrefs = hrefs.filter((h) => !h.includes('#'));
    const featuredHrefs = hrefs.filter((h) => h.includes('#'));
    check(`${name}: 8 service cards, each linking to its own page`, cardHrefs.length === 8 && new Set(cardHrefs).size === 8 && cardHrefs.includes('/services/laser-epilation'), cardHrefs.join(','));
    check(`${name}: featured services link to their service on its page`, featuredHrefs.length >= 1 && featuredHrefs.every((h) => /^\/services\/[a-z-]+#service-[0-9a-f-]{36}$/.test(h)), featuredHrefs.join(','));
    check(`${name}: old demo services gone`, !t.includes('საქორწილო მაკიაჟი') && !t.includes('დამატენიანებელი მოვლა') && !t.includes('ყოველდღიური მაკიაჟი'));
    check(`${name}: home shows no gallery / contact form`, !(await page.$('#contact form')) && !(await page.$('[aria-label^="გახსნა:"]')));
    check(`${name}: home — no horizontal overflow`, await noOverflow(page));
    if (name === 'desktop') {
      check('desktop: navbar links (about, services, gallery, contact)', (await page.$$eval('header nav a', (a) => a.map((x) => x.getAttribute('href')))).join(',') === '/#about,/#services,/gallery,/contact');
      await page.click('header a[href="/booking"]');
      await at(page, '/booking');
      check('desktop: fixed "ჩაწერა" button opens the booking page', Boolean(await page.waitForSelector('#booking input[name="booking-method"]', { timeout: 5000 })));
    } else {
      await page.click('button[aria-label="მენიუს გახსნა"]');
      await wait(900);
      await page.screenshot({ path: join(OUT, 'public-mobile-menu.png') });
      check('mobile: menu lists about, services, gallery, contact, booking', (await page.$$eval('nav[aria-label="მობილური ნავიგაცია"] a', (a) => a.map((x) => x.getAttribute('href')))).join(',') === '/#about,/#services,/gallery,/contact,/booking');
      await page.click('button[aria-label="მენიუს დახურვა"]');
      await wait(900);
      await page.evaluate(() => document.getElementById('services').scrollIntoView());
      await wait(1200);
      const barBtn = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'დარეკვა'));
      check('mobile: call / book bar shown while browsing', Boolean(barBtn.asElement()));
      await barBtn.asElement()?.click();
      await wait(700);
      await page.screenshot({ path: join(OUT, 'public-mobile-call-sheet.png') });
      check('mobile: call sheet lists all 4 branch numbers', (await page.$$eval('[aria-label="დარეკვა ფილიალში"] a[href^="tel:"]', (a) => a.length)) === 4);
      await page.keyboard.press('Escape');
      await wait(500);
      await page.evaluate(() => document.querySelector('div.fixed.bottom-0 a[href="/booking"]').click());
      await at(page, '/booking');
      check('mobile: fixed "ჩაწერა" bar button opens the booking page', Boolean(await page.waitForSelector('#booking input[name="booking-method"]', { timeout: 5000 })));
      await page.evaluate(() => document.getElementById('booking').scrollIntoView());
      await wait(1200);
      check('mobile: bar steps aside on the booking form', !(await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'დარეკვა'))));
    }
    await page.goto(APP + '/', { waitUntil: 'networkidle0' });
    await page.waitForSelector('#services');

    // ---- service page: opened from its card, prices only here
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => document.querySelector('#services a[href="/services/laser-epilation"]').click());
    await at(page, '/services/laser-epilation');
    await wait(800);
    let st = await text(page);
    check(`${name}: card opens its service page at the top`, (await page.$eval('h1', (h) => h.textContent)) === 'ლაზერული ეპილაცია' && (await page.evaluate(() => window.scrollY)) < 5);
    check(`${name}: service page lists its services with prices`, st.includes('სხეული სრულად') && st.includes('ზურგი მთლიანად') && st.includes('70 ₾') && st.includes('ფასები მითითებულია ლარში'));
    check(`${name}: service page has a booking button (no link away)`, await page.evaluate(() => [...document.querySelectorAll('main button')].some((b) => b.textContent.trim() === 'ჯავშნის მოთხოვნა')) && !(await page.$('main a[href^="/booking"]')));
    const chips = await page.$$eval('[data-chip]', (a) => a.map((x) => [x.getAttribute('href'), x.getAttribute('aria-current')]));
    check(`${name}: 8 category links, current one marked`, chips.length === 8 && chips.filter((c) => c[1] === 'page').map((c) => c[0]).join() === '/services/laser-epilation', JSON.stringify(chips));
    await page.screenshot({ path: join(OUT, `public-${name}-service.png`) });
    await page.screenshot({ path: join(OUT, `public-${name}-service-full.png`), fullPage: true });
    check(`${name}: service page — no horizontal overflow`, await noOverflow(page));
    await page.evaluate(() => document.querySelector('[data-chip][href="/services/hair"]').click());
    await at(page, '/services/hair');
    await wait(800);
    st = await text(page);
    check(`${name}: category link switches page (fixed / range / from prices)`, (await page.$eval('h1', (h) => h.textContent)) === 'თმის მომსახურება' && st.includes('მამაკაცის თმის შეჭრა') && st.includes('30–35 ₾') && st.includes('70 ₾-დან') && !st.includes('სხეული სრულად'));
    await page.goto(APP + '/services/aesthetics', { waitUntil: 'networkidle0' });
    await page.waitForSelector('h1');
    st = await text(page);
    check(`${name}: service page opens directly from its URL`, st.includes('კოლაგენ სტიმულატორები') && st.includes('500–1000 ₾'));
    await clickText(page, 'main a', 'ყველა მომსახურება');
    await at(page, '/#services');
    await wait(800);
    check(`${name}: "all services" returns to the home services section`, await page.evaluate(() => { const r = document.getElementById('services').getBoundingClientRect(); return r.top < 120 && r.bottom > 0; }));
    {
      const href = featuredHrefs[0];
      await page.evaluate((h) => document.querySelector(`#services a[href="${h}"]`).click(), href);
      await at(page, href);
      await wait(900);
      const row = await page.evaluate((id) => { const el = document.getElementById(id); if (!el) return null; const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight, text: el.innerText }; }, href.split('#')[1]);
      check(`${name}: featured service opens at its own row with the price`, row && row.top >= 0 && row.bottom <= row.h && /₾/.test(row.text), JSON.stringify(row));
    }
    await page.goto(APP + '/services/no-such-service', { waitUntil: 'networkidle0' });
    await at(page, '/#services');
    check(`${name}: unknown service URL goes to the services section`, true);

    // ---- gallery page
    await page.goto(APP + '/', { waitUntil: 'networkidle0' });
    await page.waitForSelector('#services');
    await navTo('გალერეა');
    await at(page, '/gallery');
    await page.waitForSelector('#gallery [aria-label^="გახსნა:"] img');
    check(`${name}: gallery link opens the gallery page`, (await page.$eval('h1', (h) => h.textContent)) === 'ჩვენი ნამუშევრები');
    if (name === 'desktop') check('desktop: navbar marks the open page', (await page.$$eval('header nav a[aria-current="page"]', (a) => a.map((x) => x.textContent))).join() === 'გალერეა');
    await scrollThrough(page);
    await wait(600);
    const srcs = await page.$$eval('#gallery [aria-label^="გახსნა:"] img', (im) => im.map((i) => new URL(i.src).pathname));
    check(`${name}: all ${galleryRows.length} gallery photos on the page, original files`, srcs.length === galleryRows.length && galleryRows.every((g) => srcs.includes(g.image_url)), `${srcs.length}/${galleryRows.length}`);
    const crops = await page.$$eval('#gallery [aria-label^="გახსნა:"]', (bs) => bs.map((b) => { const i = b.querySelector('img'); const r = b.getBoundingClientRect(); return i.naturalWidth ? Math.abs(r.width / r.height - i.naturalWidth / i.naturalHeight) : 0; }));
    check(`${name}: photos shown uncropped (tile = photo proportions)`, crops.every((d) => d < 0.03), JSON.stringify(crops.filter((d) => d >= 0.03)));
    await clickText(page, '#gallery button[aria-pressed]', 'ფრჩხილის მომსახურება');
    await wait(1200);
    const nails = galleryRows.filter((g) => g.category_id === nailsId).length;
    check(`${name}: category filter (${nails} nail photos)`, (await page.$$eval('#gallery [aria-label^="გახსნა:"]', (b) => b.length)) === nails);
    await clickText(page, '#gallery button[aria-pressed]', 'ყველა');
    await wait(1200);
    await scrollThrough(page);
    await page.screenshot({ path: join(OUT, `public-${name}-gallery.png`), fullPage: true });
    check(`${name}: gallery — no horizontal overflow`, await noOverflow(page));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => document.querySelector('#gallery [aria-label^="გახსნა:"]').click());
    await page.waitForSelector('[role="dialog"] figure img');
    await wait(700);
    const lb = await page.evaluate(() => { const i = document.querySelector('[role="dialog"] figure img'); return { src: new URL(i.src).pathname, w: i.getBoundingClientRect().width, nw: i.naturalWidth, counter: document.querySelector('[role="dialog"]').innerText, focus: document.activeElement?.getAttribute('aria-label') }; });
    check(`${name}: lightbox opens the photo, never upscaled`, lb.nw > 0 && lb.w <= lb.nw + 0.5 && lb.counter.includes(`1 / ${galleryRows.length}`) && lb.focus === 'დახურვა', JSON.stringify(lb));
    await page.screenshot({ path: join(OUT, `public-${name}-lightbox.png`) });
    if (name === 'mobile') {
      await page.touchscreen.touchStart(320, 420);
      await page.touchscreen.touchMove(60, 425);
      await page.touchscreen.touchEnd();
    } else await page.keyboard.press('ArrowRight');
    await wait(600);
    check(`${name}: lightbox ${name === 'mobile' ? 'swipe' : 'arrow key'} → next photo`, (await page.$eval('[role="dialog"]', (d) => d.innerText)).includes(`2 / ${galleryRows.length}`));
    await page.click('[role="dialog"] button[aria-label="შემდეგი"]');
    await wait(600);
    check(`${name}: lightbox next button`, (await page.$eval('[role="dialog"]', (d) => d.innerText)).includes(`3 / ${galleryRows.length}`));
    await page.keyboard.press('Escape');
    await wait(700);
    check(`${name}: Escape closes the lightbox`, !(await page.$('[role="dialog"] figure')));

    // ---- contact page
    await navTo('კონტაქტი');
    await at(page, '/contact');
    await page.waitForSelector('#contact form');
    const ct = await text(page);
    check(`${name}: contact link opens the contact page`, (await page.$eval('h1', (h) => h.textContent)) === 'გელოდებით');
    check(`${name}: contact page — both branches, addresses, tel: links`, ct.includes('T&L — ნაძალადევის ფილიალი') && ct.includes('T&L — დიდი დიღმის ფილიალი') && ct.includes('ც. დადიანის გამზირი 105') && ct.includes('პეტრე იბერის ქუჩა 4')
      && (await page.$$eval('#contact a[href^="tel:"]', (a) => a.map((x) => x.getAttribute('href')))).join(',') === 'tel:+995322694050,tel:+995599235400,tel:+995322694050,tel:+995596904050');
    {
      const maps = await page.$$eval('#contact iframe', (e) => e.map((x) => x.getAttribute('src')));
      check(`${name}: contact page — both branch maps embedded (0007)`, maps.join(',') === BRANCH_MAPS.join(',') && (await page.$$eval('#contact [aria-label="რუკის ადგილი"]', (e) => e.length)) === 0, JSON.stringify(maps));
    }
    await scrollThrough(page);
    await wait(1200);
    await page.screenshot({ path: join(OUT, `public-${name}-contact.png`), fullPage: true });
    check(`${name}: contact — no horizontal overflow`, await noOverflow(page));
    await page.goBack();
    await at(page, '/gallery');
    check(`${name}: browser Back returns to the gallery`, Boolean(await page.waitForSelector('#gallery', { timeout: 5000 })));
    await page.close();
  }

  // ------------------------------------------------------------ booking flow
  console.log('\nAppointment request (public form → database)');
  {
    const page = await newPage({ width: 1440, height: 900 });
    await page.goto(APP + '/booking', { waitUntil: 'networkidle0' });
    await page.waitForSelector('#booking input[name="booking-method"]');
    await clickText(page, '#booking label', 'ონლაინ ჯავშანი');
    await page.waitForSelector('#booking select');
    const svc = await q1(`select id from services where name = 'სადღესასწაულო ვარცხნილობა'`);
    const tomorrow = (await q1(`select ((now() at time zone 'Asia/Tbilisi')::date + 1)::text d`)).d;
    await clickText(page, '#booking button[type=submit]', 'მოთხოვნის გაგზავნა');
    await wait(200);
    check('client-side validation shows errors on empty submit', (await text(page)).includes('მიუთითეთ სახელი'));
    check('online form asks which branch (both listed)', (await page.$$('#booking input[name="online-branch"]')).length === 2 && (await text(page)).includes('აირჩიეთ ფილიალი'));
    await setReactValue(page, '#booking input[autocomplete=name]', 'ნინო ბერიძე');
    await setReactValue(page, '#booking input[type=tel]', '+995 555 12 34 56');
    await page.select('#booking select', svc.id);
    await page.evaluate(() => document.querySelector('#booking input[name="online-branch"]').click());
    await setReactValue(page, '#booking input[type=date]', tomorrow);
    await page.waitForFunction(() => [...document.querySelectorAll('#booking button')].some((b) => b.textContent === '12:00'));
    await page.evaluate(() => [...document.querySelectorAll('#booking button')].find((b) => b.textContent === '12:00').click());
    await setReactValue(page, '#booking textarea', 'გრძელი თმა მაქვს');
    await page.evaluate(() => document.querySelector('#booking').scrollIntoView());
    await wait(300);
    await page.screenshot({ path: join(OUT, 'public-booking-filled.png') });
    await clickText(page, '#booking button[type=submit]', 'მოთხოვნის გაგზავნა');
    await page.waitForFunction(() => document.body.innerText.includes('მოთხოვნა მიღებულია'), { timeout: 8000 });
    await page.screenshot({ path: join(OUT, 'public-booking-success.png') });
    const row = await q1(`select * from appointments where customer_name = 'ნინო ბერიძე'`);
    check('appointment stored with status "new"', row?.status === 'new' && row.service_name === 'თმის მომსახურება — სადღესასწაულო ვარცხნილობა' && row.branch_name === 'T&L — ნაძალადევის ფილიალი' && row.message === 'გრძელი თმა მაქვს', JSON.stringify(row));

    // second request for the same slot from another customer (allowed while pending)
    await clickText(page, 'button', 'ახალი მოთხოვნა');
    await setReactValue(page, '#booking input[autocomplete=name]', 'ანა გელაშვილი');
    await setReactValue(page, '#booking input[type=tel]', '599 11 22 33');
    await page.select('#booking select', svc.id);
    await page.evaluate(() => document.querySelector('#booking input[name="online-branch"]').click());
    await setReactValue(page, '#booking input[type=date]', tomorrow);
    await page.waitForFunction(() => [...document.querySelectorAll('#booking button')].some((b) => b.textContent === '12:00'));
    await page.evaluate(() => [...document.querySelectorAll('#booking button')].find((b) => b.textContent === '12:00').click());
    await clickText(page, '#booking button[type=submit]', 'მოთხოვნის გაგზავნა');
    await page.waitForFunction(() => document.body.innerText.includes('მოთხოვნა მიღებულია'), { timeout: 8000 });
    check('second pending request for same slot accepted', (await q1(`select count(*)::int n from appointments`)).n === 2);

    // contact form (its own page)
    await page.goto(APP + '/contact', { waitUntil: 'networkidle0' });
    await setReactValue(page, '#contact input[autocomplete=name]', 'თამარ ქავთარაძე');
    await setReactValue(page, '#contact input[type=email]', 'tamar@example.com');
    await setReactValue(page, '#contact textarea', 'გამარჯობა! კვირას მუშაობთ?');
    await clickText(page, '#contact button[type=submit]', 'გაგზავნა');
    await page.waitForFunction(() => document.body.innerText.includes('შეტყობინება გაიგზავნა'), { timeout: 8000 });
    check('contact message stored', (await q1(`select count(*)::int n from contact_messages where email = 'tamar@example.com'`)).n === 1);
    await page.close();
  }

  // ------------------------------------------------------------ booking methods
  console.log('\nBooking on service pages (several options → Book Now → modal · online / WhatsApp)');
  {
    const tomorrow = (await q1(`select ((now() at time zone 'Asia/Tbilisi')::date + 1)::text d`)).d;
    const day = Number(tomorrow.slice(8));
    const gel = await q1(`select id from services where name = 'მანიკური გელ-ლაქით'`);
    // A second price option for one service, so options (not just services) have to travel along.
    const variant = await q1(`insert into pricing (service_id, label, price, price_type, currency, is_public, is_demo, sort_order)
      values ($1, 'გრძელი ფრჩხილი', 40, 'fixed', 'GEL', true, false, 2) returning id`, [gel.id]);
    const D = '[role="dialog"]';
    const GREEN = 'rgb(5, 150, 105)';
    const ROW = 'main li input[type=checkbox]';
    const modal = (page) => page.evaluate((D) => {
      const dlg = document.querySelector(D);
      if (!dlg) return null;
      const overlay = dlg.parentElement;
      const r = dlg.getBoundingClientRect();
      const os = getComputedStyle(overlay);
      return {
        path: location.pathname,
        head: dlg.querySelector('header')?.innerText ?? '',
        listed: [...dlg.querySelectorAll('header [aria-label="არჩეული მომსახურებები"] li')].map((l) => l.innerText.replace(/\s+/g, ' ')),
        blur: (os.backdropFilter || os.webkitBackdropFilter || '').includes('blur'),
        dim: Number((os.backgroundColor.match(/[\d.]+\)$/) ?? ['0'])[0].replace(')', '')),
        radius: parseFloat(getComputedStyle(dlg).borderTopLeftRadius),
        centered: Math.abs(r.left + r.width / 2 - innerWidth / 2) < 2 && Math.abs(r.top + r.height / 2 - innerHeight / 2) < 2,
        inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight,
        bodyLocked: getComputedStyle(document.body).overflow === 'hidden',
        close: Boolean(dlg.querySelector('button[aria-label="დახურვა"]')),
      };
    }, D);
    const methods = (page) => page.evaluate((D) => {
      const root = document.querySelector(D) ?? document.querySelector('#booking');
      const inputs = [...root.querySelectorAll('input[name="booking-method"]')];
      return {
        checked: inputs.filter((i) => i.checked).map((i) => i.value),
        indicators: inputs.map((i) => [...i.closest('label').querySelectorAll('[data-indicator]')].map((x) => getComputedStyle(x).backgroundColor)),
        radiosHidden: inputs.every((i) => i.getBoundingClientRect().width <= 1),
        forms: [...root.querySelectorAll('form')].map((f) => f.getAttribute('aria-label')),
      };
    }, D);
    // Chosen rows on the current service page, with the colour of their check mark.
    const chosenRows = (page) => page.evaluate((ROW) => [...document.querySelectorAll(ROW)].map((i) => {
      const mark = i.closest('label').querySelector('span.rounded-full.bg-emerald-600');
      const r = mark?.getBoundingClientRect();
      return { on: i.checked, text: i.closest('label').innerText.replace(/\s+/g, ' '), mark: mark && r.width > 0 && getComputedStyle(mark).transform !== 'matrix(0, 0, 0, 0, 0, 0)' ? getComputedStyle(mark).backgroundColor : null, box: i.getBoundingClientRect().width };
    }), ROW);
    const toggleRow = async (page, label) => {
      await page.evaluate((ROW, label) => { const i = [...document.querySelectorAll(ROW)].find((x) => x.closest('label').innerText.includes(label)); i.closest('label').scrollIntoView({ block: 'center' }); }, ROW, label);
      await wait(250);
      await page.evaluate((ROW, label) => [...document.querySelectorAll(ROW)].find((x) => x.closest('label').innerText.includes(label)).closest('label').click(), ROW, label);
      await wait(450);
    };
    const bookNow = (page) => page.$('button[aria-label^="დაჯავშნა"]');
    const barText = async (page) => (await (await bookNow(page))?.evaluate((b) => b.innerText.replace(/\s+/g, ' '))) ?? '';
    const callBar = (page) => page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'დარეკვა' && b.getClientRects().length));
    const goChip = async (page, slug) => {
      await page.evaluate((slug) => document.querySelector(`[data-chip][href="/services/${slug}"]`).click(), slug);
      await page.waitForFunction((slug) => location.pathname === `/services/${slug}`, {}, slug);
      await wait(700);
    };
    const fillDetails = async (page, root) => {
      await setReactValue(page, `${root} input[autocomplete=name]`, 'ლიკა ტესტი');
      await setReactValue(page, `${root} input[type=tel]`, '+995 577 00 11 22');
      // online form: pick the first branch (the WhatsApp form picks its branch separately)
      await page.evaluate((root) => document.querySelector(`${root} input[name="online-branch"]`)?.click(), root);
      await setReactValue(page, `${root} input[type=date]`, tomorrow);
      await page.waitForFunction((root) => [...document.querySelectorAll(`${root} button`)].some((b) => b.textContent === '15:00' && !b.disabled), {}, root);
      await page.evaluate((root) => [...document.querySelectorAll(`${root} button`)].find((b) => b.textContent === '15:00').click(), root);
    };

    for (const [name, vp, branchLabel, number, picks] of [
      // several options from different categories
      ['desktop', { width: 1440, height: 900 }, 'დიდი დიღმის', '995596904050', [['nails', 'გრძელი ფრჩხილი'], ['nails', 'კლასიკური მანიკური'], ['hair', 'ქალის თმის შეჭრა']]],
      // a single option, as before
      ['tablet', { width: 820, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'ნაძალადევის', '995599235400', [['nails', 'გრძელი ფრჩხილი']]],
      ['mobile', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'დიდი დიღმის', '995596904050', [['nails', 'გრძელი ფრჩხილი'], ['hair', 'ქალის თმის შეჭრა']]],
    ]) {
      const page = await newPage(vp);
      // Record WhatsApp redirects instead of leaving the page.
      await page.evaluateOnNewDocument(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return {}; }; });
      const opened = () => page.evaluate(() => window.__opened);

      // 1. Service page: options are check boxes; nothing chosen yet
      await page.goto(APP + '/services/nails', { waitUntil: 'networkidle0' });
      await page.waitForSelector('h1');
      let rows = await chosenRows(page);
      check(`${name}: every service option is a check box (13 services + 1 extra option), none shown as a circle`, rows.length === 14 && rows.every((r) => !r.on && !r.mark && r.box <= 1), JSON.stringify(rows.filter((r) => r.on || r.mark)));
      check(`${name}: no "Book Now" before an option is chosen`, !(await bookNow(page)));

      // 2. Choose the options (across categories)
      for (const [slug, label] of picks) {
        if ((await page.evaluate(() => location.pathname)) !== `/services/${slug}`) await goChip(page, slug);
        await toggleRow(page, label);
      }
      rows = await chosenRows(page);
      const here = picks.filter(([slug]) => slug === picks[picks.length - 1][0]).map(([, l]) => l);
      check(`${name}: each chosen option has its own green check`, rows.filter((r) => r.on).length === here.length && rows.filter((r) => r.on).every((r) => r.mark === GREEN && here.some((l) => r.text.includes(l))), JSON.stringify(rows.filter((r) => r.on)));
      let bar = await barText(page);
      check(`${name}: fixed "Book Now" shows ${picks.length === 1 ? 'the chosen option' : `all ${picks.length} options`}`, picks.length === 1 ? bar.includes('მანიკური გელ-ლაქით · გრძელი ფრჩხილი') && bar.includes('40 ₾') : bar.includes(`არჩეულია ${picks.length} მომსახურება`) && picks.every(([, l]) => bar.includes(l)), bar);
      if (name !== 'desktop') check(`${name}: call bar steps aside for "Book Now"`, !(await callBar(page)));

      if (name === 'desktop') {
        // Choices survive moving between categories and pages, and a reload.
        await goChip(page, 'nails');
        rows = await chosenRows(page);
        check('desktop: nail choices still checked after visiting another category', rows.filter((r) => r.on).map((r) => r.text).join('|').includes('გრძელი ფრჩხილი') && rows.filter((r) => r.on).length === 2);
        await page.click('header a[href="/gallery"]');
        await page.waitForFunction(() => location.pathname === '/gallery');
        await page.goBack();
        await page.waitForFunction(() => location.pathname === '/services/nails');
        await wait(600);
        await page.reload({ waitUntil: 'networkidle0' });
        await page.waitForSelector('h1');
        await wait(600);
        check('desktop: choices kept after another page and a reload', (await chosenRows(page)).filter((r) => r.on).length === 2 && (await barText(page)).includes('არჩეულია 3 მომსახურება'));
        // Clicking a chosen option clears it; choosing it again adds it back once.
        await toggleRow(page, 'კლასიკური მანიკური');
        check('desktop: clicking a chosen option deselects it', (await chosenRows(page)).filter((r) => r.on).length === 1 && (await barText(page)).includes('არჩეულია 2 მომსახურება'));
        await toggleRow(page, 'კლასიკური მანიკური');
        check('desktop: choosing it again adds it once (no duplicates)', (await barText(page)).includes('არჩეულია 3 მომსახურება'));
        await page.screenshot({ path: join(OUT, 'modal-desktop-1-book-now.png') });
      } else await page.screenshot({ path: join(OUT, `modal-${name}-1-book-now.png`) });

      // 3. Book Now → modal on the same page, dark blurred overlay, all chosen services
      const path = await page.evaluate(() => location.pathname);
      const scrollBefore = await page.evaluate(() => window.scrollY);
      await (await bookNow(page)).click();
      await page.waitForSelector(D);
      await wait(700);
      let m = await modal(page);
      check(`${name}: "Book Now" opens a modal on the same page`, m && m.path === path, JSON.stringify(m));
      check(`${name}: modal — dark blurred overlay, rounded, centred, X button`, m && m.blur && m.dim >= 0.5 && m.radius >= 16 && m.centered && m.inside && m.close, JSON.stringify(m));
      check(`${name}: modal shows every chosen service and option with its price`, picks.length === 1
        ? m.head.includes('მანიკური გელ-ლაქით') && m.head.includes('გრძელი ფრჩხილი') && m.head.includes('40 ₾')
        : m.listed.length === picks.length && picks.every(([, l]) => m.listed.some((x) => x.includes(l))) && m.listed.some((x) => x.includes('40 ₾')), JSON.stringify(m.listed.length ? m.listed : m.head));
      await page.mouse.move(4, Math.round(vp.height / 2));
      await page.mouse.wheel({ deltaY: 700 });
      await wait(400);
      check(`${name}: page behind does not scroll`, m.bodyLocked && (await page.evaluate(() => window.scrollY)) === scrollBefore);
      let ms = await methods(page);
      check(`${name}: "Choose Your Booking Method" with no circles until one is chosen`, (await page.$eval(D, (d) => d.innerText)).includes('აირჩიეთ ჯავშნის მეთოდი') && ms.checked.length === 0 && ms.indicators.flat().length === 0 && ms.radiosHidden && ms.forms.length === 0, JSON.stringify(ms));
      await page.screenshot({ path: join(OUT, `modal-${name}-2-choose.png`) });

      // 4. Online booking
      await clickText(page, `${D} label`, 'ონლაინ ჯავშანი');
      await wait(700);
      ms = await methods(page);
      check(`${name}: online chosen → green check on it only, online form only`, ms.checked.join() === 'online' && JSON.stringify(ms.indicators) === JSON.stringify([[GREEN], []]) && ms.forms.join() === 'ონლაინ ჯავშანი', JSON.stringify(ms));
      check(`${name}: online form in the modal — same fields, services not asked again`, await page.evaluate((D) => {
        const f = document.querySelector(`${D} form`);
        return Boolean(f.querySelector('input[autocomplete=name]') && f.querySelector('input[type=tel]') && f.querySelector('input[type=date]') && f.querySelector('textarea')) && !f.querySelector('select');
      }, D));
      await clickText(page, `${D} button[type=submit]`, 'მოთხოვნის გაგზავნა');
      await wait(300);
      check(`${name}: online validation works in the modal`, (await page.$eval(D, (d) => d.innerText)).includes('მიუთითეთ სახელი'));
      await page.screenshot({ path: join(OUT, `modal-${name}-3-online.png`) });
      await setReactValue(page, `${D} input[autocomplete=name]`, 'ლიკა ტესტი');
      await setReactValue(page, `${D} input[type=tel]`, '+995 577 00 11 22');

      // 5. WhatsApp booking
      await clickText(page, `${D} label`, 'WhatsApp-ით ჯავშანი');
      await wait(700);
      ms = await methods(page);
      check(`${name}: switching moves the green check to WhatsApp, WhatsApp form only`, ms.checked.join() === 'whatsapp' && JSON.stringify(ms.indicators) === JSON.stringify([[], [GREEN]]) && ms.forms.join() === 'WhatsApp ჯავშანი', JSON.stringify(ms));
      const wf = await page.evaluate((D) => {
        const f = document.querySelector(`${D} form`);
        const date = f.querySelector('input[type=date]');
        const branch = f.querySelector('input[name="booking-branch"]');
        return {
          kept: [f.querySelector('input[autocomplete=name]').value, f.querySelector('input[type=tel]').value].join('|'),
          branchAfterDetails: Boolean(date && branch && date.compareDocumentPosition(branch) & Node.DOCUMENT_POSITION_FOLLOWING),
          branches: [...f.querySelectorAll('input[name="booking-branch"]')].map((i) => i.closest('label').innerText.replace(/\s+/g, ' ')),
          maps: f.querySelectorAll('input[name="booking-branch"] ~ a[href*="google.com/maps"]').length,
          noSelect: !f.querySelector('select'),
        };
      }, D);
      check(`${name}: WhatsApp form keeps name / phone, services not asked again`, wf.kept === 'ლიკა ტესტი|+995 577 00 11 22' && wf.noSelect, JSON.stringify(wf));
      check(`${name}: branch choice comes after the details, both branches with address and map`, wf.branchAfterDetails && wf.branches.length === 2 && wf.branches[0].includes('ნაძალადევის') && wf.branches[0].includes('დადიანის გამზირი 105') && wf.branches[1].includes('დიდი დიღმის') && wf.branches[1].includes('პეტრე იბერის ქუჩა 4') && wf.maps === 2, JSON.stringify(wf));
      await fillDetails(page, D);
      await clickText(page, `${D} button[type=submit]`, 'WhatsApp-ში გაგზავნა');
      await wait(300);
      check(`${name}: branch is mandatory`, (await page.$eval(D, (d) => d.innerText)).includes('აირჩიეთ ფილიალი') && (await opened()).length === 0);
      await clickText(page, `${D} label`, branchLabel);
      await wait(500);
      check(`${name}: chosen branch gets the green check`, await page.evaluate((D) => [...document.querySelectorAll(`${D} input[name="booking-branch"]`)].filter((i) => i.closest('label').querySelector('[data-indicator]')).length === 1, D));
      await page.evaluate((D) => document.querySelector(`${D} input[name="booking-branch"]`).closest('fieldset').scrollIntoView({ block: 'center' }), D);
      await wait(400);
      await page.screenshot({ path: join(OUT, `modal-${name}-4-whatsapp.png`) });
      check(`${name}: modal — no horizontal overflow`, await noOverflow(page) && (await modal(page)).inside);
      await clickText(page, `${D} button[type=submit]`, 'WhatsApp-ში გაგზავნა');
      await page.waitForFunction((D) => document.querySelector(D)?.innerText.includes('WhatsApp გაიხსნა'), { timeout: 5000 }, D);
      const wa = (await opened())[0] ?? '';
      const msg = wa ? new URL(wa).searchParams.get('text') : '';
      check(`${name}: WhatsApp opens the ${branchLabel} branch's own number`, wa.startsWith(`https://wa.me/${number}?text=`), wa);
      const common = [`ფილიალი: T&L — ${branchLabel}`, `თარიღი: ${day} `, 'დრო: 15:00', 'სახელი: ლიკა ტესტი', 'ტელეფონი: +995 577 00 11 22'];
      const services = picks.length === 1
        ? ['მომსახურება: ფრჩხილის მომსახურება — მანიკური გელ-ლაქით', 'ვარიანტი: გრძელი ფრჩხილი', 'ფასი: 40 ₾']
        : ['მომსახურებები:', '1. ფრჩხილის მომსახურება — მანიკური გელ-ლაქით · გრძელი ფრჩხილი — 40 ₾', ...picks.slice(1).map(([, l], n) => `${n + 2}. `), ...picks.slice(1).map(([, l]) => l)];
      check(`${name}: message has name, phone, ${picks.length === 1 ? 'service, option' : `all ${picks.length} services with options`}, date, time and branch`, [...common, ...services].every((l) => msg.includes(l)), msg);
      await wait(800);
      await page.screenshot({ path: join(OUT, `modal-${name}-5-whatsapp-sent.png`) });

      // 6. Closing: X, Escape, click outside — the choices stay on the page
      await page.click(`${D} header button[aria-label="დახურვა"]`);
      await wait(600);
      check(`${name}: X closes the modal, page scrolls again, choices kept`, !(await page.$(D)) && (await page.evaluate(() => getComputedStyle(document.body).overflow)) !== 'hidden' && Boolean(await bookNow(page)));
      await (await bookNow(page)).click();
      await page.waitForSelector(D);
      await wait(500);
      await page.keyboard.press('Escape');
      await wait(600);
      check(`${name}: Escape closes the modal`, !(await page.$(D)));
      await (await bookNow(page)).click();
      await page.waitForSelector(D);
      await wait(500);
      await page.mouse.click(6, 6);
      await wait(600);
      check(`${name}: clicking outside closes the modal`, !(await page.$(D)) && (await page.evaluate(() => location.pathname)) === path);

      if (name === 'desktop') {
        // Removing one service in the modal, then booking online: every remaining option goes with the request.
        await (await bookNow(page)).click();
        await page.waitForSelector(D);
        await wait(500);
        await page.click(`${D} button[aria-label="წაშლა: კლასიკური მანიკური"]`);
        await wait(500);
        m = await modal(page);
        check('desktop: a service can be removed from the modal list', m.listed.length === 2 && !m.listed.some((x) => x.includes('კლასიკური')), JSON.stringify(m.listed));
        await clickText(page, `${D} label`, 'ონლაინ ჯავშანი');
        await wait(600);
        await fillDetails(page, D);
        await clickText(page, `${D} button[type=submit]`, 'მოთხოვნის გაგზავნა');
        await page.waitForFunction((D) => document.querySelector(D)?.innerText.includes('მოთხოვნა მიღებულია'), { timeout: 8000 }, D);
        const appt = await q1(`select * from appointments where customer_name = 'ლიკა ტესტი'`);
        check('online request from the modal includes every chosen service and option', appt?.service_name === 'ფრჩხილის მომსახურება — მანიკური გელ-ლაქით · გრძელი ფრჩხილი; თმის მომსახურება — ქალის თმის შეჭრა'
          && appt.service_items?.length === 2 && appt.service_items[0].price_id === variant.id && String(appt.preferred_time).startsWith('15:00') && appt.branch_name === 'T&L — ნაძალადევის ფილიალი', JSON.stringify(appt));
        await db.query(`delete from appointments where customer_name = 'ლიკა ტესტი'`);
        await clickText(page, `${D} button`, 'დახურვა');
        await wait(700);
        check('after booking, closing the modal clears the choice', !(await page.$(D)) && !(await bookNow(page)) && (await chosenRows(page)).every((r) => !r.on));
      }
      await page.close();
    }

    // The /booking page (general "ჩაწერა" buttons) shows the same choice; services can be added / removed there.
    {
      const page = await newPage({ width: 1440, height: 900 });
      await page.evaluateOnNewDocument(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return {}; }; });
      await page.goto(APP + '/services/nails', { waitUntil: 'networkidle0' });
      await page.waitForSelector('h1');
      await toggleRow(page, 'გრძელი ფრჩხილი');
      await page.click('header a[href="/booking"]');
      await page.waitForSelector('#booking input[name="booking-method"]');
      let ms = await methods(page);
      check('booking page: no method preselected, no circles, no form', ms.checked.length === 0 && ms.indicators.flat().length === 0 && ms.forms.length === 0, JSON.stringify(ms));
      check('booking page: shows the options chosen on the service pages', (await text(page)).includes('ფრჩხილის მომსახურება — მანიკური გელ-ლაქით · გრძელი ფრჩხილი'));
      await clickText(page, '#booking label', 'WhatsApp-ით ჯავშანი');
      await wait(600);
      ms = await methods(page);
      check('booking page: WhatsApp chosen → green check, WhatsApp form', JSON.stringify(ms.indicators) === JSON.stringify([[], [GREEN]]) && ms.forms.join() === 'WhatsApp ჯავშანი', JSON.stringify(ms));
      const listed = () => page.$$eval('#booking [aria-label="არჩეული მომსახურებები"] li', (l) => l.map((x) => x.innerText.replace(/\s+/g, ' ')));
      const hairCut = await q1(`select id from services where name = 'ქალის თმის შეჭრა'`);
      await page.select('#booking select', hairCut.id);
      await wait(300);
      await page.select('#booking select', hairCut.id);
      await wait(300);
      let l = await listed();
      check('booking page: another service can be added, and only once', l.length === 2 && l.filter((x) => x.includes('ქალის თმის შეჭრა')).length === 1, JSON.stringify(l));
      await page.screenshot({ path: join(OUT, 'booking-desktop-page.png') });
      await page.click('#booking button[aria-label="წაშლა: ქალის თმის შეჭრა"]');
      await wait(300);
      l = await listed();
      check('booking page: a service can be removed', l.length === 1 && l[0].includes('გრძელი ფრჩხილი'), JSON.stringify(l));
      await page.close();
    }

    // No branch with a WhatsApp number → the option is shown but cannot be chosen.
    const saved = (await db.query('select id, whatsapp from branches')).rows;
    await db.query('update branches set whatsapp = null');
    {
      const page = await newPage({ width: 1440, height: 900 });
      await page.goto(APP + '/booking', { waitUntil: 'networkidle0' });
      await page.waitForSelector('#booking input[name="booking-method"]');
      const off = await page.$eval('#booking input[value="whatsapp"]', (i) => i.disabled);
      check('WhatsApp option disabled while no branch has a WhatsApp number', off && (await text(page)).includes('WhatsApp-ის ნომერი ჯერ არ არის მითითებული'));
      await page.close();
    }
    for (const r of saved) await db.query('update branches set whatsapp = $2 where id = $1', [r.id, r.whatsapp]);

    // Database without migration 0008 (no whatsapp column): both branches are still
    // offered, each via its own mobile number from the phone list.
    await db.query('alter table branches rename column whatsapp to whatsapp_hidden');
    try {
      const page = await newPage({ width: 1440, height: 900 });
      await page.evaluateOnNewDocument(() => { window.open = (u) => { window.__wa = u; return {}; }; });
      await page.goto(APP + '/services/nails', { waitUntil: 'networkidle0' });
      await toggleRow(page, 'გრძელი ფრჩხილი');
      await page.click('header a[href="/booking"]');
      await page.waitForSelector('#booking input[name="booking-method"]');
      const on = await page.$eval('#booking input[value="whatsapp"]', (i) => !i.disabled);
      await clickText(page, '#booking label', 'WhatsApp-ით ჯავშანი');
      await wait(600);
      const nums = await page.$$eval('#booking [data-wa-number]', (n) => n.map((x) => x.innerText.trim()));
      check('old database: WhatsApp offered for both branches, each card shows its own number', on && nums.join() === '599 235 400,596 904 050', JSON.stringify({ on, nums }));
      for (const [label, number] of [['დიდი დიღმის', '995596904050'], ['ნაძალადევის', '995599235400']]) {
        await page.evaluate(() => { window.__wa = ''; });
        await fillDetails(page, '#booking');
        await clickText(page, '#booking label', label);
        await wait(400);
        await clickText(page, '#booking button[type=submit]', 'WhatsApp-ში გაგზავნა');
        await page.waitForFunction(() => window.__wa, { timeout: 5000 }).catch(() => {});
        const wa = await page.evaluate(() => window.__wa);
        check(`old database: WhatsApp goes to the ${label} branch's own number`, wa.startsWith(`https://wa.me/${number}?text=`), wa);
        await page.goto(APP + '/booking', { waitUntil: 'networkidle0' });
        await page.waitForSelector('#booking input[name="booking-method"]');
        await clickText(page, '#booking label', 'WhatsApp-ით ჯავშანი');
        await wait(600);
      }
      await page.close();
    } finally {
      await db.query('alter table branches rename column whatsapp_hidden to whatsapp');
    }
    await db.query('delete from pricing where id = $1', [variant.id]);
  }

  // ------------------------------------------------------------ spelling
  console.log('\nSpelling „ჩოლკა“');
  {
    const page = await newPage({ width: 1440, height: 900 });
    const seen = [];
    for (const p of ['/', '/services/hair', '/booking', '/gallery', '/contact']) {
      await page.goto(APP + p, { waitUntil: 'networkidle0' });
      await page.waitForSelector('h1');
      if (p === '/booking') {
        await clickText(page, '#booking label', 'ონლაინ ჯავშანი');
        await page.waitForSelector('#booking select');
      }
      seen.push([p, await page.evaluate(() => document.body.innerHTML)]);
    }
    check('no page says „ცოლკა“ (text, options or attributes)', seen.every(([, h]) => !h.includes('ცოლკ')), seen.filter(([, h]) => h.includes('ცოლკ')).map(([p]) => p).join(', '));
    check('hair page and booking list say „წინამოს (ჩოლკის) შეჭრა“', seen.find(([p]) => p === '/services/hair')[1].includes('წინამოს (ჩოლკის) შეჭრა') && seen.find(([p]) => p === '/booking')[1].includes('წინამოს (ჩოლკის) შეჭრა'));
    await page.close();
  }

  // ============================================================ ADMIN
  console.log('\nAdmin panel');
  const page = await newPage({ width: 1440, height: 900 });
  await page.goto(APP + '/admin', { waitUntil: 'networkidle0' });
  await page.waitForSelector('#email');
  check('/admin redirects to login when signed out', page.url().endsWith('/admin/login'));
  await page.screenshot({ path: join(OUT, 'admin-login.png') });

  await page.type('#email', ADMIN_EMAIL);
  await page.type('#password', 'wrong-password');
  await clickText(page, 'button[type=submit]', 'შესვლა');
  await page.waitForFunction(() => document.body.innerText.includes('ელ. ფოსტა ან პაროლი არასწორია'), { timeout: 5000 });
  check('wrong password rejected with Georgian message', true);

  await page.$eval('#password', (el) => (el.value = ''));
  await page.click('#password', { clickCount: 3 });
  await page.type('#password', ADMIN_PASSWORD);
  await clickText(page, 'button[type=submit]', 'შესვლა');
  await page.waitForFunction(() => document.body.innerText.includes('სულ მომსახურება'), { timeout: 8000 });
  await wait(1200);
  check('admin signs in and sees dashboard', true);
  const dash = await text(page);
  check('dashboard: no demo-price notice', !dash.includes('სადემონსტრაციო ფასები'));
  check('dashboard stats: 91 services, 2 pending, 1 new message', /91\s*\n\s*სულ მომსახურება/.test(dash) && /2\s*\n\s*მოლოდინში/.test(dash) && /1\s*\n\s*ახალი შეტყობინებები/.test(dash), dash.slice(0, 600));
  await page.screenshot({ path: join(OUT, 'admin-dashboard.png'), fullPage: true });

  // ---- services
  await page.goto(APP + '/admin/services', { waitUntil: 'networkidle0' });
  await page.waitForSelector('table');
  await page.screenshot({ path: join(OUT, 'admin-services.png'), fullPage: true });
  // add a service with image + price
  await clickText(page, 'button', 'ახალი მომსახურება');
  await page.waitForSelector('#s-name');
  await page.type('#s-name', 'კერატინით აღდგენა');
  await page.type('#s-desc', 'თმის ღრმა აღდგენა და ბზინვარება.');
  await page.type('#s-dur', '120');
  await page.type('#s-price', '180');
  await page.type('#s-promo', '150');
  await page.evaluate(() => document.querySelector('[role=dialog] button[role=switch][aria-label="ფასდაკლება ჩართულია"]').click());
  const [chooser] = await Promise.all([page.waitForFileChooser(), page.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.includes('აირჩიეთ ან ჩააგდეთ')).click())]);
  await chooser.accept([join(ROOT, 'public/images/nails-french.jpg')]);
  await wait(300);
  await page.screenshot({ path: join(OUT, 'admin-service-modal.png') });
  await clickText(page, '[role=dialog] button', 'შენახვა');
  await page.waitForFunction(() => document.body.innerText.includes('მომსახურება დაემატა'), { timeout: 8000 });
  const ns = await q1(`select s.*, p.price, p.promo_price, p.discount_enabled from services s join pricing p on p.service_id = s.id where s.name = 'კერატინით აღდგენა'`);
  check('service added with price, promo & discount', ns && Number(ns.price) === 180 && Number(ns.promo_price) === 150 && ns.discount_enabled === true, JSON.stringify(ns));
  check('service image uploaded to storage', ns?.image_path?.startsWith('services/') && storage.has(ns.image_path));
  // deactivate a service via toggle
  const before = await q1(`select is_active from services where name = 'პედიკური'`);
  await page.evaluate(() => {
    const tr = [...document.querySelectorAll('tbody tr')].find((r) => r.querySelector('p.font-medium')?.textContent === 'პედიკური');
    tr.querySelector('button[role=switch]').click();
  });
  await wait(600);
  check('service deactivated via toggle', before.is_active === true && (await q1(`select is_active from services where name = 'პედიკური'`)).is_active === false);
  // feature + reorder
  const firstBefore = await q1(`select name from services order by sort_order limit 1`);
  await page.evaluate(() => document.querySelectorAll('tbody tr')[1].querySelector('button[aria-label="ზემოთ"]').click());
  await wait(600);
  const firstAfter = await q1(`select name from services order by sort_order limit 1`);
  check('services reordered', firstBefore.name !== firstAfter.name, `${firstBefore.name} → ${firstAfter.name}`);
  // delete the new service
  await page.evaluate(() => [...document.querySelectorAll('tbody tr')].find((r) => r.querySelector('p.font-medium')?.textContent === 'კერატინით აღდგენა').querySelector('button[aria-label="წაშლა"]').click());
  await page.waitForSelector('[role=dialog]');
  await wait(300);
  await page.screenshot({ path: join(OUT, 'admin-confirm-dialog.png') });
  await clickText(page, '[role=dialog] button', 'წაშლა');
  await page.waitForFunction(() => document.body.innerText.includes('მომსახურება წაიშალა'), { timeout: 5000 });
  check('service deleted (price cascaded, image removed)', (await q1(`select count(*)::int n from services where name = 'კერატინით აღდგენა'`)).n === 0 && !storage.has(ns.image_path));

  // ---- pricing
  await page.goto(APP + '/admin/pricing', { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.innerText.includes('ქალის თმის შეჭრა'));
  await page.screenshot({ path: join(OUT, 'admin-pricing.png'), fullPage: true });
  check('pricing admin: review banner for flagged prices', (await text(page)).includes('2 ფასი მონიშნულია გადასამოწმებლად'));
  await page.evaluate(() => {
    const block = [...document.querySelectorAll('.a-card > div')].find((d) => d.querySelector('span.font-medium')?.textContent === 'ქალის თმის შეჭრა');
    const el = block.querySelectorAll('input[type=number]')[0];
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '45');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.evaluate(() => {
    const block = [...document.querySelectorAll('.a-card > div')].find((d) => d.querySelector('span.font-medium')?.textContent === 'ქალის თმის შეჭრა');
    block.querySelectorAll('button[role=switch]')[3].click(); // mark for review
  });
  await wait(200);
  check('unsaved-changes bar appears', (await text(page)).includes('შეუნახავი ცვლილებები: 1'));
  // add a variant price
  await page.evaluate(() => {
    const block = [...document.querySelectorAll('.a-card > div')].find((d) => d.querySelector('span.font-medium')?.textContent === 'ქალის თმის შეჭრა');
    [...block.querySelectorAll('button')].find((b) => b.textContent.includes('ფასის დამატება')).click();
  });
  await wait(200);
  await page.evaluate(() => {
    const block = [...document.querySelectorAll('.a-card > div')].find((d) => d.querySelector('span.font-medium')?.textContent === 'ქალის თმის შეჭრა');
    const rows = block.querySelectorAll('.grid.items-end');
    const last = rows[rows.length - 1];
    const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    set(last.querySelector('input[placeholder="მაგ. გრძელი თმა"]'), 'გრძელი თმა');
    set(last.querySelectorAll('input[type=number]')[0], '60');
  });
  // change a fixed price into a range (წვერი: 10 → 10–20 ₾)
  await page.evaluate(() => {
    const block = [...document.querySelectorAll('.a-card > div')].find((d) => d.querySelector('span.font-medium')?.textContent === 'წვერი');
    const sel = block.querySelector('select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, 'range');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await wait(200);
  await page.evaluate(() => {
    const block = [...document.querySelectorAll('.a-card > div')].find((d) => d.querySelector('span.font-medium')?.textContent === 'წვერი');
    const el = block.querySelectorAll('input[type=number]')[1];
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '20');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(200);
  check('range preview shown in editor', (await text(page)).includes('10–20 ₾'));
  await clickText(page, 'button', 'შენახვა (3)');
  await page.waitForFunction(() => document.body.innerText.includes('ფასები შენახულია'), { timeout: 8000 });
  const hc = (await db.query(`select p.price, p.label, p.is_demo, p.needs_review from pricing p join services s on s.id = p.service_id where s.name = 'ქალის თმის შეჭრა' order by p.sort_order`)).rows;
  check('price edited, flagged and variant added', hc.length === 2 && Number(hc[0].price) === 45 && hc[0].is_demo === false && hc[0].needs_review === true && hc[1].label === 'გრძელი თმა' && Number(hc[1].price) === 60, JSON.stringify(hc));
  const beard = await q1(`select p.price_type, p.price, p.price_max from pricing p join services s on s.id = p.service_id where s.name = 'წვერი'`);
  check('price type changed to range (10–20)', beard.price_type === 'range' && Number(beard.price) === 10 && Number(beard.price_max) === 20, JSON.stringify(beard));
  // invalid promo blocked client-side (re-applied in case the list re-renders after the save above)
  let flagged = false;
  for (let i = 0; i < 15 && !flagged; i++) {
    await page.evaluate(() => {
      const block = [...document.querySelectorAll('.a-card > div')].find((d) => d.querySelector('span.font-medium')?.textContent === 'მანიკური გელ-ლაქით');
      const el = block?.querySelectorAll('input[type=number]')[1];
      if (!el || el.value === '999') return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '999');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await wait(300);
    flagged = (await text(page)).includes('აქციის ფასი < ძირითადი');
  }
  check('promo ≥ price flagged inline', flagged);
  await clickText(page, 'button', 'გაუქმება');

  // ---- gallery
  await page.goto(APP + '/admin/gallery', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.a-card img');
  const [gch] = await Promise.all([page.waitForFileChooser(), clickText(page, 'button', 'ფოტოების ატვირთვა')]);
  await gch.accept([join(ROOT, 'public/images/archive-curls.jpg'), join(ROOT, 'public/images/hair-long-layers.jpg')]);
  await page.waitForFunction(() => document.body.innerText.includes('ატვირთულია 2 ფოტო'), { timeout: 10000 });
  check('2 photos uploaded to storage & gallery', (await q1(`select count(*)::int n from gallery where storage_path like 'gallery/%'`)).n === 2);
  await wait(500);
  await page.screenshot({ path: join(OUT, 'admin-gallery.png'), fullPage: true });
  // edit: title, description, category
  await page.evaluate(() => [...document.querySelectorAll('.a-card button')].find((b) => b.textContent.includes('archive-curls')).click());
  await page.waitForSelector('#g-title');
  await setReactValue(page, '#g-title', 'არქივიდან — 2000-იანები');
  await setReactValue(page, '#g-desc', 'ჩვენი ადრეული ნამუშევარი.');
  const hairCat = await q1(`select id from service_categories where slug = 'hair'`);
  await page.select('#g-cat', hairCat.id);
  await clickText(page, '[role=dialog] button', 'შენახვა');
  await page.waitForFunction(() => document.body.innerText.includes('შენახულია'), { timeout: 5000 });
  const g = await q1(`select * from gallery where title = 'არქივიდან — 2000-იანები'`);
  check('gallery item edited (title, description, category)', g?.description === 'ჩვენი ადრეული ნამუშევარი.' && g.category_id === hairCat.id);
  // replace image
  await page.waitForFunction(() => [...document.querySelectorAll('.a-card button')].some((b) => b.textContent.includes('არქივიდან')), { timeout: 8000 });
  await page.evaluate(() => [...document.querySelectorAll('.a-card button')].find((b) => b.textContent.includes('არქივიდან')).click());
  await page.waitForSelector('#g-title');
  const oldPath = g.storage_path;
  await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog] button')].some((b) => b.textContent.includes('შეცვლა')), { timeout: 8000 });
  const [rch] = await Promise.all([page.waitForFileChooser(), page.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.includes('შეცვლა')).click())]);
  await rch.accept([join(ROOT, 'public/images/nails-butterfly.jpg')]);
  await wait(200);
  await clickText(page, '[role=dialog] button', 'შენახვა');
  await page.waitForFunction(() => document.body.innerText.includes('ფოტო შეიცვალა'), { timeout: 8000 });
  const g2 = await q1(`select storage_path from gallery where id = $1`, [g.id]);
  check('gallery image replaced (old file removed)', g2.storage_path !== oldPath && storage.has(g2.storage_path) && !storage.has(oldPath));
  // delete
  await page.waitForFunction(() => [...document.querySelectorAll('.a-card')].some((c) => c.innerText.includes('hair-long-layers') && c.querySelector('button[aria-label="წაშლა"]')), { timeout: 8000 });
  await page.evaluate(() => [...document.querySelectorAll('.a-card')].find((c) => c.innerText.includes('hair-long-layers')).querySelector('button[aria-label="წაშლა"]').click());
  await page.waitForSelector('[role=dialog]');
  await clickText(page, '[role=dialog] button', 'წაშლა');
  await page.waitForFunction(() => document.body.innerText.includes('ფოტო წაიშალა'), { timeout: 5000 });
  check('gallery photo deleted', (await q1(`select count(*)::int n from gallery where title = 'hair-long-layers'`)).n === 0);

  // ---- appointments
  await page.goto(APP + '/admin/appointments', { waitUntil: 'networkidle0' });
  await page.waitForSelector('tbody tr');
  await page.screenshot({ path: join(OUT, 'admin-appointments.png'), fullPage: true });
  await page.evaluate(() => [...document.querySelectorAll('tbody tr')].find((r) => r.innerText.includes('ნინო')).querySelector('button[aria-label="დადასტურება"]').click());
  await page.waitForFunction(() => document.body.innerText.includes('სტატუსი: დადასტურებული'), { timeout: 5000 });
  check('appointment confirmed', (await q1(`select status from appointments where customer_name = 'ნინო ბერიძე'`)).status === 'confirmed');
  await wait(600);
  check('conflicting pending request flagged "დრო უკვე დაკავებულია"', (await text(page)).includes('დრო უკვე დაკავებულია'));
  await page.evaluate(() => [...document.querySelectorAll('tbody tr')].find((r) => r.innerText.includes('ანა')).querySelector('button[aria-label="დადასტურება"]').click());
  await page.waitForFunction(() => document.body.innerText.includes('ამ დროზე უკვე არსებობს დადასტურებული ჯავშანი'), { timeout: 5000 });
  check('double-booking blocked in admin UI', (await q1(`select status from appointments where customer_name = 'ანა გელაშვილი'`)).status === 'new');
  await page.screenshot({ path: join(OUT, 'admin-appointments-conflict.png') });
  await page.waitForFunction(() => [...document.querySelectorAll('tbody tr')].some((r) => r.innerText.includes('ანა')));
  await page.evaluate(() => [...document.querySelectorAll('tbody tr')].find((r) => r.innerText.includes('ანა')).querySelector('button[aria-label="უარყოფა"]').click());
  await page.waitForFunction(() => document.body.innerText.includes('სტატუსი: უარყოფილი'), { timeout: 5000 });
  await page.waitForFunction(() => [...document.querySelectorAll('tbody tr')].some((r) => r.innerText.includes('ნინო') && r.querySelector('button[aria-label="დასრულება"]')));
  await page.evaluate(() => [...document.querySelectorAll('tbody tr')].find((r) => r.innerText.includes('ნინო')).querySelector('button[aria-label="დასრულება"]').click());
  await page.waitForFunction(() => document.body.innerText.includes('სტატუსი: დასრულებული'), { timeout: 5000 });
  check('reject & complete work', (await q1(`select string_agg(status, ',' order by customer_name) s from appointments`)).s === 'rejected,completed');
  // search + filter
  await page.type('input[type=search]', 'ანა');
  await wait(900);
  check('search by name filters list', (await page.$$('tbody tr')).length === 1);
  await page.goto(APP + '/admin/appointments?status=completed', { waitUntil: 'networkidle0' });
  await page.waitForSelector('tbody tr');
  check('status filter (?status=completed)', (await page.$$eval('tbody tr', (r) => r.map((x) => x.innerText))).every((t) => t.includes('დასრულებული')));
  // view details + delete
  await page.evaluate(() => document.querySelector('tbody tr button[aria-label="დეტალები"]').click());
  await page.waitForSelector('#note');
  await page.type('#note', 'კლიენტი კმაყოფილია');
  await clickText(page, '[role=dialog] button', 'შენიშვნის შენახვა');
  await page.waitForFunction(() => document.body.innerText.includes('შენიშვნა შენახულია'), { timeout: 5000 });
  await page.screenshot({ path: join(OUT, 'admin-appointment-detail.png') });
  check('admin note saved', (await q1(`select admin_note from appointments where customer_name = 'ნინო ბერიძე'`)).admin_note === 'კლიენტი კმაყოფილია');
  await clickText(page, '[role=dialog] button', 'წაშლა');
  await wait(300);
  await page.evaluate(() => [...document.querySelectorAll('[role=dialog]')].pop().querySelector('.a-btn-danger').click());
  await page.waitForFunction(() => document.body.innerText.includes('მოთხოვნა წაიშალა'), { timeout: 5000 });
  check('appointment deleted', (await q1(`select count(*)::int n from appointments`)).n === 1);

  // ---- messages
  await page.goto(APP + '/admin/messages', { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.innerText.includes('თამარ'));
  await clickText(page, 'li button', 'თამარ');
  await wait(600);
  await page.screenshot({ path: join(OUT, 'admin-messages.png') });
  check('opening a message marks it read', (await q1(`select is_read from contact_messages`)).is_read === true);
  await clickText(page, 'button', 'წაუკითხავად მონიშვნა');
  await wait(500);
  check('mark as unread', (await q1(`select is_read from contact_messages`)).is_read === false);
  await clickText(page, 'article button', 'წაშლა');
  await page.waitForSelector('.a-btn-danger');
  await page.click('.a-btn-danger');
  await page.waitForFunction(() => document.body.innerText.includes('შეტყობინება წაიშალა'), { timeout: 5000 });
  check('message deleted', (await q1(`select count(*)::int n from contact_messages`)).n === 0);

  // ---- settings
  await page.goto(APP + '/admin/settings', { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.innerText.includes('მთავარი ეკრანი'));
  await page.screenshot({ path: join(OUT, 'admin-settings.png'), fullPage: true });
  await page.evaluate(() => {
    const el = document.querySelector('input[maxlength="160"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'თქვენი სილამაზე — ჩვენი ხელოვნება');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const [hch] = await Promise.all([page.waitForFileChooser(), page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('შეცვლა')).click())]);
  await hch.accept([join(ROOT, 'public/images/hair-long-layers.jpg')]);
  await wait(200);
  await clickText(page, 'button', 'შენახვა');
  await page.waitForFunction(() => document.body.innerText.includes('პარამეტრები შენახულია'), { timeout: 8000 });
  const st = await q1(`select hero_title, hero_image_path from website_settings`);
  check('settings saved (hero title, hero image)', st.hero_title === 'თქვენი სილამაზე — ჩვენი ხელოვნება' && storage.has(st.hero_image_path));
  // invalid social URL blocked
  await page.evaluate(() => {
    const el = document.querySelectorAll('input[type=url]')[0];
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'facebook.com/x');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await clickText(page, 'button', 'შენახვა');
  await page.waitForFunction(() => document.body.innerText.includes('უნდა იწყებოდეს https://'), { timeout: 5000 });
  check('invalid social URL rejected', true);

  // ---- branches
  await page.goto(APP + '/admin/branches', { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => [...document.querySelectorAll('section.a-card input')].some((i) => i.value === 'T&L — დიდი დიღმის ფილიალი'));
  await page.screenshot({ path: join(OUT, 'admin-branches.png'), fullPage: true });
  check('branches page lists both branches', (await page.$$('section.a-card')).length === 2);
  await page.evaluate(() => {
    const card = [...document.querySelectorAll('section.a-card')][1];
    [...card.querySelectorAll('button')].find((b) => b.textContent.includes('ნომრის დამატება')).click();
  });
  await wait(200);
  await page.evaluate(() => {
    const card = [...document.querySelectorAll('section.a-card')][1];
    const tels = card.querySelectorAll('input[aria-label^="ტელეფონი"]');
    const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    set(tels[tels.length - 1], '+995 322 00 00 00');
  });
  await wait(200);
  await page.evaluate(() => [...[...document.querySelectorAll('section.a-card')][1].querySelectorAll('button')].find((b) => b.textContent.includes('შენახვა')).click());
  await page.waitForFunction(() => document.body.innerText.includes('ფილიალი შენახულია'), { timeout: 8000 });
  // Wait for the reload after saving (the card is no longer dirty), so it can't overwrite the next edit.
  await page.waitForFunction(() => [...[...document.querySelectorAll('section.a-card')][1].querySelectorAll('button')].find((b) => b.textContent.includes('შენახვა'))?.disabled, { timeout: 8000 });
  const br = await q1(`select phones from branches where name = 'T&L — დიდი დიღმის ფილიალი'`);
  check('branch phone added', JSON.stringify(br.phones) === JSON.stringify(['032 269 40 50 (2)', '596 904 050', '+995 322 00 00 00']), JSON.stringify(br.phones));
  // invalid embed URL rejected client-side
  await page.evaluate(() => {
    const card = [...document.querySelectorAll('section.a-card')][0];
    const el = card.querySelector('input[placeholder^="https://www.google.com/maps/embed"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'https://evil.example/embed');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(200);
  await page.evaluate(() => [...[...document.querySelectorAll('section.a-card')][0].querySelectorAll('button')].find((b) => b.textContent.includes('შენახვა')).click());
  await page.waitForFunction(() => document.body.innerText.includes('რუკის ჩასმის ბმული'), { timeout: 5000 });
  check('invalid map embed URL rejected', (await q1(`select map_embed_url from branches where sort_order = 1`)).map_embed_url === BRANCH_MAPS[0]);
  check('branches page shows each branch\'s WhatsApp number', (await page.$$eval('input[id^="b-wa-"]', (i) => i.map((x) => x.value))).join() === '599 235 400,596 904 050');
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('section.a-card')][1].querySelector('input[id^="b-wa-"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'call me');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(200);
  await page.evaluate(() => [...[...document.querySelectorAll('section.a-card')][1].querySelectorAll('button')].find((b) => b.textContent.includes('შენახვა')).click());
  await page.waitForFunction(() => document.body.innerText.includes('WhatsApp-ის ნომერი არასწორია'), { timeout: 5000 });
  check('invalid WhatsApp number rejected', (await q1(`select whatsapp from branches where sort_order = 2`)).whatsapp === '596 904 050');

  // ---- public reflects admin changes
  const pub = await newPage({ width: 1440, height: 900 });
  await pub.goto(APP + '/', { waitUntil: 'networkidle0' });
  await pub.waitForSelector('#services');
  await scrollThrough(pub);
  const pt = await text(pub);
  check('public: new hero title shown', pt.includes('თქვენი სილამაზე — ჩვენი ხელოვნება'));
  check('public: home still shows no prices after admin edits', !(await pub.evaluate(() => document.body.innerHTML.includes('₾'))));
  check('public: new branch phone shown (footer)', pt.includes('+995 322 00 00 00'));
  check('public: uploaded hero image used', await pub.evaluate(() => [...document.querySelectorAll('#top img')].every((i) => i.src.includes('/storage/v1/object/public/media/site/'))));
  await pub.screenshot({ path: join(OUT, 'public-after-admin-changes.png') });
  await pub.goto(APP + '/services/hair', { waitUntil: 'networkidle0' });
  await pub.waitForSelector('h1');
  const hp = await text(pub);
  check('public: edited price (45 ₾), variant and range (10–20 ₾) on the hair page', hp.includes('45 ₾') && hp.includes('გრძელი თმა') && hp.includes('10–20 ₾'));
  await pub.goto(APP + '/services/nails', { waitUntil: 'networkidle0' });
  await pub.waitForSelector('h1');
  const np = await text(pub);
  check('public: deactivated service hidden', !/(^|\n)პედიკური(\n|$)/.test(np) && np.includes('პედიკური გელ-ლაქით'), np.split('\n').filter((l) => l.includes('პედიკური')).join(' || '));
  await pub.goto(APP + '/contact', { waitUntil: 'networkidle0' });
  await pub.waitForSelector('#contact');
  check('public: new branch phone on the contact page', (await text(pub)).includes('+995 322 00 00 00'));
  await pub.goto(APP + '/gallery', { waitUntil: 'networkidle0' });
  await pub.waitForSelector('#gallery');
  check('public: renamed gallery photo shown', (await text(pub)).includes('არქივიდან') || (await pub.evaluate(() => [...document.querySelectorAll('#gallery img')].some((i) => i.alt.includes('არქივიდან')))));
  await pub.close();

  // ---- mobile admin
  const mob = await newPage({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await mob.goto(APP + '/admin', { waitUntil: 'networkidle0' });
  await mob.waitForFunction(() => document.body.innerText.includes('სულ მომსახურება'), { timeout: 8000 });
  await wait(800);
  await mob.screenshot({ path: join(OUT, 'admin-mobile-dashboard.png'), fullPage: true });
  check('admin mobile: no horizontal overflow', await mob.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await mob.click('button[aria-label="მენიუს გახსნა"]');
  await wait(600);
  await mob.screenshot({ path: join(OUT, 'admin-mobile-menu.png') });
  await mob.goto(APP + '/admin/pricing', { waitUntil: 'networkidle0' });
  await mob.waitForFunction(() => document.body.innerText.includes('ქალის თმის შეჭრა'));
  await mob.screenshot({ path: join(OUT, 'admin-mobile-pricing.png') });
  check('admin mobile pricing: no horizontal overflow', await mob.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await mob.close();

  // ---- logout
  await page.goto(APP + '/admin', { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.innerText.includes('გასვლა'));
  await clickText(page, 'button', 'გასვლა');
  await page.waitForSelector('#email', { timeout: 5000 });
  check('logout returns to login', page.url().endsWith('/admin/login'));
  await page.goto(APP + '/admin/settings', { waitUntil: 'networkidle0' });
  await page.waitForSelector('#email');
  check('protected route blocked after logout', page.url().endsWith('/admin/login'));
} catch (e) {
  failed++;
  console.error('\n  ✗ test aborted:', e.message);
}

check('only expected API errors (23505 double-booking)', apiErrors.every((e) => e.startsWith('23505')), apiErrors.join('; '));
check('no runtime / console errors', consoleErrors.length === 0, '\n    ' + consoleErrors.slice(0, 10).join('\n    '));
await browser.close();
console.log(`\n${passed} passed, ${failed} failed — screenshots in scripts/out/\n`);
process.exit(failed ? 1 : 0);
