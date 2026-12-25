// The same interface as the live app, held in memory, with a made-up article and made-up readers.
import { isText, wordsIn } from './blocks.js';

const S = (type, t) => ({ type, runs: typeof t === 'string' ? [{ t }] : t });
const sample = [
  S('p', 'At ten past eleven the last bus out of Vellamala pulls away from the stand with its lights on and nobody inside. It has done this every night for thirty-one years.'),
  S('p', 'The driver, Raghavan, does not find this strange. He checks the mirror, waves to the man closing the tea stall, and takes the bend past the post office slowly, as if someone might still come running.'),
  S('p', [{ t: 'Sometimes someone does. ' }, { t: 'That', i: 1 }, { t: ', he says, is the whole point of a last bus.' }]),
  S('h', 'The road up'),
  S('p', 'Route 9 climbs for fourteen kilometres through tea and then through forest, and it stops at places that are not villages so much as single porch lights. The conductor knows which lights belong to nurses, which to watchmen, and which one is left on for a son who works in the Gulf.'),
  S('p', 'On the night I rode it, we carried a student with a harmonium case, two women coming off a hospital shift, and a man asleep against a sack of coir. Nobody bought a ticket past the seventh stop. The bus went on to the fourteenth anyway.'),
  S('p', 'At the top there is a turning circle, a tap and a neem tree. Raghavan switches the engine off for exactly eleven minutes. You can hear the whole valley.'),
  S('h', 'How the timetable was made'),
  S('p', 'The route was sanctioned in 1987 under a scheme for hill settlements, revised in 1991, and revised again in 1994 after the district boundaries moved. The first notification listed nine stops. The second listed fourteen, two of which had already been abandoned by the time it was printed.'),
  S('p', 'Under the 1994 order, a service could be withdrawn if average occupancy fell below eighteen per cent across two consecutive quarters. The depot was required to file a return every ninety days, in triplicate, with one copy sent to the regional office and one to the planning cell.'),
  S('p', 'The planning cell was dissolved in 1998. The returns continued to be sent to it until 2006, when the postal address was reassigned to a veterinary clinic, which forwarded them for a further three years before it stopped.'),
  S('p', 'A review in 2011 proposed merging Route 9 with Route 12, a proposal that was approved in principle, deferred for want of a traffic study, and then left out of the following year’s budget altogether. A second review reached the same conclusion in 2015.'),
  S('p', 'By the letter of the order, the service should have ended in 1996. No one can say with certainty why it did not.'),
  S('h', 'What the depot remembers'),
  S('p', 'The depot manager keeps a ledger that is not part of any return. In it, in four different hands, are the names of people the last bus has carried when nothing else was running: a woman in labour, a boy with a snakebite, a schoolteacher who had missed her own farewell.'),
  S('q', 'If you count passengers, it is a waste. If you count nights, it is the cheapest thing the government has ever done.'),
  S('p', 'She said this without looking up from the ledger. There are two hundred and twelve names in it. She was adding the harmonium student.'),
  S('h', 'Eleven minutes'),
  S('p', 'The state is replacing its timetables with an app that will send buses where the phones are. Route 9 passes through nine kilometres with no signal, and so, on the new map, most of it does not exist.'),
  S('p', 'Raghavan retires in March. He has been asked to write a handover note, and showed me what he had so far. It was one line long: wait the full eleven minutes, someone may be walking.'),
  S('p', 'Then he turned the key, and the lights came on in the empty bus, and we went down.'),
].map((b, i) => ({ id: 'b' + i, ...b }));

const text = sample.filter(isText);
const ago = (m) => new Date(Date.now() - m * 60000).toISOString();
let ids = 0;
const uid = (p) => `${p}${++ids}`;

// [name, last paragraph properly read, pace after which they skim, stop?, comment, device, minutes ago]
const people = [
  ['Meera', 18, 99, 'finished', 'The ledger is the story. I nearly didn’t get there.', 'phone', 1400],
  ['Joseph', 7, 6, 'stopped', 'Too many years and orders. I lost the bus.', 'phone', 1310],
  ['Farah', 8, 7, 'stopped', '', 'desktop', 1190],
  ['Kabir', 18, 7, 'finished', '', 'desktop', 1100],
  ['Anjali', 7, 99, 'stopped', 'Felt like I was reading a file. Where did Raghavan go?', 'phone', 960],
  ['Dev', 4, 3, 'stopped', 'Lovely, but I wasn’t sure what it was about yet.', 'phone', 700],
  ['Lina', 9, 6, 'quiet', '', 'phone', 610],
  ['Tenzin', 18, 99, 'finished', '', 'desktop', 300],
];
const readersOf = (versionId) => people.map(([name, end, skim, how, comment, device, mins], n) => {
  const times = {};
  text.forEach((b, i) => {
    if (i > end + 1) return;
    const base = (wordsIn(b) / 240) * 60000, wob = 0.8 + ((i * 7 + n * 5) % 9) / 14;
    const dull = i >= 6 && i <= 10 && how === 'finished' && n % 3 === 0;
    times[b.id] = Math.round(base * (i > end ? 0.1 : i >= skim && i <= 10 ? 0.24 : dull ? 0.3 : wob));
  });
  return { id: uid('r'), versionId, name, token: 'demo', created_at: ago(2900 - n), expires_at: ago(-60 * 24 * 12), revoked_at: null, visits: 1,
    last_seen_at: ago(mins), devices: [device], times, stops: how === 'quiet' ? [] : [{ kind: how, block: text[Math.min(end, text.length - 1)].id, comment, at: ago(mins), resumed: false }] };
});

