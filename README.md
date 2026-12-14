# Push-up Coach

A browser app that watches your push-ups through the camera, counts reps, and tells you whether each rep had good form. If it didn't, it tells you what to fix.

Everything runs on your device with [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker). No video is uploaded and there is no server. The MediaPipe runtime loads from jsDelivr and the pose model from Google's storage on first use.

## Use it

1. Open the site on your phone or laptop (it must be served over HTTPS for camera access; GitHub Pages is).
2. Put the phone about 2 m away, **side-on**, in landscape, so your whole body is in frame.
3. Press **Start with camera**, get into the top of a push-up and hold still for a second.
4. Do your reps. Each rep gets a verdict and a tip, on screen and by voice.
5. Press **Finish** for a summary with your most common mistake.

On a phone you can use "Add to Home Screen" to install it like an app.

## What it checks

| Check | How | Tip it gives |
|---|---|---|
| Hips sagging | shoulder–hip–ankle angle bends, hip below the line | Brace core, squeeze glutes |
| Hips too high | same angle, hip above the line | Lower hips into a straight plank |
| Depth | elbow angle at the bottom > ~95° | Go down to ~90° |
| Lockout | elbows not straightened at the top | Push all the way up |
| Knees bent | hip–knee–ankle angle | Keep legs straight |
| Head position | ear–shoulder–hip angle | Neutral neck |
| Tempo | descent faster than ~0.4 s | Control the way down |

Half reps (elbows barely bend) are not counted. **Strictness** (Easy / Normal / Strict) changes the thresholds; they live in `PRESETS` in `js/pushup.js`.

## Files

- `index.html`, `css/style.css`: UI
- `js/app.js`: camera, pose detection loop, drawing, feedback, summary and history
- `js/pushup.js`: form analysis and rep counting (pure logic, no DOM)
- `test/pushup.test.mjs`: tests on simulated skeletons, run with `node test/pushup.test.mjs`

## Run locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000 (localhost counts as secure, so the camera works).

## Limits

- Side view only. From the front, hip sag and depth can't be judged reliably.
- Poor light, baggy clothes, or a body cut off at the edges reduce accuracy.
- This is a training aid, not medical or professional advice.
