import { PoseLandmarker, FilesetResolver } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/vision_bundle.mjs';
import { PushupAnalyzer, measureFrame, PRESETS, VARIANTS, FAULTS } from './pushup.js';
import { RepAnalyzer, HoldAnalyzer } from './motion.js';
import { EXERCISES, PUSHUP_LEVELS, faultText } from './exercises.js';
import * as plan from './plan.js';
import { playDemo, demoIdFor } from './demo.js';

const $ = (id) => document.getElementById(id);
const WASM_PATH = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
const MODEL_BASE = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker';
const MODELS = {
  lite: `${MODEL_BASE}/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
  full: `${MODEL_BASE}/pose_landmarker_full/float16/1/pose_landmarker_full.task`,
};
const STORE_KEY = 'workoutCoach.store';
const PREFS_KEY = 'pushupCoach.prefs';
const NAMES = Object.fromEntries(Object.entries(EXERCISES).map(([k, v]) => [k, v.name]));
const LEVEL_NAMES = Object.fromEntries(Object.entries(PUSHUP_LEVELS).map(([k, v]) => [k, v.short]));

const video = $('video');
const canvas = $('canvas');
const ctx = canvas.getContext('2d');

// ---------- persistent state ----------
function loadStore() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && s.version === 1) return { ...plan.newStore(), ...s };
  } catch { /* fall through */ }
  return plan.newStore();
}
const saveStore = () => localStorage.setItem(STORE_KEY, JSON.stringify(store));

function loadPrefs() {
  const d = { facing: 'user', strictness: 'normal', model: 'lite', voice: true, restSec: plan.REST_SEC };
  try { return { ...d, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return d; }
}
const savePrefs = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

let store = loadStore();
const prefs = loadPrefs();
let today = plan.dayKey();
let activeSession = null;  // 'upper' | 'lower' | null (rest day)
let currentEx = null;      // exercise open on the guide screen
let mode = 'workout';      // 'workout' | 'max' | 'free'
let stopDemo = () => {};
let stopRestDemo = () => {};
let run = null;            // the set in progress

// ---------- navigation ----------
const SCREENS = ['home', 'exercise', 'set', 'rest', 'summary', 'history', 'settings'];
let inWorkoutFlow = false; // true from the end of a rest until the next set starts or you leave
function show(id) {
  for (const s of SCREENS) $(s).hidden = s !== id;
  if (id !== 'exercise') inWorkoutFlow = false;
  keepAwake(id === 'set' || id === 'rest' || (id === 'exercise' && inWorkoutFlow));
  if (id !== 'exercise') { stopDemo(); stopDemo = () => {}; }
  if (id !== 'rest') { stopRestDemo(); stopRestDemo = () => {}; }
  if (id === 'home') renderHome();
  if (id === 'history') renderHistory();
  if (id === 'settings') renderSettings();
  window.scrollTo(0, 0);
}
document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));

// ---------- formatting ----------
function unitWord(exId) {
  if (exId === 'plank') return 's';
  if (EXERCISES[exId].perLeg) return 'per leg';
  return 'reps';
}
function fmtAmount(exId, n) {
  if (exId === 'plank') return `${n} s`;
  const u = unitWord(exId);
  return `${n} ${n === 1 && u === 'reps' ? 'rep' : u}`;
}

// ---------- home ----------
function fillLevelSelect(sel) {
  sel.innerHTML = '';
  for (const [k, v] of Object.entries(PUSHUP_LEVELS)) {
    const o = document.createElement('option');
    o.value = k; o.textContent = v.name;
    sel.append(o);
  }
  sel.value = store.level;
}

function renderHome() {
  today = plan.dayKey();
  const now = new Date();
  $('todayLabel').textContent = `${plan.DAY_NAMES[now.getDay()]}, ${now.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
  activeSession = activeSession || (store.log[today] && store.log[today].session) || plan.sessionFor(now);
  fillLevelSelect($('levelSelect'));

  if (!activeSession) {
    $('sessionTitle').textContent = 'Rest day';
    $('restDay').hidden = false;
    $('planCard').hidden = true;
    $('maxTestCard').hidden = true;
    $('doneCard').hidden = true;
    for (let i = 1; i <= 7; i++) {
      const d = new Date(now); d.setDate(now.getDate() + i);
      const s = plan.sessionFor(d);
      if (s) { $('nextSession').textContent = `Next workout: ${plan.DAY_NAMES[d.getDay()]}, ${plan.SESSIONS[s].name}.`; break; }
    }
    return;
  }

  const session = plan.SESSIONS[activeSession];
  $('sessionTitle').textContent = session.name;
  $('restDay').hidden = true;
  $('planCard').hidden = false;

  const list = $('planList');
  list.innerHTML = '';
  const skipped = (store.log[today] && store.log[today].skipped) || [];
  for (const item of session.items) {
    const done = plan.setsDone(store, today, item.ex);
    const li = document.createElement('li');
    if (done >= item.sets || skipped.includes(item.ex)) li.classList.add('complete');
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = item.ex === 'pushup' ? `${EXERCISES.pushup.name} (${LEVEL_NAMES[store.level].toLowerCase()})` : NAMES[item.ex];
    const small = document.createElement('small');
    small.textContent = skipped.includes(item.ex) ? 'Skipped today' : `${item.sets} × ${fmtAmount(item.ex, plan.targetFor(store, item.ex, today))}`;
    name.append(small);
    const dots = document.createElement('div');
    dots.className = 'dots';
    for (let i = 0; i < item.sets; i++) { const d = document.createElement('i'); if (i < done) d.className = 'on'; dots.append(d); }
    li.append(name, dots);
    li.addEventListener('click', () => openExercise(item.ex));
    list.append(li);
  }

  const showMax = activeSession === 'upper' && plan.needsMaxTest(store) && plan.setsDone(store, today, 'pushup') === 0;
  $('maxTestCard').hidden = !showMax;
  $('maxLevelName').textContent = PUSHUP_LEVELS[store.level].name.toLowerCase();

  const next = plan.nextItem(store, today, activeSession);
  const anyDone = store.log[today] && Object.keys(store.log[today].sets).length > 0;
  $('goBtn').hidden = !next;
  if (next) $('goBtn').textContent = anyDone ? `Continue: ${NAMES[next.ex]}` : 'Start workout';
  $('doneCard').hidden = !!next || !anyDone;
  if (!next && anyDone) $('doneText').textContent = plan.summaryText(store, today, NAMES, LEVEL_NAMES);
  const other = activeSession === 'upper' ? 'lower' : 'upper';
  $('switchSession').textContent = `Switch today to ${plan.SESSIONS[other].name.toLowerCase()}`;
  $('switchSession').hidden = anyDone;
}

$('goBtn').addEventListener('click', () => {
  $('homeMsg').textContent = '';
  const next = plan.nextItem(store, today, activeSession);
  if (next) openExercise(next.ex);
});
$('switchSession').addEventListener('click', () => {
  activeSession = activeSession === 'upper' ? 'lower' : 'upper';
  renderHome();
});
document.querySelectorAll('[data-session]').forEach((b) => b.addEventListener('click', () => {
  activeSession = b.dataset.session;
  renderHome();
}));
$('levelSelect').addEventListener('change', (e) => { store.level = e.target.value; saveStore(); renderHome(); });
$('maxTestBtn').addEventListener('click', () => openExercise('pushup', 'max'));
$('freeCheckBtn').addEventListener('click', () => {
  currentEx = 'pushup';
  mode = 'free';
  startCameraSet();
});
$('copyBtn').addEventListener('click', () => copyText(plan.summaryText(store, today, NAMES, LEVEL_NAMES)));

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    $('homeMsg').textContent = 'Copied. Paste it as your reply to the workout reminder.';
  } catch {
    window.prompt('Copy this text:', text);
  }
}

