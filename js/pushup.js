// Push-up form analysis. Pure logic: no DOM, no camera, so it can be unit tested.
// Input: MediaPipe pose landmarks (normalized x/y in 0..1, plus visibility).

export const LM = {
  NOSE: 0,
  L_EAR: 7, R_EAR: 8,
  L_SHOULDER: 11, R_SHOULDER: 12,
  L_ELBOW: 13, R_ELBOW: 14,
  L_WRIST: 15, R_WRIST: 16,
  L_HIP: 23, R_HIP: 24,
  L_KNEE: 25, R_KNEE: 26,
  L_ANKLE: 27, R_ANKLE: 28,
};

const SIDE_POINTS = {
  left:  { ear: LM.L_EAR, shoulder: LM.L_SHOULDER, elbow: LM.L_ELBOW, wrist: LM.L_WRIST, hip: LM.L_HIP, knee: LM.L_KNEE, ankle: LM.L_ANKLE },
  right: { ear: LM.R_EAR, shoulder: LM.R_SHOULDER, elbow: LM.R_ELBOW, wrist: LM.R_WRIST, hip: LM.R_HIP, knee: LM.R_KNEE, ankle: LM.R_ANKLE },
};

// Strictness presets. All angles in degrees.
export const PRESETS = {
  easy:   { depthAngle: 105, hipMinAngle: 152, lockoutAngle: 150, kneeMinAngle: 145, neckMinAngle: 135, minDescentMs: 300 },
  normal: { depthAngle: 95,  hipMinAngle: 160, lockoutAngle: 158, kneeMinAngle: 155, neckMinAngle: 145, minDescentMs: 400 },
  strict: { depthAngle: 85,  hipMinAngle: 166, lockoutAngle: 165, kneeMinAngle: 162, neckMinAngle: 152, minDescentMs: 600 },
};

// Push-up levels, easiest first. Each tweaks how the body is checked.
export const VARIANTS = {
  wall:    { variant: 'wall',    maxBodyTiltDeg: 90 },  // standing, hands on a wall
  incline: { variant: 'incline', maxBodyTiltDeg: 65 },  // hands on a table / bench
  knee:    { variant: 'knee',    maxBodyTiltDeg: 40 },  // on the knees
  full:    { variant: 'full',    maxBodyTiltDeg: 40 },  // on the toes
};

export const DEFAULTS = {
  variant: 'full',
  ...PRESETS.normal,
  minVisibility: 0.5,
  upAngle: 152,          // elbows this straight = rep finished / at top
  downStartAngle: 140,   // elbows bent past this = descent started
  partialAngle: 125,     // a "rep" that never bends past this is not counted
  maxBodyTiltDeg: 40,    // shoulder→ankle line must be roughly horizontal
  smoothing: 0.45,       // EMA weight of the newest frame (0..1)
  lostTrackingMs: 1200,  // abandon a rep if the body is lost this long
};

// Fault catalogue, in priority order (first one is the headline tip).
export const FAULTS = {
  sag:     { title: 'Hips sagging',        tip: 'Brace your core and squeeze your glutes. Keep shoulders, hips and ankles in one straight line.', say: 'Hips sagging. Tighten your core.' },
  pike:    { title: 'Hips too high',       tip: 'Lower your hips until your body is a straight plank from head to heels.', say: 'Hips too high. Lower them.' },
  depth:   { title: 'Not deep enough',     tip: 'Lower until your elbows reach about 90 degrees and your chest is close to the floor.', say: 'Go lower.' },
  lockout: { title: 'No full lockout',     tip: 'Push all the way up and straighten your arms at the top of every rep.', say: 'Straighten your arms at the top.' },
  knees:   { title: 'Knees bent',          tip: 'Keep your legs straight and locked. If that is too hard, do knee or incline push-ups.', say: 'Keep your legs straight.' },
  neck:    { title: 'Head out of line',    tip: 'Keep your neck neutral. Look at the floor slightly ahead of your hands, not down at your feet or up.', say: 'Keep your head in line.' },
  tempo:   { title: 'Too fast',            tip: 'Control the way down. Take about one to two seconds to lower yourself.', say: 'Slow down.' },
};
export const FAULT_ORDER = ['sag', 'pike', 'depth', 'lockout', 'knees', 'neck', 'tempo'];

