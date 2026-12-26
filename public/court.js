// The playable hoop on the landing page. Every ball that goes in is a made-up reader: it runs down a sample draft and
// leaves at the paragraph where that reader gave up. Distances are in pixels from the top left of the hero.
import { h } from './dom.js';
import { ball as ballOf, glub } from './ball.js';

const NS = 'http://www.w3.org/2000/svg';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const GRAVITY = 2500, STEP = 1 / 240;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ------------------------------------------------------------ the net */

// A tube of string: points held together by links that can go slack but not stretch. The top row is tied to the rim.
export class Net {
  constructor(x, y, radius, height, back, front) {
    Object.assign(this, { x, y, radius, height, back, front, moving: 0 });
    const N = 12, M = 6, at = (i, r) => r * N + ((i + N) % N);
    this.pts = [];
    this.links = [];
    for (let r = 0; r <= M; r++) for (let i = 0; i < N; i++) {
      const a = ((i + (r % 2) / 2) / N) * Math.PI * 2, f = r / M, w = radius * (1 - 0.62 * f + 0.2 * f * f);
      const p = { hx: x + w * Math.cos(a), hy: y + height * f, hz: w * Math.sin(a), tied: r === 0, row: r };
      this.pts.push(Object.assign(p, { x: p.hx, y: p.hy, z: p.hz, px: p.hx, py: p.hy, pz: p.hz }));
    }
    for (let r = 0; r < M; r++) for (let i = 0; i < N; i++) for (const j of r % 2 ? [i, i + 1] : [i, i - 1]) this.link(at(i, r), at(j, r + 1));
    this.draw();
  }
  link(a, b) {
    const p = this.pts[a], q = this.pts[b];
    this.links.push([p, q, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) * 1.02]);
  }
  // `balls` push the string outwards and drag it down a little on the way through.
  step(balls) {
    let most = 0;
    for (const p of this.pts) {
      if (p.tied) continue;
      const vx = (p.x - p.px) * 0.982, vy = (p.y - p.py) * 0.982, vz = (p.z - p.pz) * 0.982;
      p.px = p.x; p.py = p.y; p.pz = p.z;
      p.x += vx + (p.hx - p.x) * 0.006;
      p.y += vy + (p.hy - p.y) * 0.009;
      p.z += vz + (p.hz - p.z) * 0.006;
      most = Math.max(most, Math.abs(vx) + Math.abs(vy) + Math.abs(vz));
    }
    for (let k = 0; k < 3; k++) {
      for (const [p, q, len] of this.links) {
        const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, d = Math.hypot(dx, dy, dz);
        if (d <= len) continue;
        const s = (d - len) / d / (p.tied || q.tied ? 1 : 2);
        if (!p.tied) { p.x += dx * s; p.y += dy * s; p.z += dz * s; }
        if (!q.tied) { q.x -= dx * s; q.y -= dy * s; q.z -= dz * s; }
      }
      for (const b of balls) for (const p of this.pts) {
        if (p.tied) continue;
        const dx = p.x - b.x, dy = p.y - b.y, dz = p.z, d = Math.hypot(dx, dy, dz) || 1;
        if (d >= b.r) continue;
        const s = b.r / d;
        p.x = b.x + dx * s; p.y = b.y + dy * s + (k ? 0 : clamp(b.vy || 0, 0, 700) * 0.0012); p.z = dz * s;
      }
    }
    for (const p of this.pts) if (p.y < this.y + p.row * 4) p.y = this.y + p.row * 4; // it can fly up, but not turn inside out
    this.moving = most;
  }
  // The flick a net gives when the ball drops out of the bottom.
  flick() {
    const k = 1 / (1 + this.moving * 0.6);
    for (const p of this.pts) if (p.row > 2) { p.py = p.y + (p.row - 2) * 1.3 * k; p.px = p.x - (p.x - this.x) * 0.03 * k * (p.row - 2); }
  }
  draw() {
    let back = '', front = '';
    for (const [p, q] of this.links) {
      const d = `M${p.x.toFixed(1)} ${(p.y + p.z * 0.3).toFixed(1)}L${q.x.toFixed(1)} ${(q.y + q.z * 0.3).toFixed(1)}`;
      if (p.z + q.z > 0) front += d; else back += d;
    }
    this.back.setAttribute('d', back);
    this.front.setAttribute('d', front);
  }
}

