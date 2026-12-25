// Local stand-in for Supabase's REST endpoint: same roles, same claims, same function calls.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import pg from 'pg';
const pool = new pg.Pool({ host: '/tmp', port: 5544, user: 'postgres', database: 'postgres' });
const site = path.resolve('site'), csp = JSON.parse(fs.readFileSync('site/vercel.json')).headers[0].headers;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x');
  const m = u.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
  if (m) {
    let b = ''; for await (const c of q) b += c;
    const args = JSON.parse(b || '{}'), tok = q.headers.authorization?.slice(7);
    const claims = tok ? JSON.parse(Buffer.from(tok.split('.')[1], 'base64url')) : { role: 'anon' };
    const c = await pool.connect();
    try {
      await c.query('begin'); await c.query(`set local role ${claims.role === 'authenticated' ? 'authenticated' : 'anon'}`);
      await c.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(claims)]);
      const k = Object.keys(args);
      const { rows } = await c.query(`select public.${m[1]}(${k.map((n, i) => `${n} => $${i + 1}`).join(',')}) as v`, k.map((n) => (n.match(/blocks|totals/) ? JSON.stringify(args[n]) : args[n])));
      await c.query('commit'); r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify(rows[0].v));
    } catch (e) { await c.query('rollback'); r.writeHead(e.code === '42501' ? 403 : 400, { 'content-type': 'application/json' }); r.end(JSON.stringify({ message: e.message })); }
    c.release(); return;
  }
  const f = path.join(site, u.pathname === '/' ? 'index.html' : u.pathname);
  if (!f.startsWith(site) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  let body = fs.readFileSync(f);
  const isDemo = process.argv[3] === 'demo';
  if (u.pathname === '/config.js' && !isDemo) body = `export const config = { demo: false, url: 'http://localhost:${process.argv[2]}', key: 'test' };`;
  const h = { 'content-type': types[path.extname(f)] || 'text/plain' };
  for (const x of csp) h[x.key] = x.value.replace('https://*.supabase.co', `'self'`);
  r.writeHead(200, h); r.end(body);
}).listen(+process.argv[2]);