export function angleDeg(a, b, c) {
  const abx = a.x - b.x, aby = a.y - b.y;
  const cbx = c.x - b.x, cby = c.y - b.y;
  const dot = abx * cbx + aby * cby;
  const mag = Math.hypot(abx, aby) * Math.hypot(cbx, cby);
  if (mag === 0) return 180;
  const cos = Math.min(1, Math.max(-1, dot / mag));
  return (Math.acos(cos) * 180) / Math.PI;
}

const vis = (p) => (p && typeof p.visibility === 'number' ? p.visibility : 1);

export function pickSide(landmarks) {
  const score = (side) => {
    const s = SIDE_POINTS[side];
    return [s.shoulder, s.elbow, s.wrist, s.hip, s.knee, s.ankle].reduce((sum, i) => sum + vis(landmarks[i]), 0);
  };
  return score('left') >= score('right') ? 'left' : 'right';
}

/**
 * Turn one frame of landmarks into the measurements we need.
 * width/height convert normalized coords to pixels so angles are not distorted.
 */
export function measureFrame(landmarks, width, height, cfg = DEFAULTS) {
  if (!landmarks || landmarks.length < 29) return { ok: false, reason: 'nobody' };
  const side = pickSide(landmarks);
  const idx = SIDE_POINTS[side];
  const px = (i) => ({ x: landmarks[i].x * width, y: landmarks[i].y * height, v: vis(landmarks[i]) });
  const p = {};
  for (const k of Object.keys(idx)) p[k] = px(idx[k]);

  // Knee push-ups pivot on the knees, so the body line runs shoulder → hip → knee.
  const kneeVariant = cfg.variant === 'knee';
  const end = kneeVariant ? p.knee : p.ankle;
  const required = ['shoulder', 'elbow', 'wrist', 'hip', kneeVariant ? 'knee' : 'ankle'];
  const missing = required.filter((k) => p[k].v < cfg.minVisibility);
  if (missing.length) return { ok: false, reason: 'partial', side, points: p, missing };

  const dx = Math.abs(end.x - p.shoulder.x);
  const dy = Math.abs(end.y - p.shoulder.y);
  const tilt = (Math.atan2(dy, dx) * 180) / Math.PI;

  const elbow = angleDeg(p.shoulder, p.elbow, p.wrist);
  const hip = angleDeg(p.shoulder, p.hip, end);

  // Sag = hip bends toward the hands' side of the shoulder→feet line (the floor, or the wall).
  // Pike = hip bends away from it. Works for floor, incline and wall push-ups alike.
  const hipDir = sameSide(p.shoulder, end, p.hip, p.wrist) ? 1 : -1; // 1 = sag, -1 = pike

  const knee = !kneeVariant && p.knee.v >= cfg.minVisibility ? angleDeg(p.hip, p.knee, p.ankle) : null;
  const neck = p.ear.v >= cfg.minVisibility ? angleDeg(p.ear, p.shoulder, p.hip) : null;

  const inPosition = tilt <= cfg.maxBodyTiltDeg;
  return { ok: true, inPosition, reason: inPosition ? null : 'notPlank', side, points: p, end, elbow, hip, hipDir, knee, neck, tilt };
}

function cross(a, b, c) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

// Are points c and d on the same side of the line a→b?
export function sameSide(a, b, c, d) {
  return cross(a, b, c) * cross(a, b, d) > 0;
}

export class PushupAnalyzer {
  constructor(cfg = {}) {
    this.cfg = { ...DEFAULTS, ...cfg };
    this.reset();
  }

  setConfig(cfg) {
    this.cfg = { ...this.cfg, ...cfg };
  }

  reset() {
    this.state = 'idle'; // idle → up ⇄ down
    this.smooth = {};
    this.reps = [];
    this.current = null;
    this.topMaxElbow = 0;
    this.lastSeen = 0;
    this.readyFrames = 0;
  }

  _ema(key, value) {
    if (value == null) return this.smooth[key] ?? null;
    const prev = this.smooth[key];
    const a = this.cfg.smoothing;
    this.smooth[key] = prev == null ? value : prev + a * (value - prev);
    return this.smooth[key];
  }

  get count() { return this.reps.length; }
  get goodCount() { return this.reps.filter((r) => r.good).length; }