// ---------- exercise guide ----------
function openExercise(exId, m = 'workout') {
  currentEx = exId;
  mode = m;
  const ex = EXERCISES[exId];
  const isPush = exId === 'pushup';
  $('exName').textContent = m === 'max' ? 'Push-up max test' : ex.name;
  $('exMsg').textContent = '';

  const item = activeSession && plan.SESSIONS[activeSession].items.find((i) => i.ex === exId);
  const sets = item ? item.sets : 3;
  const done = plan.setsDone(store, today, exId);
  if (m === 'max') {
    $('exSetLabel').textContent = 'Max test';
    $('exTarget').textContent = 'Do as many good reps as you can, then tap Done. Stop when your form breaks.';
  } else {
    $('exSetLabel').textContent = done >= sets ? 'All sets done' : `Set ${done + 1} of ${sets}`;
    $('exTarget').textContent = `Target: ${fmtAmount(exId, plan.targetFor(store, exId, today))}`;
  }

  $('exLevelRow').hidden = !isPush;
  $('exLevelHow').hidden = !isPush;
  if (isPush) {
    fillLevelSelect($('exLevelSelect'));
    $('exLevelHow').textContent = `${PUSHUP_LEVELS[store.level].how} Too hard? Pick an easier level. Can do 3 × 12 easily? Move up.`;
  }
  stopDemo();
  stopDemo = playDemo($('demo'), demoIdFor(exId, store.level), isPush ? PUSHUP_LEVELS[store.level].name : ex.name);

  const fill = (id, items) => {
    const el = $(id); el.innerHTML = '';
    for (const s of items) { const li = document.createElement('li'); li.textContent = s; el.append(li); }
  };
  fill('exSteps', ex.steps);
  fill('exMistakes', ex.mistakes);
  $('exCamTip').textContent = `Camera: ${ex.cameraTip}`;

  $('camBtn').hidden = !ex.camera;
  $('camBtn').textContent = m === 'max' ? 'Start max test with camera' : 'Start set with camera';
  const guided = ex.kind === 'guided' ? 'Start guided set (voice timing)' : exId === 'plank' ? 'Start plain timer (no camera)' : '';
  $('guidedBtn').hidden = !guided;
  $('guidedBtn').textContent = guided;
  $('manualInput').value = '';
  $('manualBox').open = false;
  $('manualInput').placeholder = exId === 'plank' ? 'Seconds held' : ex.perLeg ? 'Reps per leg' : 'Reps done';
  $('skipBtn').hidden = m !== 'workout';
  show('exercise');
}

