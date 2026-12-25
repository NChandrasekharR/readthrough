// The only way into the database: a fixed list of functions, each with typed arguments.
import { query } from '../lib/db.js';
import { deviceCookie, finishSetup, joinWaitlist, setupInfo, signIn, signOut, visitor } from '../lib/auth.js';

const ACCOUNT = { sign_in: signIn, sign_out: signOut, setup_info: setupInfo, finish_setup: finishSetup, join_waitlist: joinWaitlist };

const READER = {
  open_article: { token: 'text', password: 'text', device: 'text' },
  resume_article: { session: 'uuid' },
  record_reading: { session: 'uuid', totals: 'jsonb' },
  record_stop: { session: 'uuid', kind: 'text', block: 'text', comment: 'text' },
  undo_stop: { session: 'uuid' },
  open_report: { token: 'text', password: 'text' },
};
// These also get the sign-in cookie, which the database checks. It's never read from the request body.
const WRITER = {
  whoami: {},
  list_articles: {},
  get_article: { article: 'uuid' },
  create_article: { title: 'text', standfirst: 'text', blocks: 'jsonb', password: 'text' },
  save_version: { version: 'uuid', title: 'text', standfirst: 'text', blocks: 'jsonb' },
  new_version: { article: 'uuid' },
  set_password: { article: 'uuid', password: 'text' },
  add_readers: { version: 'uuid', names: 'text[]' },
  set_reader_active: { reader: 'uuid', active: 'boolean' },
  delete_article: { article: 'uuid' },
  get_results: { version: 'uuid' },
  get_report_link: { version: 'uuid' },
  set_report_link: { version: 'uuid', on: 'boolean', names: 'boolean' },
};
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

const reply = (status, body, cookies = []) => new Response(JSON.stringify(body ?? null), {
  status, headers: [['content-type', 'application/json'], ['cache-control', 'no-store'], ...cookies.map((c) => ['set-cookie', c])],
});

export async function POST(request) {
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return reply(403, { message: 'wrong_site' });
  if (!(request.headers.get('content-type') || '').startsWith('application/json')) return reply(415, { message: 'json_only' });
  let fn, args;
  try {
    const raw = await request.text();
    if (raw.length > 2_000_000) return reply(413, { message: 'too_large' });
    ({ fn, args } = JSON.parse(raw));
  } catch { return reply(400, { message: 'bad_request' }); }
  args = args && typeof args === 'object' ? args : {};
  const from = visitor(request.headers), { token } = from;
  if (fn === 'whoami' && !token) return reply(200, null); // most landing page visitors, answered without waking the database

  try {
    if (has(ACCOUNT, fn)) {
      const { data, cookies } = await ACCOUNT[fn](args, from);
      return reply(200, data, cookies);
    }
    const writer = has(WRITER, fn), shape = writer ? WRITER[fn] : has(READER, fn) ? READER[fn] : null;
    if (!shape) return reply(404, { message: 'unknown' });
    const names = Object.keys(shape), values = names.map((n) => (args[n] == null ? null : shape[n] === 'jsonb' ? JSON.stringify(args[n]) : args[n]));
    const list = names.map((n, i) => `p_${n} => $${i + 1}::${shape[n]}`);
    if (writer) { list.unshift(`p_auth => $${names.length + 1}::text`); values.push(token); }
    const [row] = await query(`select app.${fn}(${list.join(', ')}) as v`, values);
    if (fn === 'whoami' && row.v && !from.knows(row.v.username)) return reply(200, row.v, [deviceCookie(row.v.username)]);
    return reply(200, row.v === '' ? null : row.v);
  } catch (e) {
    if (e.status === 503) return reply(503, { message: 'not_ready' });
    if (e.message === 'signed_out') return reply(401, { message: 'signed_out' });
    if (e.message === 'version_locked' || e.message === 'not_found') return reply(409, { message: e.message });
    if (/^(22|23)/.test(e.code || '')) return reply(400, { message: 'bad_request' });
    console.error(fn, e.code || '', e.message); // never the arguments: they hold drafts and passwords
    return reply(500, { message: 'failed' });
  }
}
