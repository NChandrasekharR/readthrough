// Serves the site and runs the real server function, the way Vercel does.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { Readable } from 'node:stream';
const port = +process.argv[2] || 8788, site = path.resolve('public'), headers = JSON.parse(fs.readFileSync('vercel.json')).headers[0].headers;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
http.createServer(async (q, r) => {
  const u = new URL(q.url, `http://localhost:${port}`);
  if (u.pathname === '/api/rpc' && q.method === 'POST') {
    const { POST } = await import('../api/rpc.js');
    const res = await POST(new Request(u, { method: 'POST', headers: q.headers, body: Readable.toWeb(q), duplex: 'half' }));
    r.writeHead(res.status, Object.fromEntries(res.headers)); return r.end(await res.text());
  }
  const f = path.join(site, u.pathname === '/' ? 'index.html' : u.pathname);
  if (!f.startsWith(site) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain', ...Object.fromEntries(headers.map((h) => [h.key, h.value])) });
  r.end(fs.readFileSync(f));
}).listen(port, () => console.log(`http://localhost:${port}/?demo`));
