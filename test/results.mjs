// Checks how results read for articles with and without headings.
import assert from 'node:assert/strict';
import { analyse, headline } from '../public/results.js';
import { sectionsOf } from '../public/blocks.js';
const p = (i, n = 60) => ({ id: 'p' + i, type: 'p', runs: [{ t: `Start of paragraph ${i} ` + 'word '.repeat(n) }] });
const hd = (i, t) => ({ id: 'h' + i, type: 'h', runs: [{ t }] });
const names = (b) => sectionsOf(b).map((s) => s.name);
const many = (n, len) => Array.from({ length: n }, (_, i) => p(i + 1, len?.(i)));
const bounced = (block, i) => ({ id: i, name: 'R' + i, visits: 1, last_seen_at: '2020-01-01', times: {}, stops: [{ kind: 'stopped', block, comment: '', resumed: false }] });

assert.deepEqual(sectionsOf([]), []);
assert.deepEqual(names(many(1)), ['Paragraph 1']);
assert.deepEqual(names(many(3)), ['Paragraph 1', 'Paragraph 2', 'Paragraph 3']);
assert.deepEqual(names(many(12)), ['Paragraphs 1 to 2', 'Paragraphs 3 to 4', 'Paragraphs 5 to 6', 'Paragraphs 7 to 8', 'Paragraphs 9 to 10', 'Paragraphs 11 to 12']);
for (const n of [5, 7, 20, 41]) { // every paragraph lands in exactly one part, in order, however uneven they are
  const b = many(n, (i) => (i % 5 === 0 ? 300 : 12));
  assert.deepEqual(sectionsOf(b).flatMap((s) => s.blocks), b);
  assert.ok(sectionsOf(b).length <= 6);
}
assert.deepEqual(names([p(1), hd(1, 'The road up'), p(2), hd(2, 'Down again'), p(3)]), ['Opening', 'The road up', 'Down again']);
// H3 only starts a section when there's nothing bigger
const hx = (i, l, t) => ({ id: 'x' + i, type: 'h' + l, runs: [{ t }] });
assert.deepEqual(names([hx(1, 1, 'One'), p(1), hx(2, 3, 'Small'), p(2), hx(3, 2, 'Two'), p(3)]), ['One', 'Two']);
assert.deepEqual(names([hx(1, 3, 'A'), p(1), hx(2, 3, 'B'), p(2)]), ['A', 'B']);
const plain = many(12), titled = [p(1), hd(1, 'The road up'), p(2), p(3)];
assert.equal(headline(analyse({ blocks: plain }, ['p5', 'p6', 'p5', 'p1'].map(bounced))), '3 of 4 readers bounced between paragraphs 5 and 6');
// a cluster that straddles two parts, or two titled sections, is still one cluster
assert.equal(headline(analyse({ blocks: plain }, ['p6', 'p6', 'p7', 'p7', 'p1'].map(bounced))), '4 of 5 readers bounced between paragraphs 6 and 7');
assert.equal(headline(analyse({ blocks: plain }, ['p4', 'p4', 'p12'].map(bounced))), '2 of 3 readers bounced in paragraph 4');
assert.equal(headline(analyse({ blocks: plain }, ['p1', 'p5', 'p9', 'p12'].map(bounced))), '4 of 4 readers bounced, all over the place');
assert.equal(headline(analyse({ blocks: plain }, ['p5'].map(bounced))), 'The first reader bounced');
assert.equal(headline(analyse({ blocks: titled }, ['p2', 'p3'].map(bounced))), '2 of 2 readers bounced in “The road up”');
console.log('PASS sections with and without headings');
