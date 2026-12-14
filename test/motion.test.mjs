// Run: node test/motion.test.mjs
// Feeds each exercise's animated demo figure (as fake pose landmarks) through its analyzer.
import assert from 'node:assert/strict';
import { DEMOS } from '../js/demo.js';
import { EXERCISES } from '../js/exercises.js';
import { RepAnalyzer, HoldAnalyzer, SIDES } from '../js/motion.js';
import { PushupAnalyzer, measureFrame, VARIANTS, PRESETS } from '../js/pushup.js';
import * as plan from '../js/plan.js';

const W = 1280, H = 720, S = 6, FPS = 30;
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function toLandmarks(f, mutate) {
  const fr = mutate ? mutate(structuredClone(f)) : f;
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.05 }));
  const put = (i, p, v = 0.95) => { lm[i] = { x: (p.x * S) / W, y: (p.y * S) / H, z: 0, visibility: v }; };
  const L = SIDES.left;
  put(L.ear, fr.head); put(L.shoulder, fr.sh); put(L.elbow, fr.el); put(L.wrist, fr.wr);
  put(L.hip, fr.hip); put(L.knee, fr.kn); put(L.ankle, fr.an);
  if (fr.kn2) {
    const R = SIDES.right;
    put(R.hip, fr.hip, 0.6); put(R.knee, fr.kn2, 0.6); put(R.ankle, fr.an2, 0.6);
    put(R.shoulder, fr.sh, 0.4);
  }
  return lm;
}

// Animate A → B → A, `reps` times, with `depth` (1 = full demo range) and timings.
function run(an, demo, { reps = 3, depth = 1, outMs = 1200, holdMs = 700, backMs = 1200, mutate, feed } = {}) {
  const [A, B] = demo.frames;
  const events = [];
  let t = 0;
  const step = (k) => {
    const f = {};
    for (const key of Object.keys(A)) f[key] = lerp(A[key], B[key], k);
    const r = feed(an, toLandmarks(f, mutate), t);
    if (r && r.event) events.push(r.event);
    t += 1000 / FPS;
  };
  const span = (ms, fn) => { const n = Math.round((ms / 1000) * FPS); for (let i = 1; i <= n; i++) fn(i / n); };
  span(800, () => step(0));
  for (let r = 0; r < reps; r++) {
    span(outMs, (x) => step(x * depth));
    span(holdMs, () => step(depth));
    span(backMs, (x) => step(depth * (1 - x)));
    span(600, () => step(0));
  }
  return events.filter((e) => e.type === 'rep').map((e) => e.rep).concat(events.filter((e) => e.type === 'partial').map(() => 'partial'));
}

const generic = (an, lm, t) => an.update(lm, W, H, t);
const pushFeed = (an, lm, t) => an.update(measureFrame(lm, W, H, an.cfg), t);

const tests = {};

for (const id of ['pike', 'dips', 'squat', 'lunge', 'bridge', 'legraise']) {
  tests[`${id}: demo motion gives 3 good reps`] = () => {
    const reps = run(new RepAnalyzer(EXERCISES[id]), DEMOS[id], { feed: generic });
    assert.equal(reps.length, 3, JSON.stringify(reps));
    for (const r of reps) assert.ok(r.good, `${id} ${JSON.stringify(r)}`);
  };
  tests[`${id}: half-range reps flagged or not counted`] = () => {
    const reps = run(new RepAnalyzer(EXERCISES[id]), DEMOS[id], { feed: generic, depth: 0.55 });
    assert.ok(reps.length > 0);
    for (const r of reps) assert.ok(r === 'partial' || r.faults.includes('depth'), `${id} ${JSON.stringify(r)}`);
  };
}

