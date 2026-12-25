// Turns raw reading time into where each reader ended, then into the picture.
import { h, plural } from './dom.js';
import { sectionsOf, textOf, wordsIn, isText } from './blocks.js';

export const WPM = 240, READ_SHARE = 0.4, SEEN_SHARE = 0.06, QUIET = 60 * 60 * 1000;

// Where someone who left without saying so got to. The paragraphs just below them were on screen too and picked up
// a little time, so the last one counts only if it got at least half the pace of the few before it.
function lastRead(shares) {
  const seen = shares.findLastIndex((s) => s >= SEEN_SHARE);
  const before = shares.slice(Math.max(0, seen - 6), Math.max(1, seen - 1)).filter((s) => s >= SEEN_SHARE).sort((a, b) => a - b);
  const pace = Math.min(before[before.length >> 1] || 0, 1.5); // capped, in case the phone was put down for a while
  return Math.max(0, shares.findLastIndex((s, i) => i <= seen && s >= Math.max(SEEN_SHARE, pace / 2)));
}

export function analyse(version, readers, now = Date.now()) {
  const text = version.blocks.filter(isText);
  const index = new Map(text.map((b, i) => [b.id, i]));
  const sections = sectionsOf(version.blocks).map((s) => ({ ...s, from: index.get(s.blocks[0].id), to: index.get(s.blocks[s.blocks.length - 1].id) }));
  const people = readers.map((r) => {
    const stop = r.stops.filter((s) => !s.resumed).pop();
    const shares = text.map((b) => (r.times[b.id] || 0) / ((Math.max(1, wordsIn(b)) / WPM) * 60000));
    let levels = shares.map((s) => (s >= READ_SHARE ? 2 : s >= SEEN_SHARE ? 1 : 0));
    let state, end = null;
    if (!r.visits) state = 'unopened';
    else if (stop?.kind === 'finished') { state = 'finished'; end = text.length - 1; }
    else if (stop) {
      state = 'stopped';
      end = index.get(stop.block) ?? lastRead(shares); // the reader's own word beats what was on screen
    } else {
      state = now - new Date(r.last_seen_at) < QUIET ? 'reading' : 'left';
      end = lastRead(shares);
      if (state === 'left' && levels[text.length - 1] === 2) { state = 'finished'; end = text.length - 1; }
    }
    if (end !== null) levels = levels.map((l, i) => (i > end ? 0 : l));
    return { ...r, state, end, levels, comments: r.stops.filter((s) => s.comment) };
  });
  const settled = people.filter((p) => ['finished', 'stopped', 'left'].includes(p.state));
  const gone = settled.filter((p) => p.state !== 'finished');
  for (const s of sections) {
    s.lost = gone.filter((p) => p.end >= s.from && p.end <= s.to);
    s.left = settled.length - gone.filter((p) => p.end <= s.to).length;
  }
  return { text, sections, people, settled, gone, focus: findFocus(sections, gone, text.length) };
}

// Where most of the bouncing happened: a titled section if one holds at least half of it,
// otherwise the tightest short run of paragraphs that does. Null when it's genuinely spread out.
function findFocus(sections, gone, total) {
  const enough = (n) => n >= 2 && n * 2 >= gone.length;
  const top = sections.filter((s) => !s.lead).reduce((a, b) => (b.lost.length > (a?.lost.length || 0) ? b : a), null);
  if (top && enough(top.lost.length)) return { count: top.lost.length, from: top.from, to: top.to, where: `in “${top.name}”` };
  const span = Math.min(5, Math.max(3, Math.ceil(total * 0.2)));
  let best = null;
  for (const { end: from } of gone) {
    const hits = gone.filter((p) => p.end >= from && p.end < from + span).map((p) => p.end);
    const to = Math.max(...hits);
    if (!best || hits.length > best.count || (hits.length === best.count && to - from < best.to - best.from)) best = { count: hits.length, from, to };
  }
  if (!best || !enough(best.count) || total <= span) return null;
  return { ...best, where: best.from === best.to ? `in paragraph ${best.from + 1}` : `between paragraphs ${best.from + 1} and ${best.to + 1}` };
}

export function headline(d) {
  const n = d.settled.length, opened = d.people.filter((p) => p.state !== 'unopened').length;
  if (!d.people.length) return 'No readers yet';
  if (!opened) return 'No one has opened it yet';
  if (!n) return `${plural(opened, 'reader')} still reading`;
  if (!d.gone.length) return n === 1 ? 'The first reader made it to the end' : `All ${n} readers made it to the end`;
  if (d.focus) return `${d.focus.count} of ${n} readers bounced ${d.focus.where}`;
  if (d.gone.length === 1) return `1 of ${n} readers bounced`.replace('1 of 1 readers', 'The first reader');
  return `${d.gone.length} of ${n} readers bounced, all over the place`;
}

