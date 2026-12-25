// Every call goes to our own server, which holds the sign-in cookie check and the database address.
async function call(fn, args = {}, keepalive = false) {
  const res = await fetch('/api/rpc', { method: 'POST', keepalive, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fn, args }) });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* a proxy error page */ }
  if (!res.ok) throw new Error(data?.message || `Request failed (${res.status})`);
  return data;
}

export const live = {
  whoami: () => call('whoami'),
  signIn: (username, password) => call('sign_in', { username, password }),
  signOut: () => call('sign_out'),
  setupInfo: (code) => call('setup_info', { code }),
  finishSetup: (code, password) => call('finish_setup', { code, password }),
  joinWaitlist: (email, writes, website) => call('join_waitlist', { email, writes, website }),
  listArticles: () => call('list_articles'),
  getArticle: (article) => call('get_article', { article }),
  createArticle: ({ title, standfirst, blocks, password }) => call('create_article', { title, standfirst, blocks, password }),
  saveVersion: (version, { title, standfirst, blocks }) => call('save_version', { version, title, standfirst, blocks }),
  newVersion: (article) => call('new_version', { article }),
  setPassword: (article, password) => call('set_password', { article, password }),
  addReaders: (version, names) => call('add_readers', { version, names }),
  setReaderActive: (reader, active) => call('set_reader_active', { reader, active }),
  deleteArticle: (article) => call('delete_article', { article }),
  getResults: (version) => call('get_results', { version }),
  getReportLink: (version) => call('get_report_link', { version }),
  setReportLink: (version, on, names) => call('set_report_link', { version, on, names }),
  openReport: (token, password) => call('open_report', { token, password }),
  open: (token, password, device) => call('open_article', { token, password, device }),
  resume: (session) => call('resume_article', { session }),
  recordReading: (session, totals, leaving) => call('record_reading', { session, totals }, leaving),
  recordStop: (session, kind, block, comment) => call('record_stop', { session, kind, block, comment }),
  undoStop: (session) => call('undo_stop', { session }),
};
