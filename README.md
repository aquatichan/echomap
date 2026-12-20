# EchoMap — your phone is a bat 🦇
**Arbiter Hacks V1, General Track. Solo entry, Aaron Qin. Built Dec 18–20, 2026.**

Bats measure the world with echoes. EchoMap does it with the speaker and microphone
already in your phone: it emits a 4–10 kHz frequency-swept chirp, records the room's
answer, and runs a from-scratch FFT matched filter to find each echo's delay.
Distance is physics, not ML: `d = c·τ/2`, with `c` corrected for air temperature.
Rotate slowly and successive chirps sweep a polar map of the walls around you.

## What's actually here
- `src/dsp.mjs` — Hann-windowed chirp synthesis, iterative radix-2 FFT (forward/inverse),
  FFT cross-correlation matched filter, peak picking with parabolic sub-sample
  interpolation, temperature-corrected speed of sound. Zero dependencies.
- `src/sim.mjs` — deterministic synthetic room (direct path + wall echoes with
  spreading loss + seeded noise) and rectangular-room ray geometry for ground truth.
- `index.html` — zero-build demo: synthetic 72-angle room sweep through the real
  detector, plus live mode (WebAudio chirp + mic capture, echo cancellation off, direct-path
  auto-calibration so unknown device audio latency cancels out).
- `src/track.mjs` — Doppler-by-ranging (repeated chirps → least-squares velocity,
  approaching/receding/stationary), polar-sweep room reconstruction, coherent
  multi-chirp correlation averaging.
- `test/` — 12 tests, `node --test`.

## Measured (synthetic only — read this before quoting numbers)
240 simulated single-wall trials (0.6–4.0 m, noise, 40 seeds): 240/240 detected
within 10 cm; p90 error 1.2 cm. These are simulated echoes with known ground truth,
**not** live-phone accuracy. Live accuracy depends on speaker/mic response, audio
latency (direct-path auto-calibration + manual offset), room multipath, and noise. EchoMap is a
prototype, not a navigation, accessibility, or safety device.

## Run it
```sh
npm test
npm run demo   # http://localhost:8000 — synthetic sweep needs no permissions;
               # live mode needs mic permission + volume up
```

## Why
LiDAR is a $500 sensor. A chirp is free. Acoustic ranging is how bats, dolphins, and
parking sensors see — EchoMap asks how far a browser, honest DSP, and a calibration
constant can get. Next: ESP32
ultrasonic-free node for through-door presence, orientation-fused room reconstruction.

AI disclosure: see DISCLOSURE.md.