$('exLevelSelect').addEventListener('change', (e) => {
  store.level = e.target.value; saveStore();
  openExercise(currentEx, mode);
});
$('camBtn').addEventListener('click', () => startCameraSet());
$('guidedBtn').addEventListener('click', () => (currentEx === 'plank' ? startTimerSet() : startGuidedSet()));
$('manualSave').addEventListener('click', () => {
  const n = parseInt($('manualInput').value, 10);
  if (!Number.isFinite(n) || n < 0) { $('exMsg').textContent = 'Enter a number first.'; return; }
  if (mode === 'max') { saveMax(n); return; }
  finishSet({ amount: n, good: null, mode: 'manual' });
});
$('skipBtn').addEventListener('click', () => {
  plan.skipExercise(store, today, activeSession, currentEx);
  saveStore();
  const next = plan.nextItem(store, today, activeSession);
  if (next) openExercise(next.ex); else show('home');
});

function saveMax(n) {
  if (n > 0) {
    plan.recordMaxTest(store, n, today);
    saveStore();
    $('homeMsg').textContent = `Max test saved: ${n}. Your push-up sets are now 3 × ${plan.targetFor(store, 'pushup', today)}.`;
    speak(`Max ${n}. Nice work.`);
  } else {
    $('homeMsg').textContent = 'No reps counted, so the max test was not saved. Try an easier level or enter your number manually.';
  }
  mode = 'workout';
  show('home');
}

// ---------- trackers (one per set) ----------
const PUSH_POSITION = {
  wall: 'Stand side-on to the camera, hands on the wall.',
  incline: 'Get into position: hands on the table or bench, body straight, side-on to the camera.',
  knee: 'Get into position on your knees, side-on to the camera.',
  full: 'Get into push-up position, side-on to the camera.',
};

function summarize(reps) {
  const counts = {};
  for (const r of reps) for (const f of r.faults) counts[f] = (counts[f] || 0) + 1;
  const topFault = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || null;
  return { reps: reps.length, good: reps.filter((r) => r.good).length, faultCounts: counts, topFault, list: reps };
}

function makeTracker(exId) {
  const ex = EXERCISES[exId];
  if (exId === 'pushup') {
    const an = new PushupAnalyzer({ ...PRESETS[prefs.strictness], ...VARIANTS[store.level] });
    return {
      kind: 'reps',
      update(lm, w, h, t) {
        const m = lm ? measureFrame(lm, w, h, an.cfg) : { ok: false, reason: 'nobody' };
        const r = an.update(m, t);
        const e = r.live.elbow;
        return {
          ok: m.ok && m.inPosition, reason: !m.ok ? m.reason : m.inPosition ? null : 'position',
          message: PUSH_POSITION[store.level], state: r.state === 'down' ? 'work' : r.state,
          warnings: r.live.warnings || [], event: r.event, P: m.points,
          progress: e == null ? 0 : (165 - e) / (165 - an.cfg.depthAngle),
          values: { elbow: e, body: r.live.hip, knee: r.live.knee, neck: r.live.neck },
        };
      },
      count: () => an.count, good: () => an.goodCount,
      text: (id) => FAULTS[id] || faultText('pushup', id),
      summary: () => an.summary(),
    };
  }
  if (ex.kind === 'hold') {
    const an = new HoldAnalyzer(ex);
    return {
      kind: 'hold',
      update: (lm, w, h, t) => (lm ? an.update(lm, w, h, t) : (an.lastT = t, { ok: false, reason: 'nobody', warnings: [] })),
      goodMs: () => an.goodMs, faultMs: () => an.faultMs,
      text: (id) => faultText(exId, id),
    };
  }
  const an = new RepAnalyzer(ex);
  return {
    kind: 'reps',
    update: (lm, w, h, t) => (lm ? an.update(lm, w, h, t) : { ok: false, reason: 'nobody', state: an.state, warnings: [], event: null }),
    count: () => an.count, good: () => an.goodCount,
    text: (id) => faultText(exId, id),
    summary: () => summarize(an.reps),
  };
}

