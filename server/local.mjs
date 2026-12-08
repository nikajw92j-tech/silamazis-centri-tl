// Self-contained local server for სილამაზის ცენტრი T&L.
//
// Runs the whole site with no Supabase account and no Docker:
//   - a real PostgreSQL (PGlite) on disk in ./data/db, built from the SAME
//     migrations as production, with the same Row Level Security,
//   - a Supabase-compatible API (REST subset, Auth, Storage) on the same address,
//   - the built website.
//
//   npm run local                          build the site and start on http://localhost:3000
//   npm run local:start                    start without rebuilding
//   npm run local:admin -- <email> [pass]  create an admin or reset their password
//
// Environment: PORT (default 3000), HOST (default 127.0.0.1; use 0.0.0.0 to open
// it to phones on the same Wi-Fi).
import { PGlite } from '@electric-sql/pglite';
import { createServer } from 'node:http';
import { execSync } from 'node:child_process';
import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DATA = join(ROOT, 'data');
const SITE = join(DATA, 'site');
const MEDIA = join(DATA, 'media');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const ANON_KEY = 'local-anon-key';
const ACCESS_TTL = 3600; // seconds
mkdirSync(MEDIA, { recursive: true });

const args = process.argv.slice(2);

// ------------------------------------------------------------------ build
if (args.includes('--build') || !existsSync(join(SITE, 'index.html'))) {
  console.log('ვებსაიტის აწყობა… (building the site)');
  execSync(`npx vite build --outDir "${SITE}" --emptyOutDir`, {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, VITE_SUPABASE_URL: 'same-origin', VITE_SUPABASE_ANON_KEY: ANON_KEY },
  });
}

// ------------------------------------------------------------------ database
const db = new PGlite(join(DATA, 'db'));
const fresh = !(await db.query(`select to_regclass('public.website_settings') t`)).rows[0].t;
if (fresh) {
  console.log('მონაცემთა ბაზის შექმნა… (creating the database)');
  // Minimal stand-ins for the parts of Supabase the migrations rely on.
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (
      id uuid primary key default gen_random_uuid(),
      email text not null unique,
      password_hash text not null,
      created_at timestamptz not null default now()
    );
    create table auth.refresh_tokens (
      token text primary key,
      user_id uuid not null references auth.users (id) on delete cascade,
      created_at timestamptz not null default now()
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public bool, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, created_at timestamptz default now());
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
    create publication supabase_realtime;
    grant usage on schema public to anon, authenticated;
  `);
  for (const f of ['migrations/0001_schema.sql', 'migrations/0002_seed.sql'])
    await db.exec(readFileSync(join(ROOT, 'supabase', f), 'utf8'));
}
// Later migrations are idempotent and also run on existing local databases.
for (const f of ['migrations/0003_official_pricing_branches.sql', 'migrations/0004_gallery_photos.sql', 'migrations/0005_price_corrections.sql', 'migrations/0006_service_photos.sql', 'migrations/0007_branch_maps.sql', 'migrations/0008_branch_whatsapp.sql', 'migrations/0009_spelling_cholka.sql', 'migrations/0010_multi_service_appointments.sql', 'migrations/0011_branch_bookings.sql', 'migrations/0012_service_photos_more.sql', 'migrations/0013_english.sql', 'migrations/0014_opening_hours.sql', 'migrations/0015_interior_photos.sql'])
  await db.exec(readFileSync(join(ROOT, 'supabase', f), 'utf8'));

// ------------------------------------------------------------------ admins
const hashPassword = (pw) => {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, 64).toString('hex')}`;
};
const checkPassword = (pw, stored) => {
  const [, salt, hash] = String(stored).split('$');
  if (!salt || !hash) return false;
  const a = scryptSync(pw, Buffer.from(salt, 'hex'), 64);
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
};
const newPassword = () => randomBytes(12).toString('base64url');

