// Run: node test/pushup.test.mjs
// Simulates a side-on push-up skeleton frame by frame and checks the analyzer's verdicts.
import assert from 'node:assert/strict';
import { PushupAnalyzer, measureFrame, LM, angleDeg } from '../js/pushup.js';

const W = 1280, H = 720, FPS = 30;

// Build a 33-point landmark array for a body facing left, with the given joint settings.
function pose({ elbow, hipOffset = 0, kneeBend = 0, headDrop = 0, side = 'left', hideFar = true }) {
  const L = 130;                                   // upper arm = forearm length (px)
  const floorY = 600;
  const wrist = { x: 400, y: floorY };
  const th = (elbow * Math.PI) / 180;
  const h = Math.sqrt(2 * L * L - 2 * L * L * Math.cos(th)); // shoulder height above wrist
  const shoulder = { x: 400, y: floorY - h };
  const half = Math.sqrt(Math.max(0, L * L - (h / 2) ** 2));
  const elbowPt = { x: 400 + half, y: floorY - h / 2 };  // elbow flares backward
  const ankle = { x: 1100, y: floorY - 20 };
  const hipBase = { x: (shoulder.x + ankle.x) / 2, y: (shoulder.y + ankle.y) / 2 };
  const hip = { x: hipBase.x, y: hipBase.y + hipOffset }; // + = sag, - = pike
  const knee = { x: (hip.x + ankle.x) / 2, y: (hip.y + ankle.y) / 2 - kneeBend };
  // Ear: continue the hip→shoulder line forward, then drop it.
  const dx = shoulder.x - hip.x, dy = shoulder.y - hip.y, len = Math.hypot(dx, dy);
  const ear = { x: shoulder.x + (dx / len) * 70, y: shoulder.y + (dy / len) * 70 + headDrop };

  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.1 }));
  const near = side === 'left'
    ? { ear: LM.L_EAR, shoulder: LM.L_SHOULDER, elbow: LM.L_ELBOW, wrist: LM.L_WRIST, hip: LM.L_HIP, knee: LM.L_KNEE, ankle: LM.L_ANKLE }
    : { ear: LM.R_EAR, shoulder: LM.R_SHOULDER, elbow: LM.R_ELBOW, wrist: LM.R_WRIST, hip: LM.R_HIP, knee: LM.R_KNEE, ankle: LM.R_ANKLE };
  const pts = { ear, shoulder, elbow: elbowPt, wrist, hip, knee, ankle };
  for (const k of Object.keys(near)) lm[near[k]] = { x: pts[k].x / W, y: pts[k].y / H, z: 0, visibility: 0.95 };
  if (!hideFar) { /* far side left at low visibility */ }
  return lm;
}

// Run reps through the analyzer. Each rep: top hold, descent, bottom hold, ascent.
function simulate(reps, opts = {}) {
  const a = new PushupAnalyzer(opts.cfg);
  const events = [];
  let t = 0;
  const step = (params) => {
    const m = measureFrame(pose(params), W, H, a.cfg);
    const r = a.update(m, t);
    if (r.event) events.push(r.event);
    t += 1000 / FPS;
  };
  const hold = (params, ms) => { for (let i = 0; i < (ms / 1000) * FPS; i++) step(params); };
  const move = (from, to, ms, params) => {
    const n = Math.max(1, Math.round((ms / 1000) * FPS));
    for (let i = 1; i <= n; i++) step({ ...params, elbow: from + ((to - from) * i) / n });
  };
  hold({ elbow: 175 }, 600);
  for (const r of reps) {
    const top = r.top ?? 175, bottom = r.bottom ?? 80, down = r.downMs ?? 1200, up = r.upMs ?? 800;
    move(top, bottom, down, r);
    hold({ ...r, elbow: bottom }, 200);
    move(bottom, top, up, r);
    hold({ ...r, elbow: top }, 400);
  }
  return { a, events, reps: events.filter((e) => e.type === 'rep').map((e) => e.rep) };
}

const tests = {
  'angle helper'() {
    assert.equal(Math.round(angleDeg({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 })), 90);
    assert.equal(Math.round(angleDeg({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })), 180);
  },
  'synthetic skeleton gives the elbow angle we asked for'() {
    for (const e of [80, 90, 120, 170]) {
      const m = measureFrame(pose({ elbow: e }), W, H);
      assert.ok(m.ok && m.inPosition, 'should be in position');
      assert.ok(Math.abs(m.elbow - e) < 1, `elbow ${m.elbow} vs ${e}`);
      assert.ok(m.hip > 175, `straight body hip angle ${m.hip}`);
    }
  },
  'three clean reps are all good'() {
    const { reps } = simulate([{}, {}, {}]);
    assert.equal(reps.length, 3);
    for (const r of reps) assert.deepEqual(r.faults, [], JSON.stringify(r));
  },
  'right-facing camera side also works'() {
    const { reps } = simulate([{ side: 'right' }, { side: 'right' }]);
    assert.equal(reps.length, 2);
    assert.ok(reps.every((r) => r.good));
  },
  'sagging hips are detected'() {
    const { reps } = simulate([{ hipOffset: 80 }]);
    assert.equal(reps.length, 1);
    assert.equal(reps[0].faults[0], 'sag');
  },
  'piked hips are detected'() {
    const { reps } = simulate([{ hipOffset: -80 }]);
    assert.equal(reps[0].faults[0], 'pike');
  },
  'shallow reps flag depth'() {
    const { reps } = simulate([{ bottom: 110 }]);
    assert.equal(reps.length, 1);
    assert.deepEqual(reps[0].faults, ['depth']);
  },
  'tiny half reps are not counted'() {
    const { reps, events } = simulate([{ bottom: 133 }]);
    assert.equal(reps.length, 0);
    assert.ok(events.some((e) => e.type === 'partial'));
  },
  'no lockout at the top is flagged on the next rep'() {
    const { reps } = simulate([{ top: 175 }, { top: 154 }, { top: 154 }]);
    assert.equal(reps.length, 3);
    assert.ok(reps[2].faults.includes('lockout'), JSON.stringify(reps[2]));
  },
  'fast descent flags tempo'() {
    const { reps } = simulate([{ downMs: 250 }]);
    assert.ok(reps[0].faults.includes('tempo'), JSON.stringify(reps[0]));
  },
  'bent knees are flagged'() {
    const { reps } = simulate([{ kneeBend: 60 }]);
    assert.ok(reps[0].faults.includes('knees'), JSON.stringify(reps[0]));
  },
  'dropped head is flagged'() {
    const { reps } = simulate([{ headDrop: 60 }]);
    assert.ok(reps[0].faults.includes('neck'), JSON.stringify(reps[0]));
  },
  'summary picks most common fault'() {
    const { a } = simulate([{ hipOffset: 80 }, { hipOffset: 80 }, {}, { bottom: 110 }]);
    const s = a.summary();
    assert.equal(s.reps, 4);
    assert.equal(s.good, 1);
    assert.equal(s.topFault, 'sag');
  },
  'standing person is not in position'() {
    const lm = pose({ elbow: 175 });
    // rotate to vertical: put ankle directly under shoulder
    lm[LM.L_ANKLE] = { ...lm[LM.L_SHOULDER], y: lm[LM.L_SHOULDER].y + 0.6, visibility: 0.95 };
    const m = measureFrame(lm, W, H);
    assert.equal(m.inPosition, false);
  },
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log('ok   ', name); }
  catch (e) { failed++; console.log('FAIL ', name, '\n     ', e.message); }
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