// Two layers, so a ball can sit between the far side of the hoop and the near side.
export function hoopLayers(x, y, r) {
  const layer = (cls, sweep) => {
    const s = document.createElementNS(NS, 'svg'), net = document.createElementNS(NS, 'path'), rim = document.createElementNS(NS, 'path');
    s.setAttribute('class', `hoop-layer ${cls}`);
    s.setAttribute('aria-hidden', 'true');
    net.setAttribute('class', 'net');
    rim.setAttribute('class', 'rim');
    rim.setAttribute('d', `M${x - r} ${y}a${r} ${r * 0.3} 0 0 ${sweep} ${r * 2} 0`);
    s.append(net, rim);
    return { svg: s, net };
  };
  return { back: layer('far', 1), front: layer('near', 0) };
}

/* ------------------------------------------------------------ the draft and its readers */

const BARS = [2, 3, 2, 2, 3, 6, 2, 3, 2, 2], SLOW = 5, LAST = BARS.length;
// [name, last paragraph they read, what happened]
const CAST = [
  ['Asha', 8, 'read 80%.', 'Then the doorbell went.'],
  ['Ben', 3, 'read 3 paragraphs.', 'He told you he loved it.'],
  ['Chitra', 10, 'read every word.', 'Nothing but net.'],
  ['Dmitri', 6, 'skimmed 6 paragraphs.', 'It took him nine seconds.'],
  ['Esi', 6, 'read 60%.', 'She bounced at the history lesson.'],
  ['Farid', 6, 'read 6 paragraphs.', 'The tab is still open.'],
  ['Grace', 10, 'read it twice.', 'Grace is your mum.'],
  ['Hari', 6, 'read 60%.', 'Same spot as Esi. Hmm.'],
];

