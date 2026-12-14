// Exercise catalogue: how-to text, camera rules and fault messages.
import { angleDeg, sameSide, seen, fromVertical, fromHorizontal } from './motion.js';

const common = {
  tempoOut: { title: 'Too fast', tip: 'Control the movement. Take about 1 to 2 seconds each way.', say: 'Slow down.' },
  tempoBack: { title: 'Too fast on the way back', tip: 'Return slowly and under control, about 2 seconds.', say: 'Slower on the way back.' },
  pause: { title: 'No pause at the top', tip: 'Hold the top position for a second before lowering.', say: 'Pause at the top.' },
};

export const PUSHUP_LEVELS = {
  wall:    { name: 'Wall push-up',    short: 'Wall',    how: 'Stand an arm\'s length from a wall, hands on the wall at shoulder height.' },
  incline: { name: 'Incline push-up', short: 'Incline', how: 'Hands on a sturdy table, bench or bed edge. Lower surface = harder.' },
  knee:    { name: 'Knee push-up',    short: 'Knee',    how: 'Like a full push-up but resting on your knees. Keep knees, hips and shoulders in a line.' },
  full:    { name: 'Full push-up',    short: 'Full',    how: 'On your hands and toes, body in one straight line.' },
};

export const EXERCISES = {
  pushup: {
    name: 'Push-ups', unit: 'reps', kind: 'pushup', camera: true, demo: 'pushup',
    steps: [
      'Hands slightly wider than shoulders, fingers forward.',
      'Body in one straight line: squeeze your stomach and glutes.',
      'Lower your chest for about 2 seconds, elbows angled back about 45°.',
      'Go down until elbows reach about 90° (chest close to the floor, table or wall).',
      'Push the floor away until your arms are straight. Breathe out as you push.',
    ],
    mistakes: ['Hips sagging or sticking up', 'Half reps (not going low enough)', 'Elbows flared straight out to the sides', 'Head dropping'],
    cameraTip: 'Side view, phone in landscape about 2 m away, whole body in frame.',
  },
  pike: {
    name: 'Pike push-ups', unit: 'reps', kind: 'reps', camera: true, demo: 'pike',
    steps: [
      'Start in a push-up position, then walk your feet in and push your hips up into an upside-down V.',
      'Hands shoulder-width apart, legs as straight as you can.',
      'Bend your elbows and lower the top of your head toward the floor between your hands.',
      'Push back up until your arms are straight. Keep the hips high the whole time.',
    ],
    mistakes: ['Hips dropping into a normal push-up', 'Not lowering far enough', 'Rushing'],
    cameraTip: 'Side view, whole body in frame.',
    needed: ['shoulder', 'elbow', 'wrist', 'hip', 'ankle'],
    rest: 160, target: 100,
    measure: (P) => ({
      primary: angleDeg(P.shoulder, P.elbow, P.wrist),
      hip: angleDeg(P.shoulder, P.hip, P.ankle),
      knee: seen(P.knee) ? angleDeg(P.hip, P.knee, P.ankle) : null,
    }),
    position: (P, Q, v) => (v.hip > 150 || P.hip.y > P.shoulder.y ? 'Get into a pike: hips high, body like an upside-down V.' : null),
    faults: [
      { id: 'hipsDrop', when: (c) => c.max.hip > 145, live: (v) => v.hip > 145 },
      { id: 'knees', when: (c) => c.min.knee != null && c.min.knee < 145, live: (v) => v.knee != null && v.knee < 145 },
    ],
    tempo: { outMs: 450 },
    text: {
      depth: { title: 'Not deep enough', tip: 'Lower until your head nearly touches the floor, elbows at about 90°.', say: 'Go lower.' },
      hipsDrop: { title: 'Hips dropping', tip: 'Keep your hips high in the V shape. Walk your feet closer to your hands.', say: 'Hips up.' },
      knees: { title: 'Knees bent', tip: 'Straighten your legs. If that is hard, walk your feet a little further back.', say: 'Straighten your legs.' },
    },
  },
  dips: {
    name: 'Chair dips', unit: 'reps', kind: 'reps', camera: true, demo: 'dips',
    steps: [
      'Sit on the edge of a sturdy chair (against a wall so it can\'t slide). Hands next to your hips, fingers forward.',
      'Slide your bottom off the chair, arms straight, feet on the floor, knees bent at 90°.',
      'Bend your elbows straight back and lower yourself until your upper arms are about level with the floor.',
      'Push back up until your arms are straight. Keep your back close to the chair.',
    ],
    mistakes: ['Going too deep (hurts the shoulders)', 'Leaning forward away from the chair', 'Shrugging the shoulders up to the ears'],
    cameraTip: 'Side view of you and the chair, from head to feet.',
    needed: ['shoulder', 'elbow', 'wrist', 'hip'],
    rest: 155, target: 98,
    measure: (P) => ({
      primary: angleDeg(P.shoulder, P.elbow, P.wrist),
      lean: fromVertical(P.hip, P.shoulder),
    }),
    position: (P, Q, v) => (v.lean > 45 || P.wrist.y < P.shoulder.y ? 'Get into position: hands on the chair edge behind you, arms straight, body upright.' : null),
    faults: [{ id: 'lean', when: (c) => c.max.lean > 35, live: (v) => v.lean > 35 }],
    tempo: { outMs: 500 },
    text: {
      depth: { title: 'Not deep enough', tip: 'Lower until your elbows are bent to about 90°. Not deeper.', say: 'A bit lower.' },
      lean: { title: 'Leaning forward', tip: 'Keep your back close to the chair and your chest up.', say: 'Stay close to the chair.' },
    },
  },
  superman: {
    name: 'Superman holds', unit: 'reps', kind: 'guided', camera: false, demo: 'superman',
    rhythm: [['Lift', 1000], ['Hold', 2000], ['Lower', 1000], ['', 1000]],
    steps: [
      'Lie face down, arms stretched out in front, legs straight.',
      'Lift your arms, chest and legs off the floor at the same time. Look at the floor, not up.',
      'Squeeze your back and glutes and hold for 2 seconds.',
      'Lower slowly. That is one rep. The app gives you the timing by voice.',
    ],
    mistakes: ['Jerking up fast', 'Cranking the neck up', 'No pause at the top'],
    cameraTip: 'No camera needed. Follow the voice: lift, hold, lower.',
  },
  plank: {
    name: 'Plank', unit: 'sec', kind: 'hold', camera: true, demo: 'plank',
    steps: [
      'Forearms on the floor, elbows under your shoulders.',
      'Legs straight back, on your toes.',
      'Squeeze stomach and glutes so your body is one straight line from head to heels.',
      'Breathe normally and hold. The timer only runs while your form is good.',
    ],
    mistakes: ['Hips sagging', 'Hips too high', 'Holding your breath'],
    cameraTip: 'Side view, whole body in frame. Or use the plain timer.',
    needed: ['shoulder', 'elbow', 'hip', 'ankle'],
    measure: (P) => ({
      hip: angleDeg(P.shoulder, P.hip, P.ankle),
      dir: sameSide(P.shoulder, P.ankle, P.hip, P.elbow) ? 1 : -1,
      tilt: fromHorizontal(P.shoulder, P.ankle),
    }),
    position: (P, Q, v) => (v.tilt > 35 ? 'Get into a plank: forearms down, body straight, side-on to the camera.' : null),
    faults: [
      { id: 'sag', live: (v) => v.hip < 162 && v.dir > 0 },
      { id: 'pike', live: (v) => v.hip < 162 && v.dir <= 0 },
    ],
    text: {
      sag: { title: 'Hips sagging', tip: 'Squeeze your stomach and glutes to lift the hips into a straight line.', say: 'Hips up a little.' },
      pike: { title: 'Hips too high', tip: 'Lower your hips until your body is straight.', say: 'Hips down a little.' },
    },
  },
  squat: {
    name: 'Squats', unit: 'reps', kind: 'reps', camera: true, demo: 'squat',
    steps: [
      'Feet shoulder-width apart, toes slightly out.',
      'Push your hips back and bend your knees like sitting on a chair. Arms forward for balance.',
      'Go down until your thighs are about parallel to the floor. Heels stay down.',
      'Stand back up by pushing through your whole foot. Squeeze glutes at the top.',
    ],
    mistakes: ['Not going low enough', 'Chest falling forward', 'Heels lifting', 'Knees caving inward'],
    cameraTip: 'Side view, whole body in frame.',
    needed: ['shoulder', 'hip', 'knee', 'ankle'],
    rest: 165, target: 100,
    measure: (P) => ({
      primary: angleDeg(P.hip, P.knee, P.ankle),
      lean: fromVertical(P.hip, P.shoulder),
    }),
    position: (P) => (P.hip.y > P.knee.y || P.knee.y > P.ankle.y ? 'Stand side-on to the camera, feet shoulder-width apart.' : null),
    faults: [{ id: 'lean', when: (c) => c.max.lean > 50, live: (v) => v.lean > 50 }],
    tempo: { outMs: 600 },
    text: {
      depth: { title: 'Not deep enough', tip: 'Sit lower, until your thighs are about parallel to the floor.', say: 'Go lower.' },
      lean: { title: 'Leaning too far forward', tip: 'Keep your chest up and sit back with your hips.', say: 'Chest up.' },
    },
  },
  lunge: {
    name: 'Lunges', unit: 'reps', perLeg: true, kind: 'reps', camera: true, demo: 'lunge',
    steps: [
      'Stand tall, then take a big step forward with one leg.',
      'Lower straight down until both knees are bent to about 90°. Back knee just above the floor.',
      'Front knee stays over the ankle, torso upright.',
      'Push through the front heel to step back. Alternate legs. Count each leg.',
    ],
    mistakes: ['Leaning forward', 'Step too short (front knee goes far past the toes)', 'Not going low enough'],
    cameraTip: 'Side view, whole body in frame. Step toward or away from the side the camera sees.',
    needed: ['shoulder', 'hip', 'knee', 'ankle'],
    rest: 165, target: 108,
    measure: (P, Q) => {
      const a = angleDeg(P.hip, P.knee, P.ankle);
      const b = Q.hip.v > 0.3 && Q.knee.v > 0.3 && Q.ankle.v > 0.3 ? angleDeg(Q.hip, Q.knee, Q.ankle) : a;
      return { primary: Math.min(a, b), lean: fromVertical(P.hip, P.shoulder) };
    },
    position: (P) => (P.hip.y > P.knee.y ? 'Stand tall, side-on to the camera.' : null),
    faults: [{ id: 'lean', when: (c) => c.max.lean > 25, live: (v) => v.lean > 25 }],
    tempo: { outMs: 500 },
    text: {
      depth: { title: 'Not deep enough', tip: 'Lower until both knees are bent to about 90°.', say: 'Go lower.' },
      lean: { title: 'Leaning forward', tip: 'Keep your torso upright, shoulders over hips.', say: 'Stay upright.' },
    },
  },
  bridge: {
    name: 'Glute bridges', unit: 'reps', kind: 'reps', camera: true, demo: 'bridge',
    steps: [
      'Lie on your back, knees bent, feet flat and hip-width apart, arms by your sides.',
      'Push through your heels and lift your hips until knees, hips and shoulders form a straight line.',
      'Squeeze your glutes hard and hold for a second at the top.',
      'Lower slowly back down.',
    ],
    mistakes: ['Not lifting high enough', 'Arching the lower back instead of using the glutes', 'No pause at the top'],
    cameraTip: 'Side view, phone at floor level, whole body in frame.',
    needed: ['shoulder', 'hip', 'knee'],
    rest: 145, target: 165,
    measure: (P) => ({
      primary: angleDeg(P.shoulder, P.hip, P.knee),
      kneeA: seen(P.ankle) ? angleDeg(P.hip, P.knee, P.ankle) : null,
      flat: fromHorizontal(P.shoulder, P.hip),
    }),
    position: (P, Q, v) => (v.flat > 45 || (v.kneeA != null && v.kneeA > 140) ? 'Lie on your back, knees bent, feet flat, side-on to the camera.' : null),
    tempo: { topMs: 500 },
    text: {
      depth: { title: 'Hips not high enough', tip: 'Push through your heels and lift until knees, hips and shoulders are in a straight line.', say: 'Hips higher.' },
      pause: { title: 'No squeeze at the top', tip: 'Squeeze your glutes and hold the top for a second.', say: 'Squeeze at the top.' },
    },
  },
  legraise: {
    name: 'Leg raises', unit: 'reps', kind: 'reps', camera: true, demo: 'legraise',
    steps: [
      'Lie on your back, legs straight, hands flat under your hips.',
      'Press your lower back into the floor.',
      'Keeping legs straight, lift them until they point at the ceiling.',
      'Lower them slowly (2 seconds) until just above the floor. Don\'t let them drop.',
    ],
    mistakes: ['Lower back arching off the floor', 'Bending the knees a lot', 'Dropping the legs fast'],
    cameraTip: 'Side view, phone at floor level, whole body in frame.',
    needed: ['shoulder', 'hip', 'knee', 'ankle'],
    rest: 165, target: 110,
    measure: (P) => ({
      primary: angleDeg(P.shoulder, P.hip, P.ankle),
      knee: angleDeg(P.hip, P.knee, P.ankle),
      flat: fromHorizontal(P.shoulder, P.hip),
    }),
    position: (P, Q, v) => (v.flat > 30 ? 'Lie on your back, legs straight, side-on to the camera.' : null),
    faults: [{ id: 'knees', when: (c) => c.min.knee < 140, live: (v) => v.knee < 140 }],
    tempo: { backMs: 600 },
    text: {
      depth: { title: 'Legs not high enough', tip: 'Lift your legs until they point at the ceiling.', say: 'Legs higher.' },
      knees: { title: 'Knees bending', tip: 'Keep your legs straight. A tiny bend is fine.', say: 'Straight legs.' },
      tempoBack: { title: 'Lowering too fast', tip: 'Lower your legs slowly, about 2 seconds, lower back pressed down.', say: 'Lower slowly.' },
    },
  },
};

/** Message for a fault id on an exercise. */
export function faultText(exId, id) {
  const ex = EXERCISES[exId];
  return (ex && ex.text && ex.text[id]) || common[id] || { title: id, tip: '', say: '' };
}
