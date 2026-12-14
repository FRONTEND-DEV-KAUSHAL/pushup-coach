// Weekly home-workout plan, targets with weekly progression, and the workout log.
// Pure functions over a plain `store` object so they can be tested in Node.

export const SESSIONS = {
  upper: {
    name: 'Upper body',
    items: [
      { ex: 'pushup', sets: 3 },
      { ex: 'pike', sets: 3 },
      { ex: 'dips', sets: 3 },
      { ex: 'superman', sets: 3 },
      { ex: 'plank', sets: 3 },
    ],
  },
  lower: {
    name: 'Legs & core',
    items: [
      { ex: 'squat', sets: 3 },
      { ex: 'lunge', sets: 3 },
      { ex: 'bridge', sets: 3 },
      { ex: 'legraise', sets: 3 },
      { ex: 'plank', sets: 3 },
    ],
  },
};

// Day of week (0 = Sunday) → session. Other days are rest / walking days.
export const WEEK = { 1: 'upper', 2: 'lower', 4: 'upper', 5: 'lower' };
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Starting target per set, weekly increase, and ceiling.
export const TARGETS = {
  pushup:   { base: 6,  step: 1, max: 30 },  // base replaced by half the max test
  pike:     { base: 5,  step: 1, max: 15 },
  dips:     { base: 8,  step: 1, max: 20 },
  superman: { base: 10, step: 1, max: 12 },
  plank:    { base: 30, step: 5, max: 45 },  // seconds
  squat:    { base: 12, step: 1, max: 25 },
  lunge:    { base: 8,  step: 1, max: 15 },  // per leg
  bridge:   { base: 12, step: 1, max: 25 },
  legraise: { base: 8,  step: 1, max: 15 },
};

export const REST_SEC = 75; // 60 to 90 s between sets

const WEEK_MS = 7 * 24 * 3600 * 1000;

export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function parseDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function sessionFor(date = new Date()) {
  return WEEK[date.getDay()] || null;
}

export function newStore() {
  return { version: 1, startDate: null, level: 'knee', maxTests: {}, log: {} };
}

/** Whole weeks between two day keys (never negative). */
export function weeksBetween(fromKey, toKey) {
  if (!fromKey) return 0;
  return Math.max(0, Math.floor((parseDay(toKey) - parseDay(fromKey)) / WEEK_MS));
}

/** Target per set for an exercise on a given day. */
export function targetFor(store, ex, today = dayKey()) {
  const t = TARGETS[ex];
  if (ex === 'pushup') {
    const test = store.maxTests[store.level];
    const base = test ? Math.max(3, Math.round(test.reps / 2)) : t.base;
    const since = test ? test.date : store.startDate;
    return Math.min(t.max, base + t.step * weeksBetween(since, today));
  }
  return Math.min(t.max, t.base + t.step * weeksBetween(store.startDate, today));
}

/** True on the first upper-body day of the current push-up level with no max test yet. */
export function needsMaxTest(store) {
  return !store.maxTests[store.level];
}

export function recordMaxTest(store, reps, today = dayKey()) {
  store.maxTests[store.level] = { reps, date: today };
}

export function getDay(store, key, session) {
  if (!store.log[key]) store.log[key] = { session, sets: {} };
  if (session && !store.log[key].session) store.log[key].session = session;
  return store.log[key];
}

/** Save one set: { amount (reps or seconds), good, level?, mode } */
export function logSet(store, key, session, ex, set) {
  if (!store.startDate) store.startDate = key;
  const day = getDay(store, key, session);
  (day.sets[ex] ||= []).push({ ...set, at: Date.now() });
  return day;
}

export function skipExercise(store, key, session, ex) {
  const day = getDay(store, key, session);
  (day.skipped ||= []).includes(ex) || day.skipped.push(ex);
}

export function setsDone(store, key, ex) {
  const day = store.log[key];
  return day && day.sets[ex] ? day.sets[ex].length : 0;
}

/** Next exercise in the session that still has sets left, or null when finished. */
export function nextItem(store, key, session) {
  const skipped = (store.log[key] && store.log[key].skipped) || [];
  for (const item of SESSIONS[session].items) {
    if (skipped.includes(item.ex)) continue;
    if (setsDone(store, key, item.ex) < item.sets) return item;
  }
  return null;
}

/** One-line text summary to paste into a chat reply. */
export function summaryText(store, key, names, levelNames) {
  const day = store.log[key];
  if (!day || !Object.keys(day.sets).length) return '';
  const date = parseDay(key);
  const head = `${DAY_NAMES[date.getDay()].slice(0, 3)} ${date.getDate()}/${date.getMonth() + 1}`;
  const sess = day.session ? SESSIONS[day.session].name : 'Workout';
  const parts = [];
  for (const [ex, sets] of Object.entries(day.sets)) {
    let name = names[ex] || ex;
    const lvl = sets.find((s) => s.level)?.level;
    if (ex === 'pushup' && lvl && levelNames[lvl]) name = `${name} (${levelNames[lvl].toLowerCase()})`;
    const unit = ex === 'plank' ? 's' : '';
    parts.push(`${name} ${sets.map((s) => `${s.amount}${unit}`).join('/')}`);
  }
  const planned = day.session ? SESSIONS[day.session].items.reduce((n, i) => n + i.sets, 0) : 0;
  const done = Object.values(day.sets).reduce((n, s) => n + s.length, 0);
  const status = planned && done >= planned ? 'done' : 'partly done';
  return `${status}: ${head} ${sess}: ${parts.join(', ')}`;
}