// ---------- camera & model ----------
let fileset = null, landmarker = null, loadedModel = null, modelLoading = null;
let stream = null, rafId = 0, lastVideoTime = -1, showDebug = false;

function ensureModel(kind) {
  if (landmarker && loadedModel === kind && !modelLoading) return Promise.resolve();
  if (modelLoading && modelLoading.kind === kind) return modelLoading.p;
  const prev = modelLoading ? modelLoading.p.catch(() => {}) : Promise.resolve();
  const p = prev.then(() => (landmarker && loadedModel === kind ? null : loadModel(kind)))
    .finally(() => { if (modelLoading && modelLoading.p === p) modelLoading = null; });
  modelLoading = { kind, p };
  return p;
}

async function loadModel(kind) {
  if (!fileset) fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
  if (landmarker) { landmarker.close(); landmarker = null; }
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODELS[kind], delegate },
    runningMode: 'VIDEO', numPoses: 1,
    minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  try {
    landmarker = await PoseLandmarker.createFromOptions(fileset, opts('GPU'));
  } catch (e) {
    console.warn('GPU delegate failed, using CPU', e);
    landmarker = await PoseLandmarker.createFromOptions(fileset, opts('CPU'));
  }
  loadedModel = kind;
}

async function openCamera() {
  if (!window.isSecureContext) throw new Error('The camera needs HTTPS. Open this page from its https:// link.');
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open the camera.');
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: prefs.facing, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  video.srcObject = stream;
  canvas.classList.toggle('mirror', prefs.facing === 'user');
  await video.play();
}

function stopMedia() {
  cancelAnimationFrame(rafId);
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  video.pause();
  video.srcObject = null;
}

// ---------- keep the screen on during sets and rest ----------
// Screen Wake Lock API where supported (Android Chrome, iOS 16.4+, desktop).
// Fallback for older browsers: a tiny silent looping video, which also stops the screen locking.
const awake = { wanted: false, lock: null, video: null, pending: null };

async function keepAwake(on) {
  awake.wanted = on;
  if (!on) {
    if (awake.lock) { awake.lock.release().catch(() => {}); awake.lock = null; }
    if (awake.video) awake.video.pause();
    return;
  }
  if (awake.lock || awake.pending) return;
  if ('wakeLock' in navigator) {
    try {
      awake.pending = navigator.wakeLock.request('screen');
      const lock = await awake.pending.finally(() => { awake.pending = null; });
      if (!awake.wanted) { lock.release().catch(() => {}); return; }
      awake.lock = lock;
      // The browser drops the lock when the page is hidden; take it back when we can.
      lock.addEventListener('release', () => { if (awake.lock === lock) awake.lock = null; });
      if (awake.video) awake.video.pause();
      return;
    } catch { /* denied (e.g. battery saver): use the fallback */ }
  }
  if (!awake.video) {
    const v = document.createElement('video');
    v.src = new URL('../media/keep-awake.mp4', import.meta.url).href;
    v.muted = true;
    v.loop = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('aria-hidden', 'true');
    v.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0.01;pointer-events:none;';
    document.body.append(v);
    awake.video = v;
  }
  awake.video.play().catch(() => {});
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && awake.wanted) keepAwake(true);
});

// ---------- running a set ----------
function setTarget() {
  if (mode !== 'workout') return null;
  const n = plan.targetFor(store, currentEx, today);
  return EXERCISES[currentEx].perLeg ? n * 2 : n; // lunges: camera counts both legs
}

function prepareSetScreen({ camera, unit, target, showGood }) {
  $('canvas').hidden = !camera;
  $('guided').hidden = camera;
  $('depthBar').hidden = !camera || unit !== 'reps';
  $('hudGoodBox').hidden = !showGood;
  $('hudTargetBox').hidden = target == null;
  $('hudTarget').textContent = target ?? '–';
  $('hudUnit').textContent = unit === 'sec' ? 'seconds' : 'reps';
  $('hudCount').textContent = '0';
  $('hudGood').textContent = '0';
  $('feedback').hidden = true;
  $('status').textContent = '';
  $('debug').hidden = !showDebug || !camera;
  $('debugBtn').hidden = !camera;
}

