// Generic movement analysis for exercises other than push-ups.
// Pure logic (no DOM) so it can be unit tested with synthetic skeletons.
import { angleDeg, sameSide } from './pushup.js';

export const SIDES = {
  left:  { ear: 7, shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27 },
  right: { ear: 8, shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28 },
};
const MIN_VIS = 0.5;
const vis = (p) => (p && typeof p.visibility === 'number' ? p.visibility : 1);

/** Pixel points for the side facing the camera (P) and the far side (Q). */
export function getPoints(lm, w, h, needed) {
  if (!lm || lm.length < 29) return { ok: false, reason: 'nobody' };
  const score = (s) => needed.reduce((sum, k) => sum + vis(lm[SIDES[s][k]]), 0);
  const side = score('left') >= score('right') ? 'left' : 'right';
  const other = side === 'left' ? 'right' : 'left';
  const pts = (s) => {
    const o = {};
    for (const [k, i] of Object.entries(SIDES[s])) o[k] = { x: lm[i].x * w, y: lm[i].y * h, v: vis(lm[i]) };
    return o;
  };
  const P = pts(side), Q = pts(other);
  const missing = needed.filter((k) => P[k].v < MIN_VIS);
  if (missing.length) return { ok: false, reason: 'partial', side, P, Q, missing };
  return { ok: true, side, P, Q };
}

export const seen = (p) => p && p.v >= MIN_VIS;
export { angleDeg, sameSide };