async function upsertAdmin(email, password) {
  email = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('არასწორი ელ-ფოსტა: ' + email);
  if (password.length < 8) throw new Error('პაროლი მინიმუმ 8 სიმბოლო უნდა იყოს.');
  const { rows } = await db.query(
    `insert into auth.users (email, password_hash) values ($1, $2)
     on conflict (email) do update set password_hash = excluded.password_hash
     returning id`,
    [email, hashPassword(password)],
  );
  await db.query(`delete from auth.refresh_tokens where user_id = $1`, [rows[0].id]);
  await db.query(
    `insert into public.admins (id, email, full_name) values ($1, $2, 'ადმინისტრატორი') on conflict (id) do nothing`,
    [rows[0].id, email],
  );
  const file = join(DATA, 'admin-login.txt');
  writeFileSync(file, `T&L admin panel\nAddress: http://localhost:${PORT}/admin\nEmail: ${email}\nPassword: ${password}\n`);
  return file;
}

if (args[0] === 'admin') {
  const email = args[1];
  if (!email) {
    console.error('გამოყენება: npm run local:admin -- <email> [password]');
    process.exit(1);
  }
  const password = args[2] || newPassword();
  const file = await upsertAdmin(email, password);
  console.log(`\n✓ ადმინისტრატორი მზადაა\n  ელ-ფოსტა: ${email.toLowerCase()}\n  პაროლი:   ${password}\n  (also saved to ${file})\n`);
  await db.close();
  process.exit(0);
}

if ((await db.query(`select count(*)::int n from public.admins`)).rows[0].n === 0) {
  const password = newPassword();
  const file = await upsertAdmin('admin@tl.local', password);
  console.log(`\n★ პირველი ადმინისტრატორი შეიქმნა (first admin created)\n  ელ-ფოსტა: admin@tl.local\n  პაროლი:   ${password}\n  (saved to ${file})\n  შეცვლა: npm run local:admin -- your@email.ge YourNewPassword\n`);
}