async function startCameraSet() {
  const ex = EXERCISES[currentEx];
  const btn = $('camBtn');
  btn.disabled = true;
  const msgEl = mode === 'free' ? $('homeMsg') : $('exMsg');
  try {
    msgEl.textContent = 'Loading pose tracking…';
    await ensureModel(prefs.model);
    msgEl.textContent = 'Opening camera…';
    await openCamera();
    msgEl.textContent = '';
  } catch (err) {
    console.error(err);
    msgEl.textContent = err && err.name === 'NotAllowedError'
      ? 'Camera permission was blocked. Allow camera access for this site in your browser settings, then try again.'
      : `Could not start: ${(err && err.message) || err}`;
    stopMedia();
    return;
  } finally {
    btn.disabled = false;
  }
  const tracker = makeTracker(currentEx);
  run = { exId: currentEx, kind: tracker.kind, camera: true, tracker, target: setTarget(), ended: false, lastBanner: 0, lastSay: 0, said: {} };
  prepareSetScreen({ camera: true, unit: tracker.kind === 'hold' ? 'sec' : 'reps', target: run.target, showGood: tracker.kind === 'reps' });
  show('set');
  speak(tracker.kind === 'hold' ? 'Get into your plank, side on to the camera.' : `Get into position for ${ex.name.toLowerCase()}, side on to the camera.`);
  lastVideoTime = -1;
  rafId = requestAnimationFrame(loop);
}

function loop() {
  if (!run || run.ended) return;
  if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const now = performance.now();
    const res = landmarker.detectForVideo(video, now);
    const lm = res.landmarks && res.landmarks[0];
    const r = run.tracker.update(lm, video.videoWidth, video.videoHeight, now);
    draw(lm, r);
    updateHud(r);
    if (r.event) onRepEvent(r.event);
    if (run.kind === 'hold') onHoldFrame(r);
  }
  rafId = requestAnimationFrame(loop);
}

const CONNECTIONS = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
const CHAIN = ['wrist', 'elbow', 'shoulder', 'hip', 'knee', 'ankle'];

