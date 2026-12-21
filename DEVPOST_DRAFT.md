# Devpost draft — Arbiter General Track (DO NOT SUBMIT without Aaron's yes)
**Title:** EchoMap — Your Phone Is a Bat
**Tagline:** Active sonar in the browser: chirp, listen, detect, track and map with a from-scratch DSP stack. No hardware, no ML, any phone.
**Team:** Aaron Qin (solo)
**Repo:** https://github.com/aquatichan/echomap · **Live:** https://aquatichan.github.io/echomap
**Video:** [Aaron records per DEMO_SCRIPT.md, 2:30]

## What it does
EchoMap plays an audible 4–10 kHz chirp (or a coded m-sequence / Zadoff-Chu waveform) from the
phone speaker, records the echoes, and turns them into distances with an FFT matched filter
written from scratch: `d = c·τ/2`, with latency cancelled by auto-calibrating on the direct
speaker→mic path. On top of that:
- **Detection:** cell-averaging CFAR with a drawn adaptive threshold and a signal-quality score.
- **Tracking:** Kalman range/range-rate tracker, ±2σ band, approach/retreat gestures.
- **Proof mode:** five seeded scenarios scored against ground truth, plus export/replay of any session.
- **Signal processing:** coherent multi-chirp integration (+12 dB at N=16), super-resolution
  below the 2.9 cm bandwidth limit, and coded waveforms that reject a second phone's pings.
- **Room views:** bat-vision sonar, an orientation-projected 3D echo view, floor plan, and acoustic SLAM-lite.
- **Experimental and estimates:** RT60 → room-volume range, material classification, and
  micro-motion, all labelled experimental with confidence shown.
- **Interaction:** two-phone bistatic mode, camera overlay with tap-to-measure, voice readout.

## How we built it
Zero-dependency vanilla JS and canvas, no build step, 14 small modules, **70 seeded deterministic tests**
(`node --test`). Every DSP, geometry and estimation function has a synthetic ground-truth test,
including failure cases: phase drift kills coherent gain, a forced wrong model order biases
super-resolution, the blank scenario must not map a room, and an empty scene must not trigger micro-motion.

## Results (honestly labelled)
- **SYNTHETIC:** 240/240 single-wall trials within 10 cm (p90 1.2 cm); 5×4 m floor plan within 0.3 m;
  CFAR ≈0.1 false alarms/frame; coherent gain 12.0 dB; SLAM 21 cm mean trajectory error vs 44 cm without.
- **LIVE:** the on-page tape-measure preflight (PASS/MARGINAL/FAIL) is the only live accuracy claim.
  [Aaron: paste your preflight report line here before submitting.]

## Challenges
- The direct speaker→mic path dwarfs echoes, and browser audio latency is unknown.
- Matched-filter cells are correlated, so textbook CFAR under-thresholds; we calibrated it on seeded noise.
- A reverb bump could inherit the wall's confidence, so the sweep now requires the reported peak itself to be strong.
- A floor plan fitted to a partial arc would be invented, so it requires ≥270° of rotation.

## What's next
Two-phone bistatic in real rooms, calibrated material signatures from measured surfaces, and an ESP32 node.

## Honest limits
Audible chirp, not ultrasonic. Phone speakers aren't beams: the 3D view is approximate. Material
and micro-motion are experimental and uncalibrated live. Not for navigation, health, or safety.

## AI disclosure
Fresh solo build Dec 18–20, 2026. AI-assisted (Muse; Claude Code) under Aaron's direction. See DISCLOSURE.md.
