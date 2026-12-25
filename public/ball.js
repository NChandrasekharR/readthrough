// The basketball: how it looks, how it hops, and the glub it makes.
const NS = 'http://www.w3.org/2000/svg';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function ball(size = 20) {
  const s = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 40 40', width: size, height: size, class: 'ball', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  const add = (tag, at) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); s.append(e); };
  add('circle', { cx: 20, cy: 20, r: 20, class: 'ball-skin' });
  add('path', { d: 'M20 0v40M0 20h40M6 5c7 8 7 22 0 30M34 5c-7 8-7 22 0 30', class: 'ball-seam' });
  return s;
}

// A short sine that dips and then swoops up, which the ear hears as a bubble. Bigger pitch means a smaller bubble.
export function glubOn(ctx, at, pitch = 1, loud = 1) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(230 * pitch, at);
  o.frequency.exponentialRampToValueAtTime(120 * pitch, at + 0.055);
  o.frequency.exponentialRampToValueAtTime(520 * pitch, at + 0.16);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.34 * loud, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.1 * loud, at + 0.06);
  g.gain.exponentialRampToValueAtTime(0.3 * loud, at + 0.1);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.19);
  o.connect(g).connect(ctx.destination);
  o.start(at);
  o.stop(at + 0.2);
}

let ctx;
export const sound = { on: true };
// Browsers only allow sound after a tap, so this is only ever called from one.
export function glub(pitch = 1, loud = 1, wait = 0) {
  if (!sound.on) return;
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume?.();
    glubOn(ctx, ctx.currentTime + wait, pitch, loud);
  } catch { /* no sound here, and that's fine */ }
}

// One hop in place, squashing on the landing.
export function hop(el, height = 14) {
  if (!el || calm() || !el.animate) return;
  el.animate([
    { transform: 'translateY(0) scale(1.14, .84)', easing: 'cubic-bezier(.2, .7, .4, 1)' },
    { transform: `translateY(-${height}px) scale(.97, 1.04) rotate(70deg)`, offset: 0.42, easing: 'cubic-bezier(.6, 0, .8, .4)' },
    { transform: 'translateY(0) scale(1.16, .82) rotate(120deg)', offset: 0.78, easing: 'ease-out' },
    { transform: 'translateY(0) scale(1) rotate(120deg)' },
  ], { duration: 460 });
}

// The big ball on the splash. It bounces by itself; tap it for a higher one.
export function bigBall() {
  const b = ball(76), spin = document.createElement('span'), jump = document.createElement('span'), box = document.createElement('button'), floor = document.createElement('i');
  spin.className = 'spin'; jump.className = 'jump'; box.className = 'court'; floor.className = 'floor';
  box.type = 'button';
  box.setAttribute('aria-label', 'Bounce the ball');
  spin.append(b); jump.append(spin); box.append(floor, jump);
  let n = 0;
  box.addEventListener('click', () => { glub(1 + (n++ % 4) * 0.16); hop(spin, 34); });
  return box;
}

// Bounces a ball out of `inside` by the far side, one glub per landing. Resolves when it has gone.
export async function bounceAway(inside, from) {
  const steps = 3, time = 1050;
  for (let i = 0; i < steps; i++) glub(1 + i * 0.22, 1 - i * 0.22, (i * time) / steps / 1000);
  if (calm() || !inside.animate) return;
  const a = inside.getBoundingClientRect(), f = from.getBoundingClientRect();
  const across = document.createElement('span'), up = document.createElement('span');
  across.className = 'flyer';
  up.append(ball(44));
  across.append(up);
  inside.append(across);
  const x0 = f.left - a.left + f.width / 2 - 22, x1 = x0 > a.width / 2 ? -80 : a.width + 60;
  across.style.setProperty('bottom', '24px');
  const x = across.animate([{ transform: `translateX(${x0}px)` }, { transform: `translateX(${x1}px)` }], { duration: time, easing: 'linear', fill: 'forwards' });
  const frames = [], turn = x1 < 0 ? -1 : 1;
  for (let i = 0; i < steps; i++) {
    const h = 150 - i * 34;
    frames.push({ offset: i / steps, transform: `translateY(0) scale(1.18, .8) rotate(${turn * i * 150}deg)`, easing: 'cubic-bezier(.2, .7, .4, 1)' },
      { offset: (i + 0.5) / steps, transform: `translateY(-${h}px) scale(.97, 1.04) rotate(${turn * (i * 150 + 75)}deg)`, easing: 'cubic-bezier(.6, 0, .8, .4)' });
  }
  frames.push({ offset: 1, transform: `translateY(0) rotate(${turn * steps * 150}deg)` });
  up.animate(frames, { duration: time });
  await Promise.race([x.finished.catch(() => {}), new Promise((ok) => setTimeout(ok, time + 200))]);
  across.remove();
}
