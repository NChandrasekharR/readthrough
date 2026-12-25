import { config } from './config.js';

let client = null;
async function auth() {
  if (client) return client;
  await new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'vendor-supabase.js';
    s.onload = ok;
    s.onerror = no;
    document.head.append(s);
  });
  client = window.supabase.createClient(config.url, config.key, { auth: { flowType: 'pkce' } });
  return client;
}

async function rpc(fn, args = {}, { token, keepalive } = {}) {
  const res = await fetch(`${config.url}/rest/v1/rpc/${fn}`, {
    method: 'POST', keepalive,
    headers: { 'content-type': 'application/json', apikey: config.key, ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.message || `Request failed (${res.status})`);
  return data;
}
const asEditor = async (fn, args) => {
  const { data } = await (await auth()).auth.getSession();
  if (!data.session) throw new Error('signed_out');
  return rpc(fn, args, { token: data.session.access_token });
};

export const live = {
  async session() {
    const { data } = await (await auth()).auth.getSession();
    return data.session?.user?.email || null;
  },
  async signIn() {
    const { error } = await (await auth()).auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } });
    if (error) throw error;
  },
  async signOut() { await (await auth()).auth.signOut(); },
  whoami: () => asEditor('whoami'),
  listArticles: () => asEditor('list_articles'),
  getArticle: (id) => asEditor('get_article', { p_article: id }),
  createArticle: (a) => asEditor('create_article', { p_title: a.title, p_standfirst: a.standfirst, p_blocks: a.blocks, p_password: a.password }),
  saveVersion: (id, a) => asEditor('save_version', { p_version: id, p_title: a.title, p_standfirst: a.standfirst, p_blocks: a.blocks }),
  newVersion: (id) => asEditor('new_version', { p_article: id }),
  setPassword: (id, pw) => asEditor('set_password', { p_article: id, p_password: pw }),
  addReaders: (id, names) => asEditor('add_readers', { p_version: id, p_names: names }),
  setReaderActive: (id, on) => asEditor('set_reader_active', { p_reader: id, p_active: on }),
  deleteArticle: (id) => asEditor('delete_article', { p_article: id }),
  getResults: (id) => asEditor('get_results', { p_version: id }),
  getReportLink: (id) => asEditor('get_report_link', { p_version: id }),
  setReportLink: (id, on, names) => asEditor('set_report_link', { p_version: id, p_on: on, p_names: names }),
  openReport: (token, password) => rpc('open_report', { p_token: token, p_password: password }),
  open: (token, password, device) => rpc('open_article', { p_token: token, p_password: password, p_device: device }),
  resume: (s) => rpc('resume_article', { p_session: s }),
  recordReading: (s, totals, leaving) => rpc('record_reading', { p_session: s, p_totals: totals }, { keepalive: leaving }),
  recordStop: (s, kind, block, comment) => rpc('record_stop', { p_session: s, p_kind: kind, p_block: block, p_comment: comment }),
  undoStop: (s) => rpc('undo_stop', { p_session: s }),
};