function subline(d) {
  const c = (s) => d.people.filter((p) => p.state === s).length;
  const bits = [];
  if (c('finished')) bits.push(`${c('finished')} finished`);
  if (c('reading')) bits.push(`${c('reading')} still reading, not counted yet`);
  if (c('unopened')) bits.push(`${c('unopened')} ${c('unopened') === 1 ? "hasn't" : "haven't"} opened it`);
  return bits.length ? bits.join(', ').replace(/^./, (x) => x.toUpperCase()) + '.' : '';
}

const LEVEL = ['Not reached', 'Skimmed', 'Read'];

export function resultsView(version, readers) {
  const d = analyse(version, readers), n = d.settled.length;
  const root = h('section.results', {}, h('h1', {}, headline(d)), h('p.muted', {}, subline(d)));
  if (!d.people.some((p) => p.state !== 'unopened')) return root;

  if (n) root.append(
    h('h2', {}, 'Still reading at the end of each section'),
    h('div.bars', { role: 'list' }, d.sections.map((s) => h('div.bar' + (d.focus && s.lost.some((p) => p.end >= d.focus.from && p.end <= d.focus.to) ? '.worst' : ''), { role: 'listitem' },
      h('div.bar-name', {}, s.name, s.lead && h('small', {}, s.lead)),
      h('div.bar-track', { 'aria-hidden': 'true' },
        h('i.kept', { style: { width: `${(s.left / n) * 100}%` } }),
        h('i.lost', { style: { width: `${(s.lost.length / n) * 100}%` } })),
      h('div.bar-num', {}, `${s.left} of ${n}`, s.lost.length > 0 && h('span', {}, `${s.lost.length} bounced`))))));

  const said = d.people.flatMap((p) => p.comments.map((c) => ({ p, c, at: d.text.findIndex((b) => b.id === c.block) }))).sort((a, b) => a.at - b.at);
  if (said.length) root.append(h('h2', {}, 'What they said'), h('ul.said', {}, said.map(({ p, c, at }) => h('li', {},
    h('p', {}, c.comment),
    h('p.small.muted', {}, c.kind === 'finished' ? `${p.name}, after finishing` : `${p.name}, bouncing at “${textOf(d.text[Math.max(at, 0)]).split(' ').slice(0, 7).join(' ')}…”`)))));

  // One column per reader, one row per paragraph.
  const cols = d.people.filter((p) => p.state !== 'unopened').sort((a, b) => a.end - b.end);
  const tip = h('p.tip.small', { 'aria-live': 'polite' }, 'Tap a paragraph to read it.');
  const grid = h('div.grid', { style: { '--n': cols.length } },
    h('div.g-row.g-head', {}, h('div.g-text'), h('div.g-cells', {}, cols.map((p) => h('div.g-name', { title: p.name }, h('span', {}, p.name))))),
    d.sections.map((s) => [h('div.g-sec', {}, s.name), s.blocks.map((b) => {
      const i = d.text.indexOf(b);
      const row = h('button.g-row', { type: 'button', 'aria-expanded': 'false', onclick() {
        const on = row.getAttribute('aria-expanded') !== 'true';
        row.setAttribute('aria-expanded', on);
      } },
      h('div.g-text', {}, h('span.g-n', {}, String(i + 1)), textOf(b)),
      h('div.g-cells', {}, cols.map((p) => {
        const ended = p.end === i && (p.state === 'stopped' || p.state === 'left');
        const label = `${p.name}: ${ended ? (p.state === 'stopped' ? 'bounced here' : 'slipped away here') : LEVEL[p.levels[i]].toLowerCase()}`;
        return h(`i.l${p.levels[i]}${ended ? (p.state === 'stopped' ? '.stop' : '.quiet') : ''}`, { title: label, role: 'img', 'aria-label': label });
      })));
      return row;
    })]));
  root.append(h('h2', {}, 'Each reader, paragraph by paragraph'),
    h('div.key', {}, h('span', {}, h('i.l2'), 'Read'), h('span', {}, h('i.l1'), 'Skimmed'), h('span', {}, h('i.l0'), 'Not reached'),
      h('span', {}, h('i.l2.stop'), 'Bounced'), h('span', {}, h('i.l2.quiet'), 'Slipped away')),
    tip, grid,
    h('p.small.muted.note', {}, `“Read” means at least ${READ_SHARE * 100}% of the time a paragraph takes at ${WPM} words a minute; anything quicker counts as skimmed. Time is shared between the paragraphs on screen, so where people slipped away without saying is right to within a paragraph or two. With ${plural(cols.length, 'reader')}, treat this as a pointer to where to look, not a percentage.`));
  return root;
}

export const STATE = { unopened: 'Not opened', reading: 'Reading', stopped: 'Bounced', left: 'Slipped away', finished: 'Finished' };