function draw(lm, r) {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.drawImage(video, 0, 0, w, h);
  if (!lm) return;
  const scale = Math.max(w, h) / 1000;
  ctx.lineCap = 'round';
  ctx.lineWidth = 2 * scale;
  ctx.strokeStyle = 'rgba(255,255,255,.35)';
  for (const [a, b] of CONNECTIONS) {
    const pa = lm[a], pb = lm[b];
    if ((pa.visibility ?? 1) < 0.4 || (pb.visibility ?? 1) < 0.4) continue;
    line(pa.x * w, pa.y * h, pb.x * w, pb.y * h);
  }
  const P = r.P;
  if (!P) return;
  const color = !r.ok ? '#eef1f6' : r.warnings.length ? '#ff5d5d' : '#3ddc97';
  const pts = CHAIN.map((k) => P[k]).filter((p) => p && p.v >= 0.5);
  ctx.lineWidth = 7 * scale;
  ctx.strokeStyle = color;
  for (let i = 1; i < pts.length; i++) line(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
  for (const p of pts) {
    ctx.fillStyle = '#0f1115';
    ctx.beginPath(); ctx.arc(p.x, p.y, 9 * scale, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(p.x, p.y, 6 * scale, 0, Math.PI * 2); ctx.fill();
  }
}
function line(x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }

const STATUS = {
  nobody: 'Step into view. Whole body, side-on to the camera.',
  partial: "Can't see your whole body. Move back so your head, hands and feet are in frame.",
};

function updateHud(r) {
  let status = '';
  if (!r.ok) status = STATUS[r.reason] || r.message || 'Get into the start position, side-on to the camera.';
  else if (r.state === 'idle') status = 'Hold the start position…';
  if (run.kind === 'hold' && !r.ok) status += ' Timer paused.';
  $('status').textContent = status;

  if (run.kind === 'reps') {
    const p = Math.max(0, r.progress || 0);
    $('depthFill').style.height = `${Math.min(100, p * 80)}%`;
    $('depthFill').classList.toggle('reached', p >= 1);
    const warn = r.warnings[0];
    if (r.state === 'work' && warn && warn !== run.liveWarn && performance.now() - run.lastBanner > 1500) {
      const t = run.tracker.text(warn);
      banner('warn', t.title, t.tip);
    }
    run.liveWarn = r.state === 'work' ? warn : null;
  }
  if (showDebug && r.values) {
    $('debug').textContent = Object.entries(r.values)
      .map(([k, v]) => `${k.padEnd(7)}${v == null ? '–' : Math.round(v)}`).join('\n') + `\nstate  ${r.state}`;
  }
}

function onRepEvent(ev) {
  const tr = run.tracker;
  if (ev.type === 'partial') {
    const t = tr.text('depth');
    banner('warn', 'Half rep, not counted', t.tip);
    speak(`${t.say || 'Go lower.'} That one did not count.`);
    return;
  }
  const rep = ev.rep;
  $('hudCount').textContent = tr.count();
  $('hudGood').textContent = tr.good();
  if (rep.good) {
    banner('good', `Rep ${rep.n}: good form`, 'Full range, good control. Keep it up.');
    speak(String(rep.n));
  } else {
    const main = tr.text(rep.faults[0]);
    const also = rep.faults.slice(1).map((f) => tr.text(f).title.toLowerCase());
    banner('bad', `Rep ${rep.n}: ${main.title}`, main.tip + (also.length ? ` Also: ${also.join(', ')}.` : ''));
    speak(`${rep.n}. ${main.say}`);
  }
  if (run.target != null && tr.count() >= run.target) {
    const me = run;
    if (!me.finishing) {
      me.finishing = true;
      setTimeout(() => speak('Set complete.', false), 700);
      setTimeout(() => { if (run === me) endSet(); }, 1600);
    }
  }
}

function onHoldFrame(r) {
  const secs = Math.floor(run.tracker.goodMs() / 1000);
  $('hudCount').textContent = secs;
  const now = performance.now();
  if (r.ok && r.warnings.length) {
    const t = run.tracker.text(r.warnings[0]);
    if (now - run.lastBanner > 1500) banner('warn', t.title, `${t.tip} Timer paused.`);
    if (now - run.lastSay > 5000) { speak(t.say); run.lastSay = now; }
  } else if (r.ok && !$('feedback').hidden && now - run.lastBanner > 2000) {
    $('feedback').hidden = true;
  }
  if (r.ok && !run.said.start) { run.said.start = true; speak('Go. Hold it.'); }
  if (run.target != null) {
    if (!run.said.ten && run.target - secs === 10 && run.target > 15) { run.said.ten = true; speak('Ten seconds left.'); }
    if (secs >= run.target) { speak('Time. Well done.'); endSet(); }
  }
}

function banner(kind, title, tip, stamp = true) {
  const fb = $('feedback');
  fb.className = `feedback ${kind === 'good' ? '' : kind}`;
  $('fbTitle').textContent = title;
  $('fbTip').textContent = tip;
  fb.hidden = false;
  fb.style.animation = 'none'; void fb.offsetWidth; fb.style.animation = '';
  if (run && stamp) run.lastBanner = performance.now();
}

// Guided set (Superman): voice tempo, no camera.
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

async function startGuidedSet() {
  const ex = EXERCISES[currentEx];
  run = { exId: currentEx, kind: 'guided', camera: false, target: setTarget(), count: 0, ended: false };
  const me = run;
  prepareSetScreen({ camera: false, unit: 'reps', target: run.target, showGood: false });
  show('set');
  const cue = (big, sub = '') => { $('guidedCue').textContent = big; $('guidedSub').textContent = sub; };
  for (const n of [3, 2, 1]) { if (me.ended) return; cue(n, 'Lie face down, arms forward'); speak(String(n)); await sleep(1000); }
  while (!me.ended && (me.target == null || me.count < me.target)) {
    for (const [word, ms] of ex.rhythm) {
      if (me.ended) return;
      if (word === 'Hold') {
        cue('Hold', 'Squeeze back and glutes'); speak('Hold');
        await sleep(ms);
      } else if (word) {
        cue(word); speak(word); await sleep(ms);
      } else {
        me.count++;
        $('hudCount').textContent = me.count;
        cue(String(me.count), 'Relax for a second');
        speak(String(me.count));
        await sleep(ms);
      }
    }
  }
  if (me.ended) return;
  speak('Set complete.', false);
  await sleep(900);
  endSet();
}

// Plain plank timer, no camera.
async function startTimerSet() {
  run = { exId: currentEx, kind: 'timer', camera: false, target: setTarget(), secs: 0, ended: false };
  const me = run;
  prepareSetScreen({ camera: false, unit: 'sec', target: run.target, showGood: false });
  show('set');
  const cue = (big, sub = '') => { $('guidedCue').textContent = big; $('guidedSub').textContent = sub; };
  for (const n of [5, 4, 3, 2, 1]) { if (me.ended) return; cue(n, 'Get into your plank'); if (n <= 3) speak(String(n)); await sleep(1000); }
  speak('Go. Hold it.');
  const start = Date.now();
  while (!me.ended) {
    me.secs = Math.floor((Date.now() - start) / 1000);
    $('hudCount').textContent = me.secs;
    cue(me.secs, 'Straight line from head to heels');
    if (me.target != null && me.target - me.secs === 10 && me.target > 15 && !me.tenSaid) { me.tenSaid = true; speak('Ten seconds left.'); }
    if (me.target != null && me.secs >= me.target) { speak('Time. Well done.'); endSet(); return; }
    await sleep(250);
  }
}

$('stopBtn').addEventListener('click', () => endSet());
$('debugBtn').addEventListener('click', () => { showDebug = !showDebug; $('debug').hidden = !showDebug; });

function endSet() {
  if (!run || run.ended) return;
  run.ended = true;
  stopMedia();
  const r = run;

  if (mode === 'free') { renderSummary(r.tracker.summary()); show('summary'); return; }

  let amount = 0, good = null, topFault = null;
  if (r.kind === 'reps') {
    amount = r.tracker.count();
    good = r.tracker.good();
    topFault = r.tracker.summary().topFault;
    if (EXERCISES[r.exId].perLeg) { amount = Math.round(amount / 2); good = Math.round(good / 2); }
  } else if (r.kind === 'hold') {
    amount = Math.floor(r.tracker.goodMs() / 1000);
    const fm = r.tracker.faultMs();
    topFault = Object.keys(fm).sort((a, b) => fm[b] - fm[a])[0] || null;
  } else if (r.kind === 'guided') amount = r.count;
  else if (r.kind === 'timer') amount = r.secs;

  if (mode === 'max') { saveMax(amount); return; }
  if (amount === 0) {
    openExercise(r.exId);
    $('exMsg').textContent = 'Nothing was counted, so nothing was saved. Check the camera tips, or enter your result without the camera.';
    return;
  }
  finishSet({ amount, good, mode: r.camera ? 'camera' : r.kind, topFault });
}

function finishSet(set) {
  const exId = currentEx;
  if (!activeSession) activeSession = plan.sessionFor(new Date()) || 'upper';
  plan.logSet(store, today, activeSession, exId, { ...set, ...(exId === 'pushup' ? { level: store.level } : {}) });
  saveStore();

  let last = `Saved: ${fmtAmount(exId, set.amount)}`;
  if (set.good != null) last += `, ${set.good} with good form`;
  last += '.';
  if (set.topFault) last += ` Tip for next set: ${makeTextFn(exId)(set.topFault).tip}`;

  const next = plan.nextItem(store, today, activeSession);
  if (!next) {
    speak('Workout complete. Great job.', false);
    $('homeMsg').textContent = last;
    show('home');
    return;
  }
  startRest(next, last);
}

function makeTextFn(exId) {
  return exId === 'pushup' ? (id) => FAULTS[id] || faultText('pushup', id) : (id) => faultText(exId, id);
}

// ---------- rest timer ----------
let restTimer = 0, restEnd = 0, restItem = null, restTenSaid = false;
function startRest(item, lastText) {
  restItem = item;
  const done = plan.setsDone(store, today, item.ex);
  $('restNext').textContent = `${NAMES[item.ex]}, set ${done + 1} of ${item.sets}`;
  $('lastSet').textContent = lastText;
  restEnd = Date.now() + prefs.restSec * 1000;
  restTenSaid = false;
  show('rest');
  // Preview the next exercise while resting.
  const label = item.ex === 'pushup' ? PUSHUP_LEVELS[store.level].name : NAMES[item.ex];
  stopRestDemo = playDemo($('restDemo'), demoIdFor(item.ex, store.level), label);
  $('restCredit').hidden = !$('restDemo').classList.contains('photo');
  speak(`Rest. Next, ${NAMES[item.ex]}.`, false);
  clearInterval(restTimer);
  const tick = () => {
    const left = Math.max(0, Math.ceil((restEnd - Date.now()) / 1000));
    $('restClock').textContent = left;
    if (left === 10 && !restTenSaid) { restTenSaid = true; speak('Ten seconds.'); }
    if (left <= 0) endRest();
  };
  tick();
  restTimer = setInterval(tick, 250);
}
function endRest() {
  clearInterval(restTimer);
  if (!restItem) return;
  const item = restItem;
  restItem = null;
  speak('Go.');
  inWorkoutFlow = true;
  openExercise(item.ex);
}
$('skipRest').addEventListener('click', endRest);
$('addRest').addEventListener('click', () => { restEnd += 15000; restTenSaid = false; });

// ---------- free push-up check summary ----------
function renderSummary(s) {
  $('sumTitle').textContent = 'Push-up check';
  $('sumReps').textContent = s.reps;
  $('sumGood').textContent = s.good;
  $('sumPct').textContent = s.reps ? `${Math.round((s.good / s.reps) * 100)}%` : '–';
  const focus = $('sumFocus');
  focus.classList.remove('great');
  focus.innerHTML = '';
  const strong = document.createElement('strong');
  let tip = '';
  if (!s.reps) {
    strong.textContent = 'No reps detected';
    tip = 'Make sure the camera sees you from the side with your whole body in frame, then hold the start position for a second.';
  } else if (!s.topFault) {
    focus.classList.add('great');
    strong.textContent = 'Great form on every rep';
    tip = 'Try a harder level or the Strict setting next time.';
  } else {
    const f = FAULTS[s.topFault];
    strong.textContent = `Focus next time: ${f.title} (${s.faultCounts[s.topFault]} of ${s.reps} reps)`;
    tip = f.tip;
  }
  focus.append(strong, document.createTextNode(tip));

  const list = $('sumList');
  list.innerHTML = '';
  for (const r of s.list) {
    const li = document.createElement('li');
    const badge = document.createElement('span');
    badge.className = `badge ${r.good ? 'ok' : 'no'}`;
    badge.textContent = r.n;
    const body = document.createElement('div');
    body.textContent = r.good ? 'Good form' : r.faults.map((f) => FAULTS[f].title).join(' · ');
    const small = document.createElement('small');
    small.textContent = `lowest elbow ${r.minElbow}° · body line ${r.minHip}° · down in ${(r.descentMs / 1000).toFixed(1)}s`;
    body.append(small);
    li.append(badge, body);
    list.append(li);
  }
}
$('sumBack').addEventListener('click', () => { mode = 'workout'; show('home'); });

// ---------- history ----------
function renderHistory() {
  const mt = $('maxTests');
  mt.innerHTML = '';
  const tests = Object.entries(store.maxTests);
  const head = document.createElement('strong');
  head.textContent = 'Push-up max tests';
  mt.append(head);
  if (!tests.length) mt.append(document.createTextNode('None yet. Do one on your first upper-body day.'));
  for (const [lvl, t] of tests) {
    const p = document.createElement('p');
    p.textContent = `${PUSHUP_LEVELS[lvl].name}: ${t.reps} (${plan.parseDay(t.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })})`;
    mt.append(p);
  }
  const ul = $('historyList');
  ul.innerHTML = '';
  const days = Object.keys(store.log).sort().reverse();
  if (!days.length) { const li = document.createElement('li'); li.textContent = 'No workouts logged yet.'; ul.append(li); }
  for (const d of days) {
    const text = plan.summaryText(store, d, NAMES, LEVEL_NAMES);
    if (!text) continue;
    const li = document.createElement('li');
    li.textContent = text;
    const small = document.createElement('small');
    small.textContent = 'Tap to copy';
    li.append(small);
    li.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(text); small.textContent = 'Copied'; } catch { window.prompt('Copy this text:', text); }
    });
    ul.append(li);
  }
}