// ------------------------------------------------------------------ JWT
const secretFile = join(DATA, 'jwt-secret');
if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(32).toString('hex'));
const SECRET = readFileSync(secretFile, 'utf8').trim();
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sign = (payload) => {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}`;
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
};
/** Returns the user id for a valid token, null for the anon key, or 'invalid'. */
function verify(headers) {
  const tok = String(headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!tok || tok === ANON_KEY) return null;
  const [h, p, s] = tok.split('.');
  if (!h || !p || !s) return 'invalid';
  const expected = createHmac('sha256', SECRET).update(`${h}.${p}`).digest();
  const given = Buffer.from(s, 'base64url');
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return 'invalid';
  try {
    const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (!claims.sub || claims.exp < Date.now() / 1000) return 'invalid';
    return claims.sub;
  } catch {
    return 'invalid';
  }
}

// ------------------------------------------------------------------ REST (PostgREST subset)
const ident = (s) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw Object.assign(new Error('bad identifier'), { code: 'PGRST100' });
  return `"${s}"`;
};
const TABLES = new Set(['admins', 'service_categories', 'services', 'pricing', 'gallery', 'appointments', 'contact_messages', 'website_settings', 'branches']);

function parseFilters(params, args) {
  const where = [];
  const cond = (col, op, val) => {
    const c = `t.${ident(col)}`;
    if (op === 'eq') { args.push(val); return `${c}::text = $${args.length}`; }
    if (op === 'neq') { args.push(val); return `${c}::text <> $${args.length}`; }
    if (['gte', 'lte', 'gt', 'lt'].includes(op)) {
      args.push(val);
      const o = { gte: '>=', lte: '<=', gt: '>', lt: '<' }[op];
      return `${c} ${o} $${args.length}::${col.endsWith('_at') ? 'timestamptz' : 'date'}`;
    }
    if (op === 'ilike' || op === 'like') { args.push(val.replace(/\*/g, '%')); return `${c}::text ${op} $${args.length}`; }
    if (op === 'is') return `${c} is ${val === 'null' ? 'null' : val === 'true' ? 'true' : 'false'}`;
    if (op === 'in') {
      args.push(val.replace(/^\(|\)$/g, '').split(',').map((v) => v.replace(/^"|"$/g, '')));
      return `${c}::text = any($${args.length}::text[])`;
    }
    throw Object.assign(new Error('unsupported operator ' + op), { code: 'PGRST100' });
  };
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
    if (k === 'or') {
      const parts = v.replace(/^\(|\)$/g, '').split(',').map((p) => {
        const [col, op, ...rest] = p.split('.');
        return cond(col, op, rest.join('.'));
      });
      where.push(`(${parts.join(' or ')})`);
      continue;
    }
    const [op, ...rest] = v.split('.');
    where.push(cond(k, op, rest.join('.')));
  }
  return where.length ? ` where ${where.join(' and ')}` : '';
}

const columns = (sel) =>
  !sel || sel.trim() === '*' ? 't.*' : sel.split(',').map((c) => `t.${ident(c.trim())}`).join(', ');

async function asRole(sub, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub ?? '']);
    await tx.exec(`set local role ${sub ? 'authenticated' : 'anon'}`);
    return fn(tx);
  });
}

const pgErr = (e) => {
  const status = e.code === '23505' ? 409 : e.code === '42501' ? 403 : e.code === 'PGRST100' ? 400 : e.code ? 400 : 500;
  if (status === 500) console.error(e);
  return { status, body: { code: e.code ?? 'XX000', message: status === 500 ? 'server error' : e.message, details: e.detail ?? null, hint: null } };
};

async function rest(method, url, headers, body, sub) {
  const path = url.pathname.replace('/rest/v1/', '');
  const params = [...url.searchParams.entries()];
  const prefer = String(headers.prefer || '');
  const wantsObject = String(headers.accept || '').includes('vnd.pgrst.object');
  try {
    if (path.startsWith('rpc/')) {
      const fn = path.slice(4);
      const data = body.length ? JSON.parse(body) : {};
      const keys = Object.keys(data);
      const sql = `select * from public.${ident(fn)}(${keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(', ')})`;
      const res = await asRole(sub, (tx) => tx.query(sql, keys.map((k) => data[k])));
      const setReturning = res.fields.length > 1 || fn === 'get_booked_slots';
      return { status: 200, body: setReturning ? res.rows : res.rows[0] ? Object.values(res.rows[0])[0] : null };
    }
    if (!TABLES.has(path)) return { status: 404, body: { code: 'PGRST205', message: 'table not found' } };
    const table = `public.${ident(path)}`;
    const args = [];

    if (method === 'GET' || method === 'HEAD') {
      let sql = `select ${columns(url.searchParams.get('select'))} from ${table} t${parseFilters(params, args)}`;
      const order = url.searchParams.get('order');
      if (order)
        sql += ' order by ' + order.split(',').map((o) => {
          const [c, dir, nulls] = o.split('.');
          return `t.${ident(c)} ${dir === 'desc' ? 'desc' : 'asc'}${nulls === 'nullsfirst' ? ' nulls first' : nulls === 'nullslast' ? ' nulls last' : ''}`;
        }).join(', ');
      const res = await asRole(sub, (tx) => tx.query(sql, args));
      let rows = res.rows;
      const total = rows.length;
      const offset = Number(url.searchParams.get('offset') || 0);
      const limit = url.searchParams.get('limit');
      rows = rows.slice(offset, limit ? offset + Number(limit) : undefined);
      const hdr = { 'content-range': `${offset}-${Math.max(offset, offset + rows.length - 1)}/${prefer.includes('count=exact') ? total : '*'}` };
      if (method === 'HEAD') return { status: 200, body: null, headers: hdr };
      if (wantsObject)
        return rows.length === 1
          ? { status: 200, body: rows[0] }
          : { status: 406, body: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows` } };
      return { status: 200, body: rows, headers: hdr };
    }

    if (method === 'POST') {
      const data = JSON.parse(body);
      const list = Array.isArray(data) ? data : [data];
      const upsert = prefer.includes('resolution=merge-duplicates');
      const out = [];
      await asRole(sub, async (tx) => {
        for (const row of list) {
          const c = Object.keys(row);
          let sql = `insert into ${table} (${c.map(ident).join(', ')}) select ${c.map((k) => `r.${ident(k)}`).join(', ')} from jsonb_populate_record(null::${table}, $1::jsonb) r`;
          const upd = c.filter((k) => k !== 'id');
          if (upsert) sql += upd.length ? ` on conflict (id) do update set ${upd.map((k) => `${ident(k)} = excluded.${ident(k)}`).join(', ')}` : ' on conflict (id) do nothing';
          out.push(...(await tx.query(sql + ' returning *', [JSON.stringify(row)])).rows);
        }
      });
      const rep = prefer.includes('return=representation');
      return { status: 201, body: rep ? (wantsObject ? out[0] ?? null : out) : null };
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
      const where = parseFilters(params, args);
      if (!where) return { status: 400, body: { code: '21000', message: 'DELETE requires a WHERE clause' } };
      await asRole(sub, (tx) => tx.query(`delete from ${table} t${where}`, args));
      return { status: 204, body: null };
    }
  } catch (e) {
    return pgErr(e);
  }
  return { status: 405, body: { message: 'method not allowed' } };
}