  /**
   * Feed one measured frame. Returns { state, live, event }.
   * event is null, { type: 'rep', rep }, or { type: 'partial' }.
   */
  update(m, t) {
    const cfg = this.cfg;
    const live = { warnings: [] };
    let event = null;

    if (!m || !m.ok || !m.inPosition) {
      if (this.state === 'down' && t - this.lastSeen > cfg.lostTrackingMs) {
        this.current = null;
        this.state = 'up';
      }
      if (this.state !== 'down' && t - this.lastSeen > cfg.lostTrackingMs) {
        this.state = 'idle';
        this.readyFrames = 0;
        this.smooth = {};
      }
      return { state: this.state, live: { ...live, reason: m ? m.reason : 'nobody' }, event };
    }

    this.lastSeen = t;
    const elbow = this._ema('elbow', m.elbow);
    const hip = this._ema('hip', m.hip);
    const knee = this._ema('knee', m.knee);
    const neck = this._ema('neck', m.neck);
    Object.assign(live, { elbow, hip, knee, neck, hipDir: m.hipDir });

    if (hip < cfg.hipMinAngle) live.warnings.push(m.hipDir > 0 ? 'sag' : 'pike');
    if (knee != null && knee < cfg.kneeMinAngle) live.warnings.push('knees');

    switch (this.state) {
      case 'idle':
        // Wait for a steady top position before counting.
        this.readyFrames = elbow >= cfg.upAngle ? this.readyFrames + 1 : 0;
        if (this.readyFrames >= 5) {
          this.state = 'up';
          this.topMaxElbow = elbow;
        }
        break;

      case 'up':
        this.topMaxElbow = Math.max(this.topMaxElbow, elbow);
        if (elbow < cfg.downStartAngle) {
          this.state = 'down';
          this.current = {
            start: t, bottomT: t, topElbow: this.topMaxElbow,
            minElbow: elbow, minHip: hip, hipDir: m.hipDir,
            minKnee: knee, minNeck: neck,
          };
        }
        break;

      case 'down': {
        const c = this.current;
        if (elbow < c.minElbow) { c.minElbow = elbow; c.bottomT = t; }
        if (hip < c.minHip) { c.minHip = hip; c.hipDir = m.hipDir; }
        if (knee != null && (c.minKnee == null || knee < c.minKnee)) c.minKnee = knee;
        if (neck != null && (c.minNeck == null || neck < c.minNeck)) c.minNeck = neck;

        if (elbow >= cfg.upAngle) {
          this.state = 'up';
          this.topMaxElbow = elbow;
          this.current = null;
          if (c.minElbow > cfg.partialAngle) {
            event = { type: 'partial' };
          } else {
            const rep = this._score(c, t);
            this.reps.push(rep);
            event = { type: 'rep', rep };
          }
        }
        break;
      }
    }
    return { state: this.state, live, event };
  }

  _score(c, t) {
    const cfg = this.cfg;
    const faults = [];
    if (c.minHip < cfg.hipMinAngle) faults.push(c.hipDir > 0 ? 'sag' : 'pike');
    if (c.minElbow > cfg.depthAngle) faults.push('depth');
    if (c.topElbow < cfg.lockoutAngle) faults.push('lockout');
    if (c.minKnee != null && c.minKnee < cfg.kneeMinAngle) faults.push('knees');
    if (c.minNeck != null && c.minNeck < cfg.neckMinAngle) faults.push('neck');
    if (c.bottomT - c.start < cfg.minDescentMs) faults.push('tempo');
    faults.sort((a, b) => FAULT_ORDER.indexOf(a) - FAULT_ORDER.indexOf(b));
    return {
      n: this.reps.length + 1,
      good: faults.length === 0,
      faults,
      minElbow: Math.round(c.minElbow),
      minHip: Math.round(c.minHip),
      topElbow: Math.round(c.topElbow),
      descentMs: Math.round(c.bottomT - c.start),
      durationMs: Math.round(t - c.start),
    };
  }

  summary() {
    const counts = {};
    for (const r of this.reps) for (const f of r.faults) counts[f] = (counts[f] || 0) + 1;
    const topFault = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || FAULT_ORDER.indexOf(a) - FAULT_ORDER.indexOf(b))[0] || null;
    return { reps: this.count, good: this.goodCount, faultCounts: counts, topFault, list: this.reps.slice() };
  }
}