export function court({ hero, line, root }) {
  /* ---- what's on the page */
  const words = [];
  const text = line.textContent;
  line.replaceChildren(...text.split(' ').flatMap((w, i) => { const s = h('span.word', {}, w); words.push(s); return i ? [' ', s] : [s]; }));

  const num = h('b'), who = h('span');
  const board = h('div.board', { 'aria-hidden': 'true' }, h('i.target'), h('div.score', {}, num, who));
  const paras = BARS.map((n) => h('div.para', {}, Array.from({ length: n }, () => h('i')), h('span.marks')));
  const end = h('div.para.the-end', {}, 'The end', h('span.marks'));
  const version = h('span.muted', {}, 'Sample draft, made-up readers');
  const draft = h('div.draft', { 'aria-hidden': 'true' }, h('div.draft-top', {}, h('b', {}, 'The last bus out of Vellamala'), version), paras, end);
  const said = h('p.say', { 'aria-live': 'polite', tabindex: -1 });
  const one = h('button.btn', { type: 'button', onclick: () => { touched(); look(); shoot(main, true); } }, 'Shoot one for me');
  const all = h('button.btn', { type: 'button', onclick: () => { touched(); look(); everyone(true); } }, 'Send everyone in');
  const cutIt = h('button.btn.primary', { type: 'button', hidden: true, onclick: () => cut() }, 'Cut paragraph 6 and try again');
  const again = h('button.btn', { type: 'button', hidden: true, onclick: () => restart() }, 'Start again');
  const rack = h('i.rack');
  const arc = h('i.arc'), chalk = h('div.chalk', { 'aria-hidden': 'true' }, arc);
  root.append(rack, board, draft, said, h('div.row.wrap.controls', {}, one, all, cutIt, again));

  const sky = h('canvas.sky', { 'aria-hidden': 'true' }), pen = sky.getContext('2d');
  hero.prepend(chalk, sky);
  const hint = h('span.hint', { 'aria-hidden': 'true' }, 'Throw me');

  // The buttons sit under the draft, so on a small screen the hoop may be out of sight.
  const look = () => { if (board.getBoundingClientRect().top < 0) root.scrollIntoView({ behavior: calm ? 'instant' : 'smooth', block: 'start' }); };

  /* ---- measurements */
  let R, rim, net, layers, solid, card, slots, home, walls, floor, wide;
  function measure() {
    const o = hero.getBoundingClientRect(), rect = (e) => { const b = e.getBoundingClientRect(); return { l: b.left - o.left, t: b.top - o.top, r: b.right - o.left, b: b.bottom - o.top }; };
    wide = getComputedStyle(hero).display === 'grid';
    R = wide ? 26 : 22;
    const bd = rect(board), px = parseFloat(getComputedStyle(line).fontSize);
    rim = { x: (bd.l + bd.r) / 2, y: bd.b - 16, r: R * 2.05, h: R * 3.3 };
    layers?.back.svg.remove();
    layers?.front.svg.remove();
    layers = hoopLayers(rim.x, rim.y, rim.r);
    hero.append(layers.back.svg, layers.front.svg);
    net = new Net(rim.x, rim.y, rim.r - 2, rim.h, layers.back.net, layers.front.net);
    card = rect(draft);
    slots = [...paras, end].map((e) => ({ e, ...rect(e) }));
    solid = words.map((e) => { const b = rect(e); return { e, l: b.l, r: b.r, t: b.t + px * 0.16, b: b.t + px * 0.88 }; });
    for (const e of hero.querySelectorAll('.pitch .btn')) solid.push({ e, ...rect(e) });
    solid.push({ e: draft, l: card.l, r: card.r, t: card.t, b: card.b });
    const rk = rect(rack);
    if (!wide) solid.push({ l: rk.l, r: rk.r, t: rk.t, b: rk.t + 4 });
    home = wide ? { x: (solid[0].l + solid[0].r) / 2, y: solid[0].t - R } : { x: (rk.l + rk.r) / 2, y: rk.t - R };
    const w = document.documentElement.clientWidth;
    walls = [-o.left, w - o.left];
    floor = o.height;
    const dpr = Math.min(2, devicePixelRatio || 1);
    sky.width = w * dpr;
    sky.height = (o.height + 200) * dpr;
    for (const [k, v] of [['width', w], ['height', o.height + 200], ['left', -o.left]]) sky.style.setProperty(k, `${v}px`);
    for (const [k, v] of [['width', w], ['left', -o.left]]) chalk.style.setProperty(k, `${v}px`);
    arc.style.setProperty('left', `${rim.x + o.left}px`);
    pen.setTransform(dpr, 0, 0, dpr, o.left * dpr, 200 * dpr);
  }

  /* ---- balls */
  const balls = [], bits = [];
  class Ball {
    constructor(el, r) {
      this.skin = h('span', {}, ballOf(r * 2));
      el.prepend(this.skin);
      Object.assign(this, { el, r0: r, r, x: 0, y: 0, vx: 0, vy: 0, a: 0, s: 1, to: 1, squash: 0, mode: 'rest', tail: [], still: 0, air: 0 });
      balls.push(this);
      hero.append(el);
    }
    place() {
      const k = 1 + clamp(this.squash, -0.3, 0.3);
      this.el.style.setProperty('transform', `translate(${this.x - this.r0}px, ${this.y - this.r0}px) scale(${this.s * k}, ${this.s / k})`);
      this.skin.style.setProperty('transform', `rotate(${this.a}rad)`);
    }
    follow(path) { this.path = path; this.t = 0; this.from = [this.x, this.y]; this.mode = 'path'; wake(); }
    gone() { balls.splice(balls.indexOf(this), 1); this.el.remove(); }
  }
  const spare = (x, y) => { const b = new Ball(h('span.ball-out', { 'aria-hidden': 'true' }), R); b.x = x; b.y = y; return b; };

  function land(b, speed, s) {
    b.squash = Math.max(b.squash, clamp(speed / 2600, 0, 0.26));
    if (b.loud && speed > 160) glub(clamp(1.7 - speed / 2200, 0.8, 1.7), clamp(speed / 1500, 0.1, 0.8));
    if (s?.e && speed > 220 && !calm && s.e !== draft) s.e.animate([{ transform: 'none' }, { transform: `translateY(${clamp(speed / 130, 3, 12)}px)`, offset: 0.25 }, { transform: 'translateY(-3px)', offset: 0.6 }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
  }
  function knock(b, nx, ny, deep, bounce, s) {
    b.x += nx * deep; b.y += ny * deep;
    const v = b.vx * nx + b.vy * ny;
    if (v >= 0) return;
    b.touching = true;
    const keep = -v < 90 ? 0 : bounce;
    b.vx -= (1 + keep) * v * nx; b.vy -= (1 + keep) * v * ny;
    if (Math.abs(ny) > 0.7) b.vx *= 0.985;
    if (b.el) land(b, -v, s);
  }
  function collide(b, bounce = 0.7) {
    for (const s of solid) {
      const qx = clamp(b.x, s.l, s.r), qy = clamp(b.y, s.t, s.b), dx = b.x - qx, dy = b.y - qy, d = Math.hypot(dx, dy);
      if (d >= b.r) continue;
      if (d) knock(b, dx / d, dy / d, b.r - d, bounce, s); else knock(b, 0, -1, b.y - s.t + b.r, bounce, s);
    }
    if (b.x < walls[0] + b.r) knock(b, 1, 0, walls[0] + b.r - b.x, bounce);
    if (b.x > walls[1] - b.r) knock(b, -1, 0, b.x - walls[1] + b.r, bounce);
    if (b.y > floor - b.r) knock(b, 0, -1, b.y - floor + b.r, bounce);
  }
  // A kind hoop. Anything thrown up and roughly towards it goes in; so does anything dropped close to it.
  function aim(b) {
    const need = Math.sqrt(2 * GRAVITY * Math.max(60, b.y - rim.y + 70)), side = Math.sign(rim.x - b.x);
    if (b.vy < -420 && b.vx * side > 60) b.vy = Math.min(b.vy, -need);
    else if (b.y > rim.y - 4) return;
    const t = (-b.vy + Math.sqrt(Math.max(0, b.vy * b.vy + 2 * GRAVITY * (rim.y - b.y)))) / GRAVITY, want = (rim.x - b.x) / t;
    const thrown = b.vy < -420, near = Math.abs(b.x + b.vx * t - rim.x) < rim.r * 2.1;
    if (t > 0.05 && (near || (thrown && b.vx * side > Math.abs(want) * 0.4 && b.vx * side < Math.abs(want) * 5))) b.vx = want;
  }
  function fly(b, dt) {
    const was = b.y;
    b.air += dt;
    b.vy += GRAVITY * dt;
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.touching = false;
    if (b.vy > 0 && was <= rim.y && b.y > rim.y && Math.abs(b.x - rim.x) < rim.r * 0.86) return score(b);
    for (const side of [-1, 1]) {
      const dx = b.x - (rim.x + side * rim.r), dy = b.y - rim.y, d = Math.hypot(dx, dy) || 1;
      if (d < b.r + 3) { knock(b, dx / d, dy / d, b.r + 3 - d, 0.6); net.moving = 1; }
    }
    collide(b);
    b.a += (b.vx / b.r) * dt;
    b.still = b.touching && Math.abs(b.vx) < 40 && Math.abs(b.vy) < 40 ? b.still + dt : 0;
    if (b === main && (b.still > 0.25 || b.air > 6)) goHome();
  }
  function through(b, dt) {
    b.vy += GRAVITY * 0.55 * dt;
    b.vy -= b.vy * 7 * dt * (b.vy > 260 ? 1 : 0);
    b.vx += (rim.x - b.x) * 90 * dt - b.vx * 9 * dt;
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.a += dt * 3;
    if (b.y > rim.y + rim.h * 0.86) { net.flick(); read(b); }
  }
  function along(b, dt) {
    const p = b.path[0];
    b.t += dt / p.d;
    const t = Math.min(1, b.t), [x0, y0] = b.from;
    const nx = x0 + (p.x - x0) * t, ny = y0 + (p.y - y0) * t - 4 * p.h * t * (1 - t);
    b.vx = (nx - b.x) / dt; b.vy = (ny - b.y) / dt;
    b.x = nx; b.y = ny;
    b.a += dt * (p.x >= x0 ? 7 : -7);
    if (b.t < 1) return;
    b.path.shift();
    b.t = 0;
    b.from = [p.x, p.y];
    p.land?.();
    if (b.mode === 'path' && !b.path.length) b.mode = 'rest';
  }

  /* ---- the one you hold */
  const main = new Ball(h('button.ball-in', { type: 'button', 'aria-label': 'Shoot the ball through the hoop' }, hint), 26);
  let held = null, shy = true;
  function touched() { shy = false; hint.hidden = true; main.loud = true; }
  hint.hidden = true;
  function goHome(from) {
    main.vx = main.vy = main.still = main.air = 0;
    main.to = main.s = 1;
    if (from) { main.x = home.x; main.y = from; main.tail = []; }
    const far = Math.abs(home.x - main.x);
    if (calm) { main.x = home.x; main.y = home.y; main.mode = 'rest'; main.place(); return; }
    main.follow([{ x: home.x, y: home.y, h: from ? 0 : 60 + far * 0.12, d: from ? 0.34 : 0.4 + far / 2600, land: () => { main.squash = 0.2; } },
      { x: home.x, y: home.y, h: 26, d: 0.26, land: () => { main.squash = 0.1; } }]);
  }
  const at = (e) => { const o = hero.getBoundingClientRect(); return [e.clientX - o.left, e.clientY - o.top]; };
  main.el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    main.el.setPointerCapture(e.pointerId);
    touched();
    const [x, y] = at(e);
    held = { id: e.pointerId, dx: main.x - x, dy: main.y - y, x: main.x, y: main.y, seen: [[performance.now(), x, y]], far: 0 };
    main.mode = 'held';
    main.el.classList.add('grabbed');
    glub(1.5, 0.35);
    wake();
  });
  main.el.addEventListener('pointermove', (e) => {
    if (!held || e.pointerId !== held.id) return;
    const [x, y] = at(e);
    held.far = Math.max(held.far, Math.hypot(x - held.seen[0][1], y - held.seen[0][2]));
    held.x = x + held.dx; held.y = y + held.dy;
    held.seen.push([performance.now(), x, y]);
    if (held.seen.length > 40) held.seen.splice(1, 1);
  });
  const letGo = (e) => {
    if (!held || (e && e.pointerId !== held.id)) return;
    const now = performance.now(), { seen, far } = held, first = seen.find((s) => now - s[0] < 90) || seen.at(-1), last = seen.at(-1);
    const t = Math.max(0.016, (last[0] - first[0]) / 1000);
    held = null;
    main.el.classList.remove('grabbed');
    main.still = main.air = 0;
    main.mode = 'fly';
    if (far < 6) { main.vx = 0; main.vy = -760; } // a tap makes it jump
    else {
      main.vx = clamp(((last[1] - first[1]) / t) * 1.05, -2200, 2200);
      main.vy = clamp(((last[2] - first[2]) / t) * 1.05, -1650, 1800);
      aim(main);
    }
    wake();
  };
  main.el.addEventListener('pointerup', letGo);
  main.el.addEventListener('pointercancel', letGo);
  main.el.addEventListener('click', (e) => { if (!e.detail) { touched(); shoot(main, true); } }); // Enter or Space
  function hold(b) {
    const was = b.y, px = b.x;
    b.x += (held.x - b.x) * 0.45; b.y += (held.y - b.y) * 0.45;
    b.a += (b.x - px) / b.r;
    if (was <= rim.y && b.y > rim.y && Math.abs(b.x - rim.x) < rim.r * 0.8) { held = null; b.el.classList.remove('grabbed'); b.vx = 0; b.vy = 420; score(b); }
  }
  function shoot(b, loud) {
    if (b === main && !['rest', 'path', 'fly'].includes(b.mode)) return;
    b.loud = loud;
    if (calm) return score(b);
    const up = Math.abs(b.y - rim.y) / 2 + 110;
    b.follow([{ x: rim.x, y: rim.y + 1, h: up, d: 0.5 + Math.hypot(rim.x - b.x, rim.y - b.y) / 1900, land: () => score(b) }]);
  }

  /* ---- a basket is a reader */
  let version2 = false, next = 0, done = 0, counts = Array(LAST + 1).fill(0), crowd = false;
  const say = (strong, rest = '') => said.replaceChildren(h('b', {}, strong), rest && ` ${rest}`);
  function score(b) {
    if (b.loud) { glub(1.8, 0.7); glub(1.2, 0.5, 0.09); }
    const c = b === main ? spare(b.x, b.y) : b;
    Object.assign(c, { vx: b.vx * 0.2, vy: clamp(b.vy, 260, 640), mode: 'net', loud: b.loud, a: b.a, tail: b.tail, reader: next < CAST.length ? CAST[next++] : null });
    if (b === main) { main.tail = []; main.mode = 'away'; main.el.classList.add('hide'); setTimeout(() => { main.el.classList.remove('hide'); goHome(-Math.max(120, home.y)); }, calm ? 0 : 420); }
    buttons();
    if (calm) return read(c);
    wake();
  }
  const show = (n, name) => { board.classList.add('on'); num.textContent = `${n * 10}%`; who.textContent = name; };
  const paint = () => slots.forEach(({ e }, i) => e.style.setProperty('--p', next ? Math.min(100, (counts[i] / next) * 100) : 0));
  function mark(i) { const m = h('span.mark', {}, ballOf(14)); slots[i].e.querySelector('.marks').append(m); }

  function read(c) {
    const who2 = c.reader, small = 0.42, r = c.r0 * small;
    if (!who2) { c.to = 0.8; return c.follow([{ x: card.l - 30, y: card.t - 10, h: 40, d: 0.4 }, { x: card.l - 90, y: floor + 80, h: 40, d: 0.6, land: () => c.gone() }]); }
    const stop = version2 && who2[0] !== 'Ben' ? LAST : who2[1], path = [];
    const step = (i) => { counts[i]++; paint(); show(i + 1, who2[0]); };
    if (calm) { for (let i = 0; i < stop; i++) step(i); if (stop === LAST) counts[LAST]++; paint(); mark(stop === LAST ? LAST : stop - 1); c.gone(); return over(who2, stop); }
    c.to = small;
    for (let i = 0; i < stop; i++) {
      const s = slots[i], w = s.r - s.l, slow = i === SLOW && !version2;
      const spots = slow ? [[0.16, 0], [0.46, 0.38], [0.76, 0.74]] : [[i % 2 ? 0.66 : 0.24, 0]];
      spots.forEach(([fx, fy], k) => path.push({ x: s.l + w * fx, y: s.t + (s.b - s.t) * fy - r, h: slow ? 20 : 15, d: slow ? 0.24 : i ? 0.17 : 0.24, land: () => {
        c.squash = 0.2;
        if (c.loud) glub(0.9 + i * 0.07, 0.3);
        if (!k) step(i);
        s.e.animate([{ transform: 'none' }, { transform: 'translateY(2.5px)', offset: 0.3 }, { transform: 'none' }], { duration: 240 });
      } }));
    }
    const s = slots[stop === LAST ? LAST : stop - 1];
    path.push({ x: card.r + 12, y: (s.t + s.b) / 2 - 2, h: 34, d: 0.3, land: () => {
      if (stop === LAST) { counts[LAST]++; paint(); burst(card.r + 6, (s.t + s.b) / 2, crowd ? 10 : 26); }
      mark(stop === LAST ? LAST : stop - 1);
      if (c.loud) glub(stop === LAST ? 2 : 0.7, 0.6);
      over(who2, stop);
    } }, { x: Math.min(card.r + 80 + Math.random() * 60, walls[1] - 14), y: floor + 90, h: 70, d: 0.75, land: () => c.gone() });
    c.follow(path);
  }
  function over([name,, what, why], stop) {
    done++;
    if (done < CAST.length) return crowd ? null : say(`${name} ${what}`, why);
    crowd = false;
    const stayed = counts[LAST];
    if (version2) {
      say(`${stayed} of 8 readers made it to the end.`, 'Ben still left at paragraph 3. You can’t please Ben.');
      rain();
    } else {
      draft.classList.add('found');
      say('4 of 8 readers bounced at paragraph 6.', 'That’s the one to fix.');
    }
    buttons();
  }
  function buttons() {
    one.hidden = all.hidden = crowd || next >= CAST.length;
    cutIt.hidden = version2 || done < CAST.length;
    again.hidden = !version2 || done < CAST.length;
  }
  function everyone(loud) {
    const left = CAST.length - next;
    crowd = left > 1;
    for (let i = 0; i < left; i++) setTimeout(() => {
      const b = spare(rim.x + (i % 2 ? 1 : -1) * (150 + ((i * 47) % 90)), wide ? -120 : rim.y - 260);
      b.loud = loud && i % 2 === 0;
      shoot(b, b.loud);
    }, calm ? 0 : i * 230);
    one.hidden = all.hidden = true;
  }
  function clear() {
    next = done = 0;
    counts = counts.map(() => 0);
    paint();
    for (const m of draft.querySelectorAll('.mark')) m.remove();
    draft.classList.remove('found');
    board.classList.remove('on');
  }
  function cut() {
    touched();
    clear();
    version2 = true;
    version.textContent = 'Version 2, paragraph 6 cut';
    draft.classList.add('cut');
    say('Version 2.', 'Same eight readers.');
    cutIt.hidden = true;
    said.focus({ preventScroll: true });
    look();
    setTimeout(() => { measure(); everyone(true); }, calm ? 0 : 620);
  }
  function restart() {
    version2 = false;
    version.textContent = 'Sample draft, made-up readers';
    draft.classList.remove('cut');
    clear();
    buttons();
    greet();
    one.focus({ preventScroll: true });
    setTimeout(measure, calm ? 0 : 520);
  }
  const greet = () => say('Every ball is a reader.', 'Throw it in and see how far they get.');

  /* ---- confetti, and a downpour of small basketballs */
  const SEAMS = new Path2D('M20 0v40M0 20h40M6 5c7 8 7 22 0 30M34 5c-7 8-7 22 0 30');
  function burst(x, y, n) {
    for (let i = 0; i < n; i++) { const a = -Math.PI * (0.1 + 0.8 * Math.random()), v = 260 + Math.random() * 520; bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 2.5 + Math.random() * 3.5, a: 0, life: 1.1, dot: true }); }
  }
  function rain() {
    if (calm) return;
    const n = wide ? 90 : 46, w = walls[1] - walls[0];
    for (let i = 0; i < n; i++) bits.push({ x: walls[0] + 14 + Math.random() * (w - 28), y: -160 - Math.random() * 900, vx: (Math.random() - 0.5) * 160, vy: 0, r: 7 + Math.random() * 8, a: Math.random() * 6, life: 4.6 + Math.random(), dot: false });
    for (let i = 0; i < 6; i++) glub(0.9 + Math.random() * 0.9, 0.35, 0.25 + i * 0.16);
    wake();
  }
  function drawSky() {
    pen.save();
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, sky.width, sky.height);
    pen.restore();
    for (const b of balls) for (let i = 1; i < b.tail.length; i++) {
      const [x0, y0] = b.tail[i - 1], [x1, y1] = b.tail[i], f = i / b.tail.length;
      pen.strokeStyle = `rgba(244, 123, 48, ${(0.34 * f * f).toFixed(3)})`;
      pen.lineWidth = b.r * 1.7 * f;
      pen.lineCap = 'round';
      pen.beginPath(); pen.moveTo(x0, y0); pen.lineTo(x1, y1); pen.stroke();
    }
    for (const p of bits) {
      pen.globalAlpha = clamp(p.life * 2.5, 0, 1);
      pen.fillStyle = '#f47b30';
      pen.beginPath(); pen.arc(p.x, p.y, p.r, 0, 7); pen.fill();
      if (!p.dot) {
        pen.save();
        pen.clip();
        pen.translate(p.x, p.y); pen.rotate(p.a); pen.scale(p.r / 20, p.r / 20); pen.translate(-20, -20);
        pen.strokeStyle = '#401c08'; pen.lineWidth = 2.6; pen.stroke(SEAMS);
        pen.restore();
      }
    }
    pen.globalAlpha = 1;
  }

  /* ---- one loop for everything, asleep when nothing moves */
  let awake = 0, before = 0, owed = 0;
  function wake() { if (!awake) { before = performance.now(); awake = requestAnimationFrame(frame); } }
  function frame(now) {
    const dt = Math.min(0.034, (now - before) / 1000);
    before = now;
    owed += dt;
    for (const b of balls) if (b.mode === 'held') hold(b); else if (b.mode === 'path') along(b, dt || STEP);
    let n = 0;
    while (owed >= STEP) {
      owed -= STEP;
      for (const b of [...balls]) if (b.mode === 'fly') fly(b, STEP); else if (b.mode === 'net') through(b, STEP);
      if (n++ % 2 === 0) {
        net.step(balls.filter((b) => b.mode === 'net' || (b.y > rim.y && b.y < rim.y + rim.h + b.r && Math.abs(b.x - rim.x) < rim.r + b.r && b.mode !== 'path')));
        for (const p of bits) {
          p.vy += GRAVITY * (p.dot ? 0.5 : 0.62) * STEP * 2;
          p.x += p.vx * STEP * 2; p.y += p.vy * STEP * 2;
          if (!p.dot && p.y > -20) collide(p, 0.56);
          p.a += (p.vx / p.r) * STEP * 2;
          p.life -= STEP * 2;
        }
      }
    }
    for (let i = bits.length; i--;) if (bits[i].life <= 0) bits.splice(i, 1);
    let busy = bits.length > 0 || net.moving > 0.05;
    hint.hidden = !shy || main.mode !== 'rest';
    for (const b of balls) {
      b.s += (b.to - b.s) * Math.min(1, dt * 12);
      b.r = b.r0 * b.s;
      b.squash *= Math.exp(-dt * 11);
      if (b.mode === 'rest') { b.tail.shift(); b.tail.shift(); } else b.tail.push([b.x, b.y]);
      if (b.tail.length > (Math.hypot(b.vx, b.vy) > 420 ? 13 : 5)) b.tail.splice(0, 2);
      if (b.mode !== 'rest' && b.mode !== 'away') busy = true;
      if (b.squash > 0.004 || b.tail.length) busy = true;
      b.place();
    }
    net.draw();
    drawSky();
    awake = busy ? requestAnimationFrame(frame) : 0;
  }

  /* ---- hello */
  function settle() {
    measure();
    if (main.r0 !== R) { main.r0 = main.r = R; main.skin.replaceChildren(ballOf(R * 2)); }
    if (main.mode === 'rest' || main.mode === 'fly') { main.x = home.x; main.y = home.y; main.mode = 'rest'; }
    main.place();
    paint();
  }
  settle();
  greet();
  let width = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; settle(); wake(); } });
  // The net moves out of the way of a passing cursor.
  hero.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || held || calm) return;
    const [x, y] = at(e);
    if (Math.abs(x - rim.x) < rim.r && y > rim.y && y < rim.y + rim.h) { net.step([{ x, y, r: 15, vy: 0 }]); net.moving = 1; wake(); }
  });

  // First time: follow the bouncing ball along the headline, then into the hoop.
  const sing = () => {
    if (!shy) return;
    const path = solid.slice(0, words.length).map((s, i) => ({ x: (s.l + s.r) / 2, y: s.t - R, h: 44, d: i ? 0.3 : 0.24, land: () => { land(main, 620, s); main.a += 0.4; } }));
    if (wide) main.follow([...path, { x: rim.x, y: rim.y + 1, h: Math.abs(solid[words.length - 1].t - rim.y) / 2 + 130, d: 0.72, land: () => score(main) }]);
    else main.follow([...path, { x: home.x, y: home.y, h: 40, d: 0.62, land: () => { main.squash = 0.24; } }]);
  };
  if (!calm && scrollY < 80) setTimeout(sing, 650);
  if (!calm) {
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect();
      if (!wide) setTimeout(() => { if (shy && main.mode === 'rest') shoot(main, false); }, 500);
    }, { threshold: 0.7 });
    seen.observe(board);
  }
}