// ------------------------------------------------------------------ Auth
const failedLogins = new Map(); // ip -> timestamps
const userJson = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, app_metadata: { provider: 'email' }, user_metadata: {}, created_at: u.created_at });

async function session(user) {
  const refresh = randomBytes(32).toString('base64url');
  await db.query(`insert into auth.refresh_tokens (token, user_id) values ($1, $2)`, [refresh, user.id]);
  const exp = Math.floor(Date.now() / 1000) + ACCESS_TTL;
  return {
    access_token: sign({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', exp }),
    token_type: 'bearer',
    expires_in: ACCESS_TTL,
    expires_at: exp,
    refresh_token: refresh,
    user: userJson(user),
  };
}
const badGrant = (msg = 'Invalid login credentials') => ({ status: 400, body: { error: 'invalid_grant', error_description: msg, code: 'invalid_credentials', msg } });

async function auth(method, url, headers, body, sub, ip) {
  const p = url.pathname.replace('/auth/v1', '');
  if (p === '/signup') return { status: 422, body: { code: 'signup_disabled', msg: 'Signups not allowed for this instance' } };
  if (p === '/token' && method === 'POST') {
    const grant = url.searchParams.get('grant_type');
    const data = body.length ? JSON.parse(body) : {};
    if (grant === 'password') {
      const now = Date.now();
      const recent = (failedLogins.get(ip) ?? []).filter((t) => now - t < 15 * 60_000);
      if (recent.length >= 10) return { status: 429, body: { code: 'over_request_rate_limit', msg: 'Too many login attempts. Try again in 15 minutes.' } };
      const { rows } = await db.query(`select * from auth.users where email = lower($1)`, [String(data.email || '').trim()]);
      if (!rows[0] || !checkPassword(String(data.password || ''), rows[0].password_hash)) {
        failedLogins.set(ip, [...recent, now]);
        return badGrant();
      }
      failedLogins.delete(ip);
      return { status: 200, body: await session(rows[0]) };
    }
    if (grant === 'refresh_token') {
      const { rows } = await db.query(
        `delete from auth.refresh_tokens r using auth.users u where r.token = $1 and u.id = r.user_id
         and r.created_at > now() - interval '30 days' returning u.*`,
        [String(data.refresh_token || '')],
      );
      if (!rows[0]) return { status: 400, body: { error: 'invalid_grant', code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' } };
      return { status: 200, body: await session(rows[0]) };
    }
    return badGrant('unsupported grant type');
  }
  if (p === '/user' && method === 'GET') {
    if (!sub || sub === 'invalid') return { status: 401, body: { code: 'bad_jwt', msg: 'invalid JWT' } };
    const { rows } = await db.query(`select * from auth.users where id = $1`, [sub]);
    return rows[0] ? { status: 200, body: userJson(rows[0]) } : { status: 401, body: { code: 'user_not_found', msg: 'user not found' } };
  }
  if (p === '/logout' && method === 'POST') {
    if (sub && sub !== 'invalid') await db.query(`delete from auth.refresh_tokens where user_id = $1`, [sub]);
    return { status: 204, body: null };
  }
  return { status: 404, body: { msg: 'not found' } };
}

// ------------------------------------------------------------------ Storage
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif',
  '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain', '.woff2': 'font/woff2',
};
const looksLikeImage = (b, type) =>
  (type === 'image/jpeg' && b[0] === 0xff && b[1] === 0xd8) ||
  (type === 'image/png' && b.subarray(0, 4).toString('hex') === '89504e47') ||
  (type === 'image/webp' && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') ||
  (type === 'image/avif' && b.subarray(4, 8).toString() === 'ftyp');
const safeMediaPath = (p) => (/^[a-z0-9_-]+(\/[a-z0-9_-]+)*\.[a-z0-9]+$/i.test(p) ? p : null);
const storageErr = (status, message) => ({ status, body: { statusCode: String(status), error: message, message } });

async function storage(method, url, headers, body, sub) {
  const m = url.pathname.match(/^\/storage\/v1\/object\/(public\/)?media\/?(.*)$/);
  if (!m) return storageErr(404, 'not found');
  const name = decodeURIComponent(m[2]);

  if (m[1]) {
    if (method !== 'GET' && method !== 'HEAD') return storageErr(405, 'method not allowed');
    const file = safeMediaPath(name) && join(MEDIA, name);
    if (!file || !existsSync(file)) return storageErr(404, 'Object not found');
    return { status: 200, raw: readFileSync(file), type: MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', cache: 'public, max-age=31536000, immutable' };
  }

  if (sub === 'invalid') return storageErr(401, 'invalid JWT');

  if (method === 'POST' || method === 'PUT') {
    if (!safeMediaPath(name)) return storageErr(400, 'Invalid key');
    const ct = String(headers['content-type'] || '');
    let bytes, type;
    if (ct.startsWith('multipart/form-data')) {
      const form = await new Response(body, { headers: { 'content-type': ct } }).formData();
      const file = [...form.values()].find((v) => typeof v === 'object');
      if (!file) return storageErr(400, 'No file');
      bytes = Buffer.from(await file.arrayBuffer());
      type = file.type;
    } else {
      bytes = body;
      type = ct;
    }
    const bucket = (await db.query(`select * from storage.buckets where id = 'media'`)).rows[0];
    if (bytes.length > Number(bucket.file_size_limit)) return storageErr(413, 'The object exceeded the maximum allowed size');
    if (!bucket.allowed_mime_types.includes(type) || !looksLikeImage(bytes, type)) return storageErr(415, `mime type ${type} is not supported`);
    try {
      await asRole(sub, (tx) => tx.query(`insert into storage.objects (bucket_id, name) values ('media', $1)`, [name]));
    } catch (e) {
      return storageErr(e.code === '42501' ? 403 : 400, 'new row violates row-level security policy');
    }
    const file = join(MEDIA, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
    return { status: 200, body: { Key: `media/${name}`, Id: randomUUID() } };
  }

  if (method === 'DELETE') {
    const { prefixes = [] } = body.length ? JSON.parse(body) : {};
    const { rows } = await asRole(sub, (tx) =>
      tx.query(`delete from storage.objects where bucket_id = 'media' and name = any($1::text[]) returning name`, [prefixes.map(String)]),
    );
    for (const r of rows) if (safeMediaPath(r.name)) rmSync(join(MEDIA, r.name), { force: true });
    return { status: 200, body: rows.map((r) => ({ name: r.name, bucket_id: 'media' })) };
  }
  return storageErr(405, 'method not allowed');
}

// ------------------------------------------------------------------ HTTP
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'SAMEORIGIN',
};

function staticFile(pathname) {
  const rel = normalize(decodeURIComponent(pathname)).replace(/^([\\/])+/, '');
  let file = join(SITE, rel);
  if (!file.startsWith(SITE + sep) && file !== SITE) return null;
  if (!existsSync(file) || statSync(file).isDirectory()) {
    if (extname(rel)) return null; // missing asset → 404
    file = join(SITE, 'index.html'); // SPA route such as /admin/services
  }
  const ext = extname(file).toLowerCase();
  return { raw: readFileSync(file), type: MIME[ext] ?? 'application/octet-stream', cache: rel.startsWith('assets' + sep) ? 'public, max-age=31536000, immutable' : 'no-cache' };
}

const readBody = (req, max) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const send = (r) => {
    const headers = { ...SECURITY_HEADERS, ...(r.headers ?? {}) };
    if (r.raw) {
      res.writeHead(r.status, { ...headers, 'content-type': r.type, 'cache-control': r.cache ?? 'no-cache', 'content-length': r.raw.length });
      return res.end(req.method === 'HEAD' ? undefined : r.raw);
    }
    const payload = r.body === null || r.body === undefined ? '' : JSON.stringify(r.body);
    res.writeHead(r.status, { ...headers, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : payload);
  };
  try {
    const api = /^\/(rest|auth|storage|realtime)\/v1\//.test(url.pathname);
    if (!api) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send({ status: 405, body: {} });
      const f = staticFile(url.pathname);
      return f ? send({ status: 200, ...f }) : send({ status: 404, raw: Buffer.from('Not found'), type: 'text/plain' });
    }
    if (url.pathname.startsWith('/realtime/')) return send({ status: 404, body: { message: 'realtime is not available locally' } });
    const publicFile = url.pathname.startsWith('/storage/v1/object/public/');
    if (!publicFile && req.headers.apikey !== ANON_KEY) return send({ status: 401, body: { message: 'Invalid API key' } });
    const body = await readBody(req, url.pathname.startsWith('/storage/') ? 6 * 1024 * 1024 : 256 * 1024);
    const sub = verify(req.headers);
    const ip = req.socket.remoteAddress ?? '';
    let r;
    if (url.pathname.startsWith('/rest/v1/')) {
      r = sub === 'invalid' ? { status: 401, body: { code: 'PGRST301', message: 'JWT expired or invalid' } } : await rest(req.method, url, req.headers, body, sub);
    } else if (url.pathname.startsWith('/auth/v1/')) r = await auth(req.method, url, req.headers, body, sub, ip);
    else r = await storage(req.method, url, req.headers, body, sub);
    send(r);
  } catch (e) {
    if (e.status === 413) return send({ status: 413, body: { message: 'Payload too large' } });
    if (e instanceof SyntaxError) return send({ status: 400, body: { message: 'Invalid JSON' } });
    console.error(e);
    send({ status: 500, body: { message: 'server error' } });
  }
});

server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' ? 'localhost' : HOST === '127.0.0.1' ? 'localhost' : HOST;
  console.log(`\n✓ სილამაზის ცენტრი T&L მუშაობს\n  საიტი:  http://${shown}:${PORT}\n  ადმინი: http://${shown}:${PORT}/admin\n  შესვლის მონაცემები: data/admin-login.txt\n  (Ctrl+C — გაჩერება)\n`);
});

const stop = async () => {
  server.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