tests['squat: rushing flags tempo'] = () => {
  const reps = run(new RepAnalyzer(EXERCISES.squat), DEMOS.squat, { feed: generic, outMs: 300, reps: 1 });
  assert.ok(reps[0].faults.includes('tempoOut'), JSON.stringify(reps));
};
tests['bridge: no pause at top flagged'] = () => {
  const reps = run(new RepAnalyzer(EXERCISES.bridge), DEMOS.bridge, { feed: generic, holdMs: 0, reps: 1 });
  assert.ok(reps[0].faults.includes('pause'), JSON.stringify(reps));
};
tests['leg raise: dropping legs flagged'] = () => {
  const reps = run(new RepAnalyzer(EXERCISES.legraise), DEMOS.legraise, { feed: generic, backMs: 300, reps: 1 });
  assert.ok(reps[0].faults.includes('tempoBack'), JSON.stringify(reps));
};
tests['squat: big forward lean flagged'] = () => {
  // Tip the torso forward at the bottom.
  const reps = run(new RepAnalyzer(EXERCISES.squat), DEMOS.squat, {
    feed: generic, reps: 1,
    mutate: (f) => { if (f.hip.y > 80) { f.sh = { x: f.hip.x - 34, y: f.hip.y - 12 }; f.head = { x: f.sh.x - 12, y: f.sh.y - 4 }; } return f; },
  });
  assert.ok(reps[0].faults.includes('lean'), JSON.stringify(reps));
};
tests['pike: hips dropping flagged'] = () => {
  const reps = run(new RepAnalyzer(EXERCISES.pike), DEMOS.pike, {
    feed: generic, reps: 1,
    mutate: (f) => { if (f.sh.y > 88) f.hip = { x: f.hip.x + 15, y: f.hip.y + 35 }; return f; },
  });
  assert.ok(reps[0].faults.includes('hipsDrop'), JSON.stringify(reps));
};

for (const level of ['wall', 'incline', 'knee', 'full']) {
  tests[`push-up ${level}: demo motion gives 3 good reps`] = () => {
    const an = new PushupAnalyzer({ ...PRESETS.normal, ...VARIANTS[level] });
    const reps = run(an, DEMOS[`pushup_${level}`], { feed: pushFeed });
    assert.equal(reps.length, 3, JSON.stringify(reps));
    for (const r of reps) assert.ok(r.good, `${level} ${JSON.stringify(r)}`);
  };
}
tests['push-up knee: sagging hips detected'] = () => {
  const an = new PushupAnalyzer({ ...PRESETS.normal, ...VARIANTS.knee });
  const reps = run(an, DEMOS.pushup_knee, { feed: pushFeed, reps: 1, mutate: (f) => { f.hip = { x: f.hip.x, y: f.hip.y + 12 }; return f; } });
  assert.equal(reps[0].faults[0], 'sag', JSON.stringify(reps));
};
tests['push-up wall: sag toward the wall detected'] = () => {
  const an = new PushupAnalyzer({ ...PRESETS.normal, ...VARIANTS.wall });
  const reps = run(an, DEMOS.pushup_wall, { feed: pushFeed, reps: 1, mutate: (f) => { f.hip = { x: f.hip.x - 12, y: f.hip.y }; return f; } });
  assert.equal(reps[0].faults[0], 'sag', JSON.stringify(reps));
};

tests['plank: good hold counts time, sag pauses it'] = () => {
  const good = new HoldAnalyzer(EXERCISES.plank);
  const f = DEMOS.plank.frames[0];
  for (let i = 0; i <= 90; i++) good.update(toLandmarks(f), W, H, i * (1000 / FPS));
  assert.ok(Math.abs(good.goodMs - 3000) < 100, String(good.goodMs));

  const bad = new HoldAnalyzer(EXERCISES.plank);
  const sag = toLandmarks(f, (x) => { x.hip = { x: x.hip.x, y: x.hip.y + 15 }; return x; });
  let r;
  for (let i = 0; i <= 90; i++) r = bad.update(sag, W, H, i * (1000 / FPS));
  assert.deepEqual(r.warnings, ['sag']);
  assert.ok(bad.goodMs < 300, String(bad.goodMs));

  const pike = new HoldAnalyzer(EXERCISES.plank);
  const pk = toLandmarks(f, (x) => { x.hip = { x: x.hip.x, y: x.hip.y - 14 }; return x; });
  for (let i = 0; i <= 30; i++) r = pike.update(pk, W, H, i * 33);
  assert.deepEqual(r.warnings, ['pike']);
};
tests['plank: standing up is out of position'] = () => {
  const an = new HoldAnalyzer(EXERCISES.plank);
  const r = an.update(toLandmarks(DEMOS.squat.frames[0]), W, H, 0);
  assert.equal(r.reason, 'position');
};

