# EchoMap — your phone is a bat
**Arbiter Hacks V1, General Track. Solo entry, Aaron Qin. Built Dec 18–20, 2026.**
Live: https://aquatichan.github.io/echomap · Code: https://github.com/aquatichan/echomap

Bats measure the world with echoes. EchoMap does it with the speaker and microphone
already in your phone. It emits a 4–10 kHz frequency-swept chirp, records the room's
answer, and runs a from-scratch FFT matched filter to find each echo's delay.
Distance comes from physics, not ML: `d = c·τ/2`, with `c` corrected for air temperature.
Rotate slowly and the gyro-tagged chirps build a 3D room and a floor plan.

No hardware, no ML, no install, zero dependencies. Judges can run it on their own phone.

## What you can do on the page
| Mode | What it shows |
|---|---|
| **Live sweep** | Chirps every 0.5 s while you rotate. Each confident read is pinned at its gyro heading. Feeds the radar, **3D room** (orbit/pinch), **floor plan** (Wall A–D, corners, width × depth), the range-vs-time graph (velocity, "contact in X s"), spectrogram, and echo profile. |
| **Bat-vision** | Full-screen night-vision sonar. A wavefront ring expands at c (slowed ×60, as stated on screen), wall arcs flash when the echo returns, and distance labels mark the detected peaks. Runs on live chirps, or as a SIMULATED replay. |
| **Live chirp ×5 (preflight)** | 5 chirps, median read, tape-measure error, PASS/MARGINAL/FAIL verdict, one-tap copy report. This is the only live-accuracy claim EchoMap makes. |
| **Camera overlay** | Rear camera full-screen with a crosshair; the live distance and surface guess are pinned under it. |
| **Experimental line** (under the big number) | Surface guess (hard / soft / mixed / opening) from the echo's high-vs-low band ratio, with confidence shown, labeled EXPERIMENTAL. Reverb RT60 (Schroeder, T20) → Sabine room-volume *range* with the assumptions stated, labeled ESTIMATE. Optional voice readout ("Wall, 2.0 meters"). |
| **Synthetic room sweep / moving target** | The same detector on simulated echoes with known ground truth, labeled SIMULATED. |

## How it works
```
 speaker ── chirp 4→10 kHz, 50 ms, Hann ──► room ──► mic (echoCancellation/NS/AGC off)
                                                        │ continuous ring buffer
                                                        ▼
            matched filter: IFFT( FFT(rec) · conj(FFT(chirp)) )   ← radix-2 FFT, from scratch
                                                        │
                 strongest peak = direct speaker→mic path  → cancels unknown audio latency
                 next peaks      = echoes, τ = lag − direct lag, d = c·τ/2
                                                        │
                 confidence gate: echo peak ≥10× noise floor, else "uncertain" (no number)
                                                        │
      ┌──────────────┬──────────────┬───────────────┬──────────────┬───────────────┐
   profile +      gyro heading →   rotated-rect fit  range vs time   spectrogram
   waterfall      sweep points     → Wall A–D,      → least-squares  (direct vs echo
                  → 3D room        corners, W × D    velocity, ETA    sweeps)
```
**Matched filter math.** For transmitted chirp `s(t)` and recording `r(t)`, the
cross-correlation `R(τ) = Σ r(t)·s(t−τ)` peaks wherever a delayed copy of `s` is present.
Computing it in the frequency domain (`R = IFFT(FFT(r)·FFT(s)*)`) is O(N log N). A
4→10 kHz sweep compresses to a pulse about 1/6 kHz ≈ 0.17 ms wide, or about 3 cm of range.
Parabolic interpolation gives sub-sample peak positions.

**Files**
- `src/dsp.mjs`: chirp, FFT, matched filter, peak picking, direct-path auto-calibration, 5-chirp median, echo profile + confidence gate, preflight report.
- `src/scene.mjs`: gyro heading (iOS/Android), wrap-safe sweep binning, rotated-rectangle floor-plan fit, corner detection, 3D orbit projection, bat-vision wavefront timing, spectrogram, contact ETA, continuous-stream chirp onsets.
- `src/acoustics.mjs`: band-split matched filter for the material guess, Schroeder RT60 with noise-floor subtraction, Sabine volume range.
- `src/track.mjs`: Doppler-by-ranging velocity, room reconstruction, coherent averaging.
- `src/sim.mjs`: deterministic synthetic room (direct + echoes + spreading loss + noise).
- `index.html`: the whole app. Canvas only, no build step.
- `test/`: **33 tests**, `node --test`.

## Honesty: synthetic vs live
- **Synthetic** (labeled SIMULATED in the UI): 240 single-wall trials (0.6–4.0 m, noise,
  40 seeds), 240/240 within 10 cm, p90 error 1.2 cm. Floor-plan fit recovers a 5×4 m room
  within 0.3 m, including when the room is rotated 25° and the phone is off-centre.
  These are simulated echoes with known ground truth, **not** phone accuracy.
- **Live** (labeled LIVE): accuracy depends on the speaker/mic, room multipath, and noise.
  The only live number we stand behind is the on-page preflight verdict against a tape
  measure. Every live read must pass the confidence gate, or the page shows *uncertain*.
- **Live 3D / floor plan are experimental.** A phone speaker is not a narrow beam, so the
  nearest echo is not always in the direction the phone points. Points sit at the gyro
  heading, which is drift-prone and only an approximation when the phone is upright.
- **Material guess and room volume are experimental.** The material guess is validated only against a
  synthetic low-passed echo (2-pole, 2.5 kHz) vs a flat one. The volume is a range spanning more than 10×,
  because absorption is unknown. Neither is asserted as fact in the UI.
- Live sweep points and the floor plan require a confident echo. The floor plan also needs ≥270° of
  rotation, so a partial arc is never turned into a rectangle.
- Prototype. Not a navigation, accessibility, medical, or safety device.

## Run it
```sh
npm test       # 33/33
npm run demo   # http://localhost:8000. Synthetic modes need no permissions.
```
Live modes need a secure context (localhost or GitHub Pages), mic permission, and the
volume up. On iOS the gyro permission is requested when you tap Live sweep.

## Why
LiDAR is a $500 sensor; a chirp costs nothing. Acoustic ranging is how bats, dolphins, and
parking sensors see. EchoMap asks how far a browser, honest DSP, and a calibration
constant can get.

AI disclosure: see DISCLOSURE.md.
