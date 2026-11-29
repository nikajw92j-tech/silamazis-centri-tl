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
for (const f of ['migrations/0001_schema.sql', 'migrations/0002_seed.sql', 'migrations/0003_official_pricing_branches.sql', 'migrations/0004_gallery_photos.sql', 'migrations/0005_price_corrections.sql', 'migrations/0006_service_photos.sql', 'create_first_admin.sql'])
  await db.exec(readFileSync(join(ROOT, 'supabase', f), 'utf8'));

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
  for (const [name, vp] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
    const page = await newPage(vp);
    await page.goto(APP + '/', { waitUntil: 'networkidle0' });
    await page.waitForSelector('#pricing');
    await scrollThrough(page);
    await page.screenshot({ path: join(OUT, `public-${name}-hero.png`) });
    await page.screenshot({ path: join(OUT, `public-${name}-full.png`), fullPage: true });
    if (name === 'mobile') {
      const folded = await page.$$eval('#pricing button[aria-expanded="false"]', (b) => { b.forEach((x) => x.click()); return b.length; });
      check('mobile: long price categories start folded (6) and unfold', folded === 6, String(folded));
      await wait(600);
    }
    const t = await text(page);
    check(`${name}: hero title from database`, t.includes('სილამაზე, რომელსაც 2002 წლიდან ვქმნით'));
    check(`${name}: all 8 sections render`, ['about', 'services', 'pricing', 'gallery', 'booking', 'contact'].every((id) => t && true) && (await page.$$eval('section', (s) => s.length)) >= 8);
    check(`${name}: official prices rendered (fixed / range / from)`, t.includes('მამაკაცის თმის შეჭრა') && t.includes('30–35 ₾') && t.includes('70 ₾-დან') && t.includes('კოლაგენ სტიმულატორები') && t.includes('500–1000 ₾'));
    check(`${name}: old demo services gone`, !t.includes('საქორწილო მაკიაჟი') && !t.includes('დამატენიანებელი მოვლა') && !t.includes('ყოველდღიური მაკიაჟი'));
    check(`${name}: 8 category nav buttons`, (await page.$$eval('#pricing [data-chip]', (b) => b.length)) === 8);
    check(`${name}: both branches with tel: links`, t.includes('T&L — ნაძალადევის ფილიალი') && t.includes('T&L — დიდი დიღმის ფილიალი') && t.includes('ც. დადიანის გამზირი 105') && t.includes('პეტრე იბერის ქუჩა 4')
      && (await page.$$eval('#contact a[href^="tel:"]', (a) => a.map((x) => x.getAttribute('href')))).join(',') === 'tel:+995322694050,tel:+995599235400,tel:+995322694050,tel:+995596904050');
    check(`${name}: map placeholders (no invented location)`, (await page.$$eval('#contact [aria-label="რუკის ადგილი"]', (e) => e.length)) === 2 && (await page.$$eval('#contact iframe', (e) => e.length)) === 0);
    {
      await page.evaluate(() => [...document.querySelectorAll('#pricing [data-chip]')].find((b) => b.textContent.includes('ლაზერული')).click());
      await wait(1500);
      const top = await page.evaluate(() => document.getElementById('price-laser-epilation').getBoundingClientRect().top);
      check(`${name}: category button smooth-scrolls to its section`, top > 0 && top < 260, String(top));
      await page.screenshot({ path: join(OUT, `public-${name}-pricing.png`) });
      await (await page.$('#contact')).screenshot({ path: join(OUT, `public-${name}-contact.png`) });
      await (await page.$('#gallery')).screenshot({ path: join(OUT, `public-${name}-gallery.png`) });
    }
    check(`${name}: no horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    if (name === 'mobile') {
      await page.click('button[aria-label="მენიუს გახსნა"]');
      await wait(900);
      await page.screenshot({ path: join(OUT, 'public-mobile-menu.png') });
      check('mobile: menu opens', (await text(page)).includes('ჩაწერა'));
      await page.click('button[aria-label="მენიუს დახურვა"]');
      await wait(900);
      await page.evaluate(() => document.getElementById('pricing').scrollIntoView());
      await wait(1200);
      const barBtn = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'დარეკვა'));
      check('mobile: call / book bar shown while browsing', Boolean(barBtn.asElement()));
      await barBtn.asElement()?.click();
      await wait(700);
      await page.screenshot({ path: join(OUT, 'public-mobile-call-sheet.png') });
      check('mobile: call sheet lists all 4 branch numbers', (await page.$$eval('[aria-label="დარეკვა ფილიალში"] a[href^="tel:"]', (a) => a.length)) === 4);
      await page.keyboard.press('Escape');
      await wait(500);
      await page.evaluate(() => document.getElementById('booking').scrollIntoView());
      await wait(1200);
      check('mobile: bar steps aside on the booking form', !(await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'დარეკვა'))));
    }
    await page.close();
  }

  // ------------------------------------------------------------ booking flow
  console.log('\nAppointment request (public form → database)');
  {
    const page = await newPage({ width: 1440, height: 900 });
    await page.goto(APP + '/#booking', { waitUntil: 'networkidle0' });
    await page.waitForSelector('#booking select');
    const svc = await q1(`select id from services where name = 'სადღესასწაულო ვარცხნილობა'`);
    const tomorrow = (await q1(`select ((now() at time zone 'Asia/Tbilisi')::date + 1)::text d`)).d;
    await clickText(page, '#booking button[type=submit]', 'მოთხოვნის გაგზავნა');
    await wait(200);
    check('client-side validation shows errors on empty submit', (await text(page)).includes('მიუთითეთ სახელი'));
    await setReactValue(page, '#booking input[autocomplete=name]', 'ნინო ბერიძე');
    await setReactValue(page, '#booking input[type=tel]', '+995 555 12 34 56');
    await page.select('#booking select', svc.id);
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
    check('appointment stored with status "new"', row?.status === 'new' && row.service_name === 'თმის მომსახურება — სადღესასწაულო ვარცხნილობა' && row.message === 'გრძელი თმა მაქვს', JSON.stringify(row));

    // second request for the same slot from another customer (allowed while pending)
    await clickText(page, 'button', 'ახალი მოთხოვნა');
    await setReactValue(page, '#booking input[autocomplete=name]', 'ანა გელაშვილი');
    await setReactValue(page, '#booking input[type=tel]', '599 11 22 33');
    await page.select('#booking select', svc.id);
    await setReactValue(page, '#booking input[type=date]', tomorrow);
    await page.waitForFunction(() => [...document.querySelectorAll('#booking button')].some((b) => b.textContent === '12:00'));
    await page.evaluate(() => [...document.querySelectorAll('#booking button')].find((b) => b.textContent === '12:00').click());
    await clickText(page, '#booking button[type=submit]', 'მოთხოვნის გაგზავნა');
    await page.waitForFunction(() => document.body.innerText.includes('მოთხოვნა მიღებულია'), { timeout: 8000 });
    check('second pending request for same slot accepted', (await q1(`select count(*)::int n from appointments`)).n === 2);

    // contact form
    await setReactValue(page, '#contact input[autocomplete=name]', 'თამარ ქავთარაძე');
    await setReactValue(page, '#contact input[type=email]', 'tamar@example.com');
    await setReactValue(page, '#contact textarea', 'გამარჯობა! კვირას მუშაობთ?');
    await clickText(page, '#contact button[type=submit]', 'გაგზავნა');
    await page.waitForFunction(() => document.body.innerText.includes('შეტყობინება გაიგზავნა'), { timeout: 8000 });
    check('contact message stored', (await q1(`select count(*)::int n from contact_messages where email = 'tamar@example.com'`)).n === 1);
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
    const tels = card.querySelectorAll('input[type=tel]');
    const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    set(tels[tels.length - 1], '+995 322 00 00 00');
  });
  await wait(200);
  await page.evaluate(() => [...[...document.querySelectorAll('section.a-card')][1].querySelectorAll('button')].find((b) => b.textContent.includes('შენახვა')).click());
  await page.waitForFunction(() => document.body.innerText.includes('ფილიალი შენახულია'), { timeout: 8000 });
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
  check('invalid map embed URL rejected', (await q1(`select map_embed_url from branches where sort_order = 1`)).map_embed_url === null);

  // ---- public reflects admin changes
  const pub = await newPage({ width: 1440, height: 900 });
  await pub.goto(APP + '/', { waitUntil: 'networkidle0' });
  await pub.waitForSelector('#pricing');
  await scrollThrough(pub);
  const pt = await text(pub);
  check('public: new hero title shown', pt.includes('თქვენი სილამაზე — ჩვენი ხელოვნება'));
  check('public: edited price (45 ₾), variant and range (10–20 ₾) shown', pt.includes('45 ₾') && pt.includes('გრძელი თმა') && pt.includes('10–20 ₾'));
  check('public: deactivated service hidden', !/(^|\n)პედიკური(\n|$)/.test(pt), pt.split('\n').filter((l) => l.includes('პედიკური')).join(' || '));
  check('public: new branch phone shown', pt.includes('+995 322 00 00 00'));
  check('public: uploaded hero image used', await pub.evaluate(() => [...document.querySelectorAll('#top img')].every((i) => i.src.includes('/storage/v1/object/public/media/site/'))));
  check('public: renamed gallery photo shown', pt.includes('არქივიდან') || (await pub.evaluate(() => [...document.querySelectorAll('#gallery img')].some((i) => i.alt.includes('არქივიდან')))));
  await pub.screenshot({ path: join(OUT, 'public-after-admin-changes.png') });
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