const first = { id: uid('v'), number: 1, title: 'The last bus out of Vellamala', standfirst: 'Every night for thirty-one years, Route 9 has climbed the hill almost empty. This is an account of why it still runs.', blocks: sample, updated_at: ago(3000) };
let articles = [{ id: uid('a'), password: 'neem-harbour-27', updated_at: ago(3000), versions: [first] }];
let readers = [{ id: uid('r'), versionId: first.id, name: 'Oscar', token: 'demo', created_at: ago(2800), expires_at: ago(-60 * 24 * 12), revoked_at: null, visits: 0, last_seen_at: null, devices: [], times: {}, stops: [] }, ...readersOf(first.id)];

const reports = new Map();
const copy = (x) => JSON.parse(JSON.stringify(x));
const version = (id) => articles.flatMap((a) => a.versions).find((v) => v.id === id);
const byId = (id) => readers.find((r) => r.id === id);
const last = (r) => r.stops.filter((s) => !s.resumed).pop();
const payload = (r) => {
  const v = version(r.versionId), t = v.blocks.filter((b) => (r.times[b.id] || 0) > 1500);
  return copy({ session: r.id, reader: r.name, title: v.title, standfirst: v.standfirst, blocks: v.blocks, times: r.times, ended: last(r)?.kind || null, last_block: t[t.length - 1]?.id || null });
};

export const demo = {
  demo: true,
  session: async () => 'demo',
  signIn: async () => {}, signOut: async () => {},
  whoami: async () => ({ email: 'you@example.com', role: 'owner' }),
  listArticles: async () => articles.map((a) => {
    const v = a.versions[0], rs = readers.filter((r) => a.versions.some((x) => x.id === r.versionId));
    return { id: a.id, title: v.title, version: v.number, updated_at: a.updated_at, readers: rs.length, opened: rs.filter((r) => r.visits).length,
      finished: rs.filter((r) => last(r)?.kind === 'finished').length, stopped: rs.filter((r) => last(r)?.kind === 'stopped').length };
  }).sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
  getArticle: async (id) => {
    const a = articles.find((x) => x.id === id);
    return a && copy({ ...a, versions: a.versions.map((v) => ({ ...v, readers: readers.filter((r) => r.versionId === v.id).length })) });
  },
  createArticle: async (a) => {
    const now = new Date().toISOString(), id = uid('a');
    articles.push({ id, password: a.password, updated_at: now, versions: [{ id: uid('v'), number: 1, title: a.title, standfirst: a.standfirst, blocks: copy(a.blocks), updated_at: now }] });
    return id;
  },
  saveVersion: async (id, a) => { Object.assign(version(id), copy({ title: a.title, standfirst: a.standfirst, blocks: a.blocks }), { updated_at: new Date().toISOString() }); },
  newVersion: async (id) => {
    const a = articles.find((x) => x.id === id), v = a.versions[0], n = { ...copy(v), id: uid('v'), number: v.number + 1 };
    a.versions.unshift(n);
    return n.id;
  },
  setPassword: async (id, pw) => { articles.find((a) => a.id === id).password = pw; },
  addReaders: async (versionId, names) => {
    for (const name of names) readers.push({ id: uid('r'), versionId, name, token: 'demo', created_at: new Date().toISOString(), expires_at: ago(-60 * 24 * 14), revoked_at: null, visits: 0, last_seen_at: null, devices: [], times: {}, stops: [] });
  },
  setReaderActive: async (id, on) => { byId(id).revoked_at = on ? null : new Date().toISOString(); },
  deleteArticle: async (id) => { articles = articles.filter((a) => a.id !== id); },
  getResults: async (versionId) => copy(readers.filter((r) => r.versionId === versionId)),
  getReportLink: async (id) => copy(reports.get(id) || null),
  setReportLink: async (id, on, names) => {
    if (on) reports.set(id, { token: id, show_names: !!names }); else reports.delete(id);
    return copy(reports.get(id) || null);
  },
  openReport: async (id, password) => {
    const v = version(id), a = articles.find((x) => x.versions.includes(v)), s = reports.get(id);
    if (!s) return { error: 'link_closed' };
    if (password.trim().toLowerCase() !== a.password.toLowerCase()) return { error: 'wrong_password' };
    return copy({ ...v, readers: readers.filter((r) => r.versionId === id).map((r, i) => ({ ...r, id: i + 1, token: undefined, name: s.show_names ? r.name : `Reader ${i + 1}` })) });
  },
  open: async (id, password, device) => {
    const r = byId(id), a = articles.find((x) => x.versions.some((v) => v.id === r.versionId));
    if (r.revoked_at) return { error: 'link_closed' };
    if (password.trim().toLowerCase() !== a.password.toLowerCase()) return { error: 'wrong_password' };
    r.visits++;
    if (!r.devices.includes(device)) r.devices.push(device);
    r.last_seen_at = new Date().toISOString();
    return payload(r);
  },
  resume: async (id) => payload(byId(id)),
  recordReading: async (id, totals) => { const r = byId(id); Object.assign(r.times, totals); r.last_seen_at = new Date().toISOString(); return true; },
  recordStop: async (id, kind, block, comment) => {
    const r = byId(id);
    r.stops.forEach((s) => { s.resumed = true; });
    r.stops.push({ kind, block, comment: comment.trim(), at: new Date().toISOString(), resumed: false });
    return true;
  },
  undoStop: async (id) => { byId(id).stops.forEach((s) => { s.resumed = true; }); return true; },
};