// ---------- plan ----------
tests['plan: schedule by weekday'] = () => {
  assert.equal(plan.sessionFor(new Date(2026, 11, 14)), 'upper');   // Monday
  assert.equal(plan.sessionFor(new Date(2026, 11, 15)), 'lower');   // Tuesday
  assert.equal(plan.sessionFor(new Date(2026, 11, 16)), null);      // Wednesday
  assert.equal(plan.sessionFor(new Date(2026, 11, 17)), 'upper');   // Thursday
  assert.equal(plan.sessionFor(new Date(2026, 11, 18)), 'lower');   // Friday
  assert.equal(plan.sessionFor(new Date(2026, 11, 20)), null);      // Sunday
};
tests['plan: push-up target is half the max, +1 per week'] = () => {
  const s = plan.newStore();
  assert.equal(plan.targetFor(s, 'pushup', '2026-12-14'), 6);
  assert.ok(plan.needsMaxTest(s));
  plan.recordMaxTest(s, 11, '2026-12-14');
  assert.ok(!plan.needsMaxTest(s));
  assert.equal(plan.targetFor(s, 'pushup', '2026-12-14'), 6);   // round(5.5)
  assert.equal(plan.targetFor(s, 'pushup', '2026-12-21'), 7);
  assert.equal(plan.targetFor(s, 'pushup', '2027-01-04'), 9);
  plan.recordMaxTest(s, 2, '2026-12-14');
  assert.equal(plan.targetFor(s, 'pushup', '2026-12-14'), 3);    // never below 3
  s.level = 'full';
  assert.ok(plan.needsMaxTest(s));                               // new level → new test
};
tests['plan: other targets progress weekly and cap'] = () => {
  const s = plan.newStore();
  plan.logSet(s, '2026-12-15', 'lower', 'squat', { amount: 12 });
  assert.equal(s.startDate, '2026-12-15');
  assert.equal(plan.targetFor(s, 'squat', '2026-12-15'), 12);
  assert.equal(plan.targetFor(s, 'squat', '2026-12-29'), 14);
  assert.equal(plan.targetFor(s, 'plank', '2026-12-22'), 35);
  assert.equal(plan.targetFor(s, 'plank', '2027-03-01'), 45);
  assert.equal(plan.targetFor(s, 'superman', '2027-03-01'), 12);
};
tests['plan: next item and summary text'] = () => {
  const s = plan.newStore();
  const k = '2026-12-14';
  assert.equal(plan.nextItem(s, k, 'upper').ex, 'pushup');
  for (let i = 0; i < 3; i++) plan.logSet(s, k, 'upper', 'pushup', { amount: 6 - i, good: 4, level: 'knee' });
  assert.equal(plan.nextItem(s, k, 'upper').ex, 'pike');
  plan.logSet(s, k, 'upper', 'plank', { amount: 30 });
  const txt = plan.summaryText(s, k, { pushup: 'Push-ups', plank: 'Plank' }, { knee: 'Knee' });
  assert.equal(txt, 'partly done: Mon 14/12 Upper body: Push-ups (knee) 6/5/4, Plank 30s');
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log('ok   ', name); }
  catch (e) { failed++; console.log('FAIL ', name, '\n     ', e.message); }
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