/* ------------------------------------------------------------ one ball, one hoop, for the waitlist */

export function swish() {
  const W = 200, x = 100, y = 58, r = 24, R = 50, layers = hoopLayers(x, y, R);
  const b = h('span.ball-out', {}, h('span', {}, ballOf(r * 2))), box = h('div.swish', { 'aria-hidden': 'true' }, layers.back.svg, b, layers.front.svg);
  const net = new Net(x, y, R - 2, 80, layers.back.net, layers.front.net), floor = 190;
  let by = floor - r, vy = 0, bx = x, inNet = false;
  const put = (a = 0) => { b.style.setProperty('transform', `translate(${bx - r}px, ${by - r}px)`); b.firstChild.style.setProperty('transform', `rotate(${a}rad)`); };
  put();
  glub(1.4, 0.8, calm ? 0 : 0.42);
  glub(1, 0.5, calm ? 0.2 : 0.72);
  if (calm) return box;
  let t0 = 0, last = 0, owed = 0, a = 0;
  by = -140;
  put();
  const frame = (now) => {
    t0 ||= now;
    last ||= now;
    owed += Math.min(0.034, (now - last) / 1000);
    last = now;
    while (owed >= 1 / 120) {
      owed -= 1 / 120;
      const inside = by > y && by < y + 70;
      vy += (inside ? 1300 : 2300) / 120;
      if (inside && vy > 280) vy -= (vy * 7) / 120;
      by += vy / 120;
      if (inNet && !inside) net.flick();
      inNet = inside;
      if (by > floor - r) { by = floor - r; vy = Math.abs(vy) < 80 ? 0 : -vy * 0.55; }
      a += 0.02;
      net.step([{ x: bx, y: by, r, vy }]);
    }
    put(a);
    net.draw();
    if (now - t0 < 4000) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return box;
}
