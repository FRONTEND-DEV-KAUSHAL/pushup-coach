import { PoseLandmarker, FilesetResolver } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/vision_bundle.mjs';
import { PushupAnalyzer, measureFrame, PRESETS, FAULTS } from './pushup.js';

const $ = (id) => document.getElementById(id);
const WASM_PATH = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
const MODEL_BASE = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker';
const MODELS = {
  lite: `${MODEL_BASE}/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
  full: `${MODEL_BASE}/pose_landmarker_full/float16/1/pose_landmarker_full.task`,
};
const HISTORY_KEY = 'pushupCoach.history';
const PREFS_KEY = 'pushupCoach.prefs';

const video = $('video');
const canvas = $('canvas');
const ctx = canvas.getContext('2d');

let fileset = null;
let landmarker = null;
let loadedModel = null;
let analyzer = new PushupAnalyzer();
let running = false;
let rafId = 0;
let lastVideoTime = -1;
let source = 'camera';
let stream = null;
let wakeLock = null;
let showDebug = false;
let lastBannerAt = 0;

// ---------- preferences ----------
function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    for (const id of ['facing', 'strictness', 'model']) if (p[id]) $(id).value = p[id];
    if (typeof p.voice === 'boolean') $('voice').checked = p.voice;
  } catch { /* ignore */ }
}
function savePrefs() {
  localStorage.setItem(PREFS_KEY, JSON.stringify({
    facing: $('facing').value, strictness: $('strictness').value, model: $('model').value, voice: $('voice').checked,
  }));
}

// ---------- model ----------
let modelLoading = null; // { kind, p } while a load is in flight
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
  $('loadMsg').textContent = 'Loading pose model…';
  if (!fileset) fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
  if (landmarker) { landmarker.close(); landmarker = null; }
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODELS[kind], delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  try {
    landmarker = await PoseLandmarker.createFromOptions(fileset, opts('GPU'));
  } catch (e) {
    console.warn('GPU delegate failed, using CPU', e);
    landmarker = await PoseLandmarker.createFromOptions(fileset, opts('CPU'));
  }
  loadedModel = kind;
  $('loadMsg').textContent = '';
}

// ---------- start / stop ----------
async function start(kind) {
  savePrefs();
  const buttons = [$('startBtn'), $('fileInput')];
  buttons.forEach((b) => (b.disabled = true));
  try {
    await ensureModel($('model').value);
    if (kind === 'camera') {
      if (!window.isSecureContext) throw new Error('The camera needs HTTPS. Open this page from its https:// link.');
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open the camera.');
      $('loadMsg').textContent = 'Opening camera…';
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: $('facing').value, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      video.srcObject = stream;
      video.loop = false;
      canvas.classList.toggle('mirror', $('facing').value === 'user');
    } else {
      const file = $('fileInput').files[0];
      if (!file) return;
      video.srcObject = null;
      video.src = URL.createObjectURL(file);
      canvas.classList.remove('mirror');
    }
    source = kind;
    await video.play();
    $('loadMsg').textContent = '';
    beginSession();
  } catch (err) {
    console.error(err);
    const msg = err && err.name === 'NotAllowedError'
      ? 'Camera permission was blocked. Allow camera access for this site in your browser settings, then try again.'
      : (err && err.message) || String(err);
    $('loadMsg').textContent = msg;
    stopMedia();
  } finally {
    buttons.forEach((b) => (b.disabled = false));
    $('fileInput').value = '';
  }
}

function beginSession() {
  analyzer = new PushupAnalyzer(PRESETS[$('strictness').value]);
  lastVideoTime = -1;
  lastBannerAt = 0;
  $('repCount').textContent = '0';
  $('goodCount').textContent = '0';
  $('feedback').hidden = true;
  $('depthTarget').style.bottom = `${depthPct(analyzer.cfg.depthAngle)}%`;
  show('workout');
  running = true;
  requestWakeLock();
  if ($('voice').checked) speak('Get into push-up position, side on to the camera.');
  rafId = requestAnimationFrame(loop);
}

function stopMedia() {
  running = false;
  cancelAnimationFrame(rafId);
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  video.pause();
  if (video.src) { URL.revokeObjectURL(video.src); video.removeAttribute('src'); video.load(); }
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}

function finish() {
  stopMedia();
  window.speechSynthesis?.cancel();
  renderSummary(analyzer.summary());
  show('summary');
}

function show(id) {
  for (const s of ['start', 'workout', 'summary']) $(s).hidden = s !== id;
  if (id === 'start') renderHistory();
}

async function requestWakeLock() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ }
}

// ---------- main loop ----------
function loop() {
  if (!running) return;
  if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const now = performance.now();
    const res = landmarker.detectForVideo(video, now);
    const landmarks = res.landmarks && res.landmarks[0];
    const w = video.videoWidth, h = video.videoHeight;
    const m = landmarks ? measureFrame(landmarks, w, h, analyzer.cfg) : { ok: false, reason: 'nobody' };
    const t = source === 'file' ? video.currentTime * 1000 : now;
    const r = analyzer.update(m, t);
    draw(landmarks, m, r);
    updateHud(m, r);
    if (r.event) onEvent(r.event);
  }
  if (source === 'file' && video.ended) { finish(); return; }
  rafId = requestAnimationFrame(loop);
}

// ---------- drawing ----------
const CONNECTIONS = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];

function draw(landmarks, m, r) {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.drawImage(video, 0, 0, w, h);
  if (!landmarks) return;
  const scale = Math.max(w, h) / 1000;

  // Faint full skeleton.
  ctx.lineWidth = 2 * scale;
  ctx.strokeStyle = 'rgba(255,255,255,.35)';
  for (const [a, b] of CONNECTIONS) {
    const pa = landmarks[a], pb = landmarks[b];
    if ((pa.visibility ?? 1) < 0.4 || (pb.visibility ?? 1) < 0.4) continue;
    line(pa.x * w, pa.y * h, pb.x * w, pb.y * h);
  }
  if (!m.ok) return;

  // Highlight the side facing the camera.
  const p = m.points;
  const cfg = analyzer.cfg;
  const live = r.live || {};
  const green = '#3ddc97', amber = '#ffb547', red = '#ff5d5d', white = '#eef1f6';
  const armColor = live.elbow != null && live.elbow <= cfg.depthAngle ? green : r.state === 'down' ? amber : white;
  const bodyBad = live.warnings?.includes('sag') || live.warnings?.includes('pike');
  const bodyColor = bodyBad ? red : green;
  const legBad = live.warnings?.includes('knees');

  ctx.lineCap = 'round';
  ctx.lineWidth = 7 * scale;
  ctx.strokeStyle = armColor;
  line(p.shoulder.x, p.shoulder.y, p.elbow.x, p.elbow.y);
  line(p.elbow.x, p.elbow.y, p.wrist.x, p.wrist.y);

  // Ideal straight body line (dashed) vs actual.
  ctx.setLineDash([10 * scale, 10 * scale]);
  ctx.lineWidth = 3 * scale;
  ctx.strokeStyle = 'rgba(255,255,255,.6)';
  line(p.shoulder.x, p.shoulder.y, p.ankle.x, p.ankle.y);
  ctx.setLineDash([]);

  ctx.lineWidth = 7 * scale;
  ctx.strokeStyle = bodyColor;
  line(p.shoulder.x, p.shoulder.y, p.hip.x, p.hip.y);
  ctx.strokeStyle = legBad ? red : bodyColor;
  if (p.knee.v >= cfg.minVisibility) {
    line(p.hip.x, p.hip.y, p.knee.x, p.knee.y);
    line(p.knee.x, p.knee.y, p.ankle.x, p.ankle.y);
  } else {
    line(p.hip.x, p.hip.y, p.ankle.x, p.ankle.y);
  }
  if (p.ear.v >= cfg.minVisibility) {
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 4 * scale;
    line(p.ear.x, p.ear.y, p.shoulder.x, p.shoulder.y);
  }

  for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle']) {
    if (p[k].v < cfg.minVisibility) continue;
    ctx.fillStyle = '#0f1115';
    ctx.beginPath(); ctx.arc(p[k].x, p[k].y, 9 * scale, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = k === 'hip' && bodyBad ? red : k === 'elbow' ? armColor : white;
    ctx.beginPath(); ctx.arc(p[k].x, p[k].y, 6 * scale, 0, Math.PI * 2); ctx.fill();
  }
}

function line(x1, y1, x2, y2) {
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}

// ---------- HUD & feedback ----------
const STATUS_TEXT = {
  nobody: 'Step into view. Whole body, side-on to the camera.',
  partial: "Can't see your whole body. Move back so your head, hands and feet are in frame.",
  notPlank: 'Get into push-up position, side-on to the camera.',
};

function depthPct(elbow) {
  return Math.max(0, Math.min(100, ((180 - elbow) / 110) * 100)); // 180° = 0%, 70° = 100%
}

function updateHud(m, r) {
  let status = '';
  if (!m.ok) status = STATUS_TEXT[m.reason] || STATUS_TEXT.nobody;
  else if (!m.inPosition) status = STATUS_TEXT.notPlank;
  else if (r.state === 'idle') status = 'Hold the top position…';
  $('status').textContent = status;

  const elbow = r.live?.elbow;
  const fill = $('depthFill');
  fill.style.height = `${elbow != null ? depthPct(elbow) : 0}%`;
  fill.classList.toggle('reached', elbow != null && elbow <= analyzer.cfg.depthAngle);

  // Live warning while moving, unless a rep verdict was just shown.
  const warn = r.live?.warnings?.[0];
  if (r.state === 'down' && warn && performance.now() - lastBannerAt > 1500) {
    banner('warn', FAULTS[warn].title, FAULTS[warn].tip, false);
  }

  if (showDebug) {
    const f = (v) => (v == null ? '  –' : String(Math.round(v)).padStart(3));
    const lv = r.live || {};
    $('debug').textContent =
      `side   ${m.side ?? '–'}\nstate  ${r.state}\nelbow ${f(lv.elbow)}°\nbody  ${f(lv.hip)}°\nknee  ${f(lv.knee)}°\nneck  ${f(lv.neck)}°\ntilt  ${f(m.tilt)}°`;
  }
}

function onEvent(ev) {
  if (ev.type === 'partial') {
    banner('warn', 'Half rep, not counted', FAULTS.depth.tip);
    speak('Go lower. That one did not count.');
    return;
  }
  const rep = ev.rep;
  $('repCount').textContent = analyzer.count;
  $('goodCount').textContent = analyzer.goodCount;
  if (rep.good) {
    banner('good', `Rep ${rep.n}: good form`, 'Straight body, full range. Keep it up.');
    speak(String(rep.n));
  } else {
    const main = FAULTS[rep.faults[0]];
    const also = rep.faults.slice(1).map((f) => FAULTS[f].title.toLowerCase());
    banner('bad', `Rep ${rep.n}: ${main.title}`, main.tip + (also.length ? ` Also: ${also.join(', ')}.` : ''));
    speak(`${rep.n}. ${main.say}`);
  }
}

function banner(kind, title, tip, stamp = true) {
  const fb = $('feedback');
  fb.className = `feedback ${kind === 'good' ? '' : kind}`;
  $('fbTitle').textContent = title;
  $('fbTip').textContent = tip;
  fb.hidden = false;
  // restart the pop animation
  fb.style.animation = 'none'; void fb.offsetWidth; fb.style.animation = '';
  if (stamp) lastBannerAt = performance.now();
}

function speak(text) {
  if (!$('voice').checked || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.1;
  window.speechSynthesis.speak(u);
}

// ---------- summary & history ----------
function renderSummary(s) {
  $('sumReps').textContent = s.reps;
  $('sumGood').textContent = s.good;
  $('sumPct').textContent = s.reps ? `${Math.round((s.good / s.reps) * 100)}%` : '–';

  const focus = $('sumFocus');
  focus.classList.remove('great');
  if (!s.reps) {
    focus.innerHTML = '<strong>No reps detected</strong>Make sure the camera sees you from the side with your whole body in frame, then hold the top position for a second before starting.';
  } else if (!s.topFault) {
    focus.classList.add('great');
    focus.innerHTML = '<strong>Great form on every rep</strong>Try the Strict setting or add more reps next time.';
  } else {
    const f = FAULTS[s.topFault];
    focus.innerHTML = '';
    const strong = document.createElement('strong');
    strong.textContent = `Focus next time: ${f.title} (${s.faultCounts[s.topFault]} of ${s.reps} reps)`;
    focus.append(strong, document.createTextNode(f.tip));
  }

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

  if (s.reps) {
    const hist = getHistory();
    hist.unshift({ at: Date.now(), reps: s.reps, good: s.good, topFault: s.topFault });
    localStorage.setItem(HISTORY_KEY, JSON.stringify(hist.slice(0, 20)));
  }
}

function getHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch { return []; }
}

function renderHistory() {
  const hist = getHistory();
  $('history').hidden = hist.length === 0;
  const ul = $('historyList');
  ul.innerHTML = '';
  for (const h of hist.slice(0, 8)) {
    const li = document.createElement('li');
    const a = document.createElement('span');
    a.textContent = `${h.reps} reps · ${h.good} good`;
    const b = document.createElement('span');
    b.textContent = new Date(h.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    li.append(a, b);
    ul.append(li);
  }
}

// ---------- wiring ----------
$('startBtn').addEventListener('click', () => start('camera'));
$('fileInput').addEventListener('change', () => { if ($('fileInput').files[0]) start('file'); });
$('stopBtn').addEventListener('click', finish);
$('againBtn').addEventListener('click', () => show('start'));
$('debugBtn').addEventListener('click', () => { showDebug = !showDebug; $('debug').hidden = !showDebug; });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && running) requestWakeLock();
});

loadPrefs();
renderHistory();
// Warm up the model in the background so Start is quick.
ensureModel($('model').value).catch((e) => { $('loadMsg').textContent = `Could not load the pose model: ${e.message || e}`; });