/** Angle of the segment a→b from vertical, 0 = upright, 90 = horizontal. */
export function fromVertical(a, b) {
  return (Math.atan2(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 180) / Math.PI;
}
/** Angle of the segment a→b from horizontal, 0 = flat, 90 = vertical. */
export function fromHorizontal(a, b) {
  return 90 - fromVertical(a, b);
}

const GENERIC = {
  startP: 0.35,      // progress that starts a rep
  endP: 0.15,        // progress that ends a rep (back at the start position)
  partialP: 0.6,     // reps that never get this far are not counted
  readyFrames: 5,
  smoothing: 0.45,
  lostMs: 1200,
};

/**
 * Rep analyzer driven by one main joint angle.
 * def: {
 *   needed: [point names], measure(P, Q) → { primary, ...values },
 *   rest, target: primary angle at the start position and at full range,
 *   position(P, Q, v) → null if in position, else a message,
 *   faults: [{ id, when(agg, rep, cfg) → bool, live?(v) → bool }],
 *   tempo: { outMs?, backMs?, topMs? }   (minimums)
 * }
 * Progress p = (rest − angle) / (rest − target): 0 at start, 1 at full range, in either direction.
 */
export class RepAnalyzer {
  constructor(def, cfg = {}) {
    this.def = def;
    this.cfg = { ...GENERIC, ...(def.cfg || {}), ...cfg };
    this.reset();
  }

  reset() {
    this.state = 'idle';
    this.smooth = {};
    this.reps = [];
    this.cur = null;
    this.ready = 0;
    this.lastSeen = -Infinity;
    this.lastRestT = null;
  }

  get count() { return this.reps.length; }
  get goodCount() { return this.reps.filter((r) => r.good).length; }

  _ema(key, v) {
    if (v == null || Number.isNaN(v)) return null;
    const prev = this.smooth[key];
    this.smooth[key] = prev == null ? v : prev + this.cfg.smoothing * (v - prev);
    return this.smooth[key];
  }

  progress(angle) {
    const { rest, target } = this.def;
    return (rest - angle) / (rest - target);
  }

  update(lm, w, h, t) {
    const def = this.def, cfg = this.cfg;
    const g = getPoints(lm, w, h, def.needed);
    if (!g.ok) return this._lost(t, g.reason, g);

    const raw = def.measure(g.P, g.Q);
    const v = {};
    for (const [k, val] of Object.entries(raw)) v[k] = this._ema(k, val);
    const posMsg = def.position ? def.position(g.P, g.Q, v) : null;
    if (posMsg && this.state !== 'work') return this._lost(t, 'position', g, posMsg);

    this.lastSeen = t;
    const p = this.progress(v.primary);
    const warnings = (def.faults || []).filter((f) => f.live && f.live(v)).map((f) => f.id);
    let event = null;

    if (this.state === 'idle') {
      this.ready = p < cfg.endP + 0.1 ? this.ready + 1 : 0;
      if (this.ready >= cfg.readyFrames) this.state = 'rest';
    } else if (this.state === 'rest') {
      if (p <= cfg.endP + 0.05) this.lastRestT = t;
      if (p > cfg.startP) {
        this.state = 'work';
        this.cur = { start: this.lastRestT ?? t, maxP: p, trace: [[t, p]], min: {}, max: {} };
        this._agg(v);
      }
    } else if (this.state === 'work') {
      const c = this.cur;
      if (p > c.maxP) c.maxP = p;
      c.trace.push([t, p]);
      this._agg(v);
      if (p < cfg.endP) {
        this.lastRestT = t;
        this.state = 'rest';
        this.cur = null;
        if (c.maxP < cfg.partialP) event = { type: 'partial' };
        else {
          const rep = this._score(c, t);
          this.reps.push(rep);
          event = { type: 'rep', rep };
        }
      }
    }
    return { ok: true, state: this.state, progress: p, values: v, warnings, event, side: g.side, P: g.P, Q: g.Q };
  }

  _lost(t, reason, g, message) {
    if (t - this.lastSeen > this.cfg.lostMs) {
      this.state = 'idle';
      this.cur = null;
      this.ready = 0;
    }
    return { ok: false, reason, message, state: this.state, progress: 0, warnings: [], event: null, P: g && g.P, side: g && g.side };
  }

  _agg(v) {
    const c = this.cur;
    for (const [k, val] of Object.entries(v)) {
      if (val == null) continue;
      c.min[k] = c.min[k] == null ? val : Math.min(c.min[k], val);
      c.max[k] = c.max[k] == null ? val : Math.max(c.max[k], val);
    }
  }

  _score(c, t) {
    const def = this.def;
    const faults = [];
    for (const f of def.faults || []) if (f.when && f.when(c, this.cfg)) faults.push(f.id);
    if (c.maxP < 1) faults.push('depth');
    const tempo = def.tempo || {};
    // Timing relative to this rep's own peak, so it works whatever the person's range is.
    const near = c.maxP * 0.9, top = c.maxP * 0.85;
    let tReach = null, tLeave = null, topMs = 0;
    for (let i = 0; i < c.trace.length; i++) {
      const [ti, pi] = c.trace[i];
      if (pi >= near) { if (tReach == null) tReach = ti; tLeave = ti; }
      if (pi >= top && i > 0) topMs += ti - c.trace[i - 1][0];
    }
    const outMs = (tReach ?? t) - c.start;
    const backMs = t - (tLeave ?? t);
    if (tempo.outMs && outMs < tempo.outMs) faults.push('tempoOut');
    if (tempo.backMs && backMs < tempo.backMs) faults.push('tempoBack');
    if (tempo.topMs && topMs < tempo.topMs) faults.push('pause');
    return { n: this.reps.length + 1, good: faults.length === 0, faults, maxP: +c.maxP.toFixed(2), outMs: Math.round(outMs), backMs: Math.round(backMs), topMs: Math.round(topMs) };
  }
}

/**
 * Hold analyzer (plank). Time only counts while in position with good form.
 * def: { needed, measure, position, faults: [{ id, live(v) }] }
 */
export class HoldAnalyzer {
  constructor(def, cfg = {}) {
    this.def = def;
    this.cfg = { ...GENERIC, ...(def.cfg || {}), ...cfg };
    this.reset();
  }
  reset() {
    this.smooth = {};
    this.goodMs = 0;
    this.badMs = 0;
    this.lastT = null;
    this.faultMs = {};
    this.state = 'idle';
  }
  _ema(key, v) {
    if (v == null || Number.isNaN(v)) return null;
    const prev = this.smooth[key];
    this.smooth[key] = prev == null ? v : prev + this.cfg.smoothing * (v - prev);
    return this.smooth[key];
  }
  update(lm, w, h, t) {
    const dt = this.lastT == null ? 0 : Math.min(250, t - this.lastT);
    this.lastT = t;
    const def = this.def;
    const g = getPoints(lm, w, h, def.needed);
    if (!g.ok) { this.state = 'idle'; return { ok: false, reason: g.reason, state: 'idle', warnings: [], event: null, P: g.P }; }
    const raw = def.measure(g.P, g.Q);
    const v = {};
    for (const [k, val] of Object.entries(raw)) v[k] = this._ema(k, val);
    const posMsg = def.position ? def.position(g.P, g.Q, v) : null;
    if (posMsg) { this.state = 'idle'; return { ok: false, reason: 'position', message: posMsg, state: 'idle', warnings: [], event: null, P: g.P, side: g.side }; }
    const warnings = (def.faults || []).filter((f) => f.live(v)).map((f) => f.id);
    if (warnings.length) {
      this.badMs += dt;
      for (const w2 of warnings) this.faultMs[w2] = (this.faultMs[w2] || 0) + dt;
      this.state = 'bad';
    } else {
      this.goodMs += dt;
      this.state = 'holding';
    }
    return { ok: true, state: this.state, values: v, warnings, event: null, goodMs: this.goodMs, P: g.P, Q: g.Q, side: g.side };
  }
}
