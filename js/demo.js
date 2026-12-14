// Animated stick-figure demos for each exercise (side view, facing left).
// Each demo is two keyframes the figure moves between, plus optional props.

const L = 20; // arm segment length used by the push-up generator

function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y }; }
function add(a, b) { return { x: a.x + b.x, y: a.y + b.y }; }
function mul(a, k) { return { x: a.x * k, y: a.y * k }; }
function len(a) { return Math.hypot(a.x, a.y); }
function lerp(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
function norm(a) { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; }

// Intersections of circles (c1, r1) and (c2, r2).
function circles(c1, r1, c2, r2) {
  const d = len(sub(c2, c1));
  if (d > r1 + r2 || d < Math.abs(r1 - r2) || d === 0) {
    const m = add(c1, mul(norm(sub(c2, c1)), r1));
    return [m, m];
  }
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const u = norm(sub(c2, c1));
  const m = add(c1, mul(u, a));
  return [{ x: m.x - u.y * h, y: m.y + u.x * h }, { x: m.x + u.y * h, y: m.y - u.x * h }];
}

/** Push-up pose: hands at W, pivot F (feet, or knees), elbow angle in degrees. */
function pushupPose(W, F, elbowDeg, knee) {
  const dTop = 2 * L * Math.sin((175 * Math.PI) / 360);
  const R = Math.sqrt(len(sub(F, W)) ** 2 + dTop ** 2);
  const d = 2 * L * Math.sin((elbowDeg * Math.PI) / 360);
  const up = norm({ x: -(W.y - F.y), y: W.x - F.x }); // perpendicular, away from floor/wall
  const [s1, s2] = circles(W, d, F, R);
  const S = (s1.x - W.x) * up.x + (s1.y - W.y) * up.y > (s2.x - W.x) * up.x + (s2.y - W.y) * up.y ? s1 : s2;
  const [e1, e2] = circles(S, L, W, L);
  const E = len(sub(e1, F)) < len(sub(e2, F)) ? e1 : e2; // elbows point back toward the feet
  const body = norm(sub(S, F));
  const head = add(S, mul(body, 13));
  if (knee) {
    const hip = lerp(F, S, 0.45);
    return { head, sh: S, el: E, wr: W, hip, kn: F, an: add(F, { x: 22, y: -10 }) };
  }
  return { head, sh: S, el: E, wr: W, hip: lerp(F, S, 0.5), kn: lerp(F, S, 0.25), an: F };
}

const P = (x, y) => ({ x, y });

export const DEMOS = {
  pushup_full: { frames: [pushupPose(P(60, 110), P(175, 110), 175), pushupPose(P(60, 110), P(175, 110), 80)] },
  pushup_knee: { frames: [pushupPose(P(60, 110), P(140, 110), 175, true), pushupPose(P(60, 110), P(140, 110), 80, true)] },
  pushup_incline: {
    props: [{ rect: [45, 80, 30, 30] }],
    frames: [pushupPose(P(60, 80), P(175, 110), 175), pushupPose(P(60, 80), P(175, 110), 80)],
  },
  pushup_wall: {
    props: [{ rect: [40, 5, 8, 105] }],
    frames: [pushupPose(P(48, 52), P(112, 110), 175), pushupPose(P(48, 52), P(112, 110), 80)],
  },
  pike: {
    frames: [
      { head: P(76, 92), sh: P(84, 80), el: P(72, 95), wr: P(60, 110), hip: P(108, 52), kn: P(129, 81), an: P(150, 110) },
      { head: P(62, 104), sh: P(70, 94), el: P(84, 100), wr: P(60, 110), hip: P(106, 58), kn: P(128, 84), an: P(150, 110) },
    ],
  },
  dips: {
    props: [{ rect: [118, 68, 40, 6] }, { rect: [150, 68, 6, 42] }, { rect: [120, 74, 4, 36] }],
    frames: [
      { head: P(112, 16), sh: P(115, 29), el: P(118, 49), wr: P(120, 69), hip: P(110, 66), kn: P(76, 70), an: P(72, 110) },
      { head: P(110, 38), sh: P(113, 51), el: P(132, 46), wr: P(120, 69), hip: P(108, 88), kn: P(76, 84), an: P(72, 110) },
    ],
  },
  superman: {
    frames: [
      { head: P(36, 102), sh: P(50, 106), el: P(32, 106), wr: P(14, 106), hip: P(100, 107), kn: P(128, 107), an: P(156, 107) },
      { head: P(37, 91), sh: P(52, 97), el: P(34, 92), wr: P(16, 87), hip: P(100, 107), kn: P(128, 104), an: P(155, 96) },
    ],
    hold: 2000,
  },
  plank: {
    frames: [
      { head: P(42, 80), sh: P(55, 86), el: P(55, 108), wr: P(76, 108), hip: P(115, 97), kn: P(145, 102), an: P(175, 108) },
      { head: P(42, 80), sh: P(55, 86), el: P(55, 108), wr: P(76, 108), hip: P(115, 98), kn: P(145, 101), an: P(175, 108) },
    ],
  },
  squat: {
    frames: [
      { head: P(100, 13), sh: P(100, 26), el: P(82, 30), wr: P(64, 32), hip: P(100, 60), kn: P(100, 85), an: P(100, 110) },
      { head: P(86, 48), sh: P(91, 60), el: P(73, 62), wr: P(55, 62), hip: P(112, 88), kn: P(86, 88), an: P(100, 110) },
    ],
  },
  lunge: {
    frames: [
      { head: P(100, 13), sh: P(100, 26), el: P(100, 43), wr: P(100, 60), hip: P(100, 60), kn: P(88, 85), an: P(80, 110), kn2: P(112, 85), an2: P(122, 110) },
      { head: P(100, 38), sh: P(100, 51), el: P(100, 68), wr: P(100, 85), hip: P(100, 85), kn: P(75, 85), an: P(75, 110), kn2: P(116, 106), an2: P(140, 108) },
    ],
  },
  bridge: {
    frames: [
      { head: P(36, 102), sh: P(50, 106), el: P(70, 108), wr: P(90, 108), hip: P(100, 106), kn: P(127, 84), an: P(140, 108) },
      { head: P(36, 102), sh: P(50, 106), el: P(70, 108), wr: P(90, 108), hip: P(100, 87), kn: P(130, 76), an: P(140, 108) },
    ],
    hold: 1000,
  },
  legraise: {
    frames: [
      { head: P(36, 102), sh: P(50, 106), el: P(72, 108), wr: P(94, 108), hip: P(100, 106), kn: P(128, 104), an: P(156, 101) },
      { head: P(36, 102), sh: P(50, 106), el: P(72, 108), wr: P(94, 108), hip: P(100, 106), kn: P(108, 79), an: P(113, 51) },
    ],
  },
};

const BONES = [['sh', 'el'], ['el', 'wr'], ['sh', 'hip'], ['hip', 'kn'], ['kn', 'an'], ['hip', 'kn2'], ['kn2', 'an2']];
const NS = 'http://www.w3.org/2000/svg';

// Illustrations from RepDB (https://repdb.co), free tier, used in-app with attribution.
// [start, end] positions; one image = a static pose.
const IMG = (n) => new URL(`../img/exercises/${n}.webp`, import.meta.url).href;
export const IMAGES = {
  pushup_wall: ['wall-push-ups-start', 'wall-push-ups-peak'],
  pushup_incline: ['incline-push-ups-start', 'incline-push-ups-peak'],
  pushup_knee: ['knee-push-ups-start', 'knee-push-ups-peak'],
  pushup_full: ['push-up-peak', 'push-up-start'],
  pike: ['pike-push-ups-start', 'pike-push-ups-peak'],
  dips: ['bench-dips-start', 'bench-dips-peak'],
  superman: ['superman-start', 'superman-peak'],
  plank: ['plank-main'],
  squat: ['bodyweight-squat-start', 'bodyweight-squat-peak'],
  lunge: ['lunge-start', 'lunge-peak'],
  bridge: ['glute-bridge-start', 'glute-bridge-peak'],
  legraise: ['lying-leg-raise-start', 'lying-leg-raise-peak'],
};

/** Show the exercise illustration (crossfading start ⇄ end), or the stick figure if none. */
export function playDemo(container, id, label = 'exercise') {
  const imgs = IMAGES[id];
  container.innerHTML = '';
  container.classList.toggle('photo', !!imgs);
  if (imgs) {
    imgs.forEach((n, i) => {
      const im = document.createElement('img');
      im.src = IMG(n);
      im.alt = imgs.length === 1 ? `${label}: correct position` : `${label}: ${i === 0 ? 'start' : 'end'} position`;
      im.decoding = 'async';
      if (i === 1) im.className = 'fade';
      container.append(im);
    });
    return () => {};
  }
  return playStick(container, id);
}

function playStick(container, id) {
  const demo = DEMOS[id];
  if (!demo) return () => {};
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 200 120');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Animated demo of the exercise');
  const el = (tag, attrs) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    svg.append(e);
    return e;
  };
  el('line', { x1: 0, y1: 111, x2: 200, y2: 111, class: 'demo-floor' });
  for (const p of demo.props || []) {
    const [x, y, w, h] = p.rect;
    el('rect', { x, y, width: w, height: h, rx: 1.5, class: 'demo-prop' });
  }
  const lines = BONES.map(([a, b]) => ({ a, b, node: el('line', { class: b.endsWith('2') ? 'demo-limb far' : 'demo-limb' }) }));
  const head = el('circle', { r: 7, class: 'demo-head' });
  container.append(svg);

  const [A, B] = demo.frames;
  const hold = demo.hold || 400;
  const move = 1200;
  const cycle = 2 * move + hold + 500;
  let raf = 0;
  const t0 = performance.now();
  const ease = (x) => 0.5 - Math.cos(Math.PI * x) / 2;
  const frame = (now) => {
    const t = (now - t0) % cycle;
    let k;
    if (t < 500) k = 0;
    else if (t < 500 + move) k = ease((t - 500) / move);
    else if (t < 500 + move + hold) k = 1;
    else k = 1 - ease((t - 500 - move - hold) / move);
    const pt = (name) => (A[name] && B[name] ? lerp(A[name], B[name], k) : null);
    for (const l of lines) {
      const a = pt(l.a), b = pt(l.b);
      if (!a || !b) { l.node.setAttribute('visibility', 'hidden'); continue; }
      l.node.setAttribute('visibility', 'visible');
      l.node.setAttribute('x1', a.x); l.node.setAttribute('y1', a.y);
      l.node.setAttribute('x2', b.x); l.node.setAttribute('y2', b.y);
    }
    const h = pt('head');
    head.setAttribute('cx', h.x); head.setAttribute('cy', h.y);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}

export function demoIdFor(exId, level) {
  return exId === 'pushup' ? `pushup_${level}` : exId;
}
