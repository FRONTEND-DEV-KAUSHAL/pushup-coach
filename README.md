# Workout Coach

A browser app for a no-equipment home workout plan. It shows today's session, teaches each exercise with an animated demo, watches your form through the camera, counts reps, runs the rest timer, and logs your progress.

Everything runs on your device with [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker). No video is uploaded and there is no server. The MediaPipe runtime loads from jsDelivr and the pose model from Google's storage on first use. Your log is stored only in your browser.

## Credits

Exercise illustrations: Exercise data by [RepDB (repdb.co)](https://repdb.co), free tier, used in-app with attribution under the [RepDB free-tier licence](https://github.com/RepDB/exercise-dataset/blob/main/LICENSE-DATA.md). The images in `img/exercises/` are part of this app only; they are not licensed for reuse as a dataset. Pose tracking by Google MediaPipe.

## Weekly plan

| Day | Session |
|---|---|
| Monday, Thursday | **Upper body:** push-ups, pike push-ups, chair dips, Superman holds, plank |
| Tuesday, Friday | **Legs & core:** squats, lunges, glute bridges, leg raises, plank |
| Wed, Sat, Sun | Rest / walk |

- 3 sets of each exercise, 60 to 90 s rest between sets (set in Settings).
- **Push-ups:** pick a level (wall, incline, knee, full). Do a max test first; your sets are half of your max. Move up a level when 3 × 12 is easy.
- Targets go up about 1 rep per set each week (plank: 5 s), up to a ceiling. Edit `TARGETS` in `js/plan.js`.
- "Copy summary" gives a one-line text of the session to paste into a chat or reminder reply.

## Camera checks

Put the phone side-on to you, about 2 m away, in landscape, with your whole body in frame.

| Exercise | Counts | Flags |
|---|---|---|
| Push-ups (all levels) | elbow angle | hips sagging / too high, not deep enough, no lockout, bent knees, head dropping, too fast |
| Pike push-ups | elbow angle | hips dropping, bent knees, not deep enough, too fast |
| Chair dips | elbow angle | leaning away from the chair, not deep enough, too fast |
| Squats | knee angle | not deep enough, leaning too far forward, too fast |
| Lunges | front knee angle | not deep enough, leaning forward, too fast |
| Glute bridges | shoulder–hip–knee angle | hips not high enough, no squeeze at the top |
| Leg raises | shoulder–hip–ankle angle | legs not high enough, bent knees, lowering too fast |
| Plank | hold timer (only runs with good form) | hips sagging / too high |
| Superman holds | voice-guided timing (lift, hold 2 s, lower), no camera | |

Every exercise can also be logged by typing the number of reps or seconds.

## Files

- `index.html`, `css/style.css`: screens and styling
- `js/app.js`: screens, camera loop, drawing, voice, rest timer, history, settings
- `js/plan.js`: weekly plan, targets, progression, log, summary text
- `js/exercises.js`: exercise how-tos, camera rules and fault messages
- `js/motion.js`: generic rep and hold analyzers
- `js/pushup.js`: push-up analyzer with levels
- `js/demo.js`: exercise illustrations (crossfade between start and end) with stick-figure fallback
- `img/exercises/`: RepDB illustrations (see Credits)
- `test/`: tests on simulated skeletons; run `node test/pushup.test.mjs && node test/motion.test.mjs`

## Run locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000 (localhost counts as secure, so the camera works).

## Limits

- Side view only. From the front, depth and body line can't be judged reliably.
- Poor light, baggy clothes, or a body cut off at the edges reduce accuracy.
- Thresholds are tuned on simulated movement; real bodies may need adjusting.
- This is a training aid, not medical or professional advice. Stop if something hurts.