// ---------- settings ----------
function renderSettings() {
  for (const id of ['facing', 'strictness', 'model']) $(id).value = prefs[id];
  $('restSec').value = String(prefs.restSec);
  $('voice').checked = prefs.voice;
  const ul = $('weekList');
  ul.innerHTML = '';
  for (const d of [1, 2, 3, 4, 5, 6, 0]) {
    const li = document.createElement('li');
    const a = document.createElement('span'); a.textContent = plan.DAY_NAMES[d];
    const b = document.createElement('span'); b.textContent = plan.WEEK[d] ? plan.SESSIONS[plan.WEEK[d]].name : 'Rest / walk';
    li.append(a, b);
    ul.append(li);
  }
}
for (const id of ['facing', 'strictness', 'model', 'restSec', 'voice']) {
  $(id).addEventListener('change', () => {
    prefs.facing = $('facing').value;
    prefs.strictness = $('strictness').value;
    prefs.model = $('model').value;
    prefs.restSec = parseInt($('restSec').value, 10);
    prefs.voice = $('voice').checked;
    savePrefs();
    if (id === 'model') ensureModel(prefs.model).catch(() => {});
  });
}
$('resetBtn').addEventListener('click', () => {
  if (!window.confirm('Delete all logged workouts, max tests and progress on this device?')) return;
  store = plan.newStore();
  saveStore();
  activeSession = null;
  show('home');
});

// ---------- voice ----------
function speak(text, interrupt = true) {
  if (!prefs.voice || !('speechSynthesis' in window)) return;
  if (interrupt) window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.05;
  window.speechSynthesis.speak(u);
}

// ---------- start ----------
show('home');
// Warm up the pose model in the background so the first camera set starts quickly.
ensureModel(prefs.model).catch((e) => console.warn('Model preload failed', e));
