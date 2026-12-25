// Serves the site and runs the real server function, the way Vercel does, including the rewrites in vercel.json.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { Readable } from 'node:stream';
const port = +process.argv[2] || 8788, site = path.resolve('public'), conf = JSON.parse(fs.readFileSync('vercel.json'));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
// A query key with no value may not count as present on Vercel, so it doesn't here either.
const applies = (rule, u, q) => new RegExp(`^${rule.source}$`).test(u.pathname) && (rule.has || []).every((c) => (c.type === 'query' ? u.searchParams.get(c.key) : (q.headers.cookie || '').split(/;\s*/).some((x) => x.startsWith(c.key + '='))));
http.createServer(async (q, r) => {
  const u = new URL(q.url, `http://localhost:${port}`);
  if (u.pathname === '/api/rpc' && q.method === 'POST') {
    const { POST } = await import('../api/rpc.js');
    const res = await POST(new Request(u, { method: 'POST', headers: q.headers, body: Readable.toWeb(q), duplex: 'half' }));
    const set = res.headers.getSetCookie(), head = Object.fromEntries(res.headers); delete head['set-cookie'];
    r.writeHead(res.status, set.length ? { ...head, 'set-cookie': set } : head); return r.end(await res.text());
  }
  let f = path.join(site, u.pathname);
  if (!f.startsWith(site)) { r.writeHead(404); return r.end(); }
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(site, conf.rewrites.find((x) => applies(x, u, q))?.destination || '/none');
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  const extra = conf.headers.filter((x) => applies(x, u, q)).flatMap((x) => x.headers.map((h) => [h.key, h.value]));
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain', ...Object.fromEntries(extra) });
  r.end(fs.readFileSync(f));
}).listen(port, () => console.log(`http://localhost:${port}/?demo=1`));
