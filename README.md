# EchoMap — your phone is a bat
**Survivor-side acoustic void mapping. HOUND finds you; EchoMap helps you not need finding.**

**Arbiter Hacks V1, General Track. Solo entry, Aaron Qin. Built Dec 18–20, 2026.**
Live: https://aquatichan.github.io/echomap · Code: https://github.com/aquatichan/echomap

HOUND-class systems are responder-side: hardware brought *to* the rubble. EchoMap is
survivor-side: the phone already in your pocket when the building comes down. Trapped, dark, no
signal: it chirps, listens, and maps the space around you. Wall here, opening there, movement
nearby. No hardware, no network, no ML download. Physics in a browser tab: `d = c·τ/2`.

**Try it:** open the live link on a phone (Safari/Chrome, not an in-app browser), volume max,
stand 1.5–2 m from a flat wall, tap **Find the void**, and turn slowly in a full circle.
The readout says **LOCKED** when it's steady. The void card points to the opening.

Honest scope: the chirp is **audible** (4–10 kHz). Range is meters, not tens of meters. It's a
prototype, not rescue-validated, and not a safety device. Every number on screen is labelled
**LIVE**, **RECORDED** or **SYNTHETIC**. **82 seeded tests**, and the blank-room scenario maps nothing.

## Feature table
| Feature | Status | Evidence |
|---|---|---|
| Live ranging: 5-chirp median + tape-measure PASS/MARGINAL/FAIL | LIVE | Your own preflight verdict is the only live accuracy claim |
| Direct-path auto-calibration (unknown audio latency cancels) | LIVE | test: 150 ms latency |
| CA-CFAR adaptive detection + signal quality | LIVE + SYNTHETIC | tests: 0/1/2 targets, rising floor, strong direct path; ≈0.1 FA/frame measured |
| Kalman range/range-rate tracker + approach/retreat gestures | LIVE + SYNTHETIC | tests: approach/retreat, occlusion, outlier, track loss, 60 s false-trigger |
| Replayable proof mode (5 seeded scenarios, export/replay) | SYNTHETIC / RECORDED | blank scenario never confirms a track or maps a room |
| Coherent multi-chirp integration | SYNTHETIC | measured +12.0 dB at N=16 (ideal 12.0); collapses under phase drift (tested) |
| Bat-vision sonar view | LIVE / SYNTHETIC replay | ring timing at c tested; slow-motion ×60 stated |
| 3D echo view (orientation-projected, approximate) + floor plan | LIVE (approximate) / SYNTHETIC | 5×4 m room within 0.3 m (also rotated 25°); needs ≥270° of rotation |
| Spectrogram (direct vs echo sweeps) | LIVE / SYNTHETIC | test: two distinct sweeps |
| Super-resolution (parametric NLS, model order) | SYNTHETIC | resolves 2 cm pairs below ΔR ≈ 2.9 cm; failure cases tested |
| Coded waveforms (m-sequence, Zadoff-Chu) | LIVE-ready + SYNTHETIC | PSL measured; rejects a second phone's ping, chirp doesn't |
| Material classification | EXPERIMENTAL, live uncalibrated | 4×4 confusion matrix on held-out synthetic signatures |
| RT60 + Sabine room-volume range | ESTIMATE | RT60 within 15% on synthetic reverb; explicit fit-failure states |
| Micro-motion (periodic, slow-time phase) | EXPERIMENTAL | 4 mm @ 0.25 Hz recovered; empty scene never fires. No health claims |
| Acoustic SLAM-lite (particle filter + loop closure) | SYNTHETIC; live approximate | 21 cm mean trajectory error vs 44 cm without; loop closure within 1° |
| Bistatic two-phone mode | SYNTHETIC + live TX/RX | 123 ms clock offset cancels; 400 ppm drift estimated |
| Camera overlay (tap-to-measure) + voice readout | LIVE | — |

## The math
**Matched filter.** For transmitted chirp `s(t)` and recording `r(t)`, `R(τ) = Σ r(t)·s(t−τ)`
peaks where a delayed copy of `s` is present. EchoMap computes it as `IFFT(FFT(r)·conj(FFT(s)))`
with a hand-written radix-2 FFT. Zeroing the negative frequencies gives the complex (analytic)
output: `|z|` is the envelope used by CFAR, and `arg z` is the carrier phase used for coherent
integration and micro-motion. The strongest peak is the direct speaker→mic path. Echoes are
measured relative to it, so unknown device latency cancels.

**Resolution vs precision.** With bandwidth B = 6 kHz, two reflectors are separable down to
ΔR ≈ c/2B ≈ 2.9 cm. That is resolution. Single-target precision (sub-cm on synthetic echoes)
is a different quantity. Reflectors 15–20 cm apart need no super-resolution. The Lab
demonstrates NLS below 2.9 cm and shows where it breaks.

**CFAR.** For each range cell, noise = mean power of 48 training cells beyond 10 guard
cells on each side, and threshold = `α·noise` with `α = N(Pfa^(−1/N) − 1)`. Matched-filter cells are
correlated, so the nominal Pfa of 1e-6 measures ≈0.1 false alarms per frame on seeded noise.
The UI reports the measured figure.

**Kalman.** State `[range, range rate]`, constant-velocity model, process noise
`q·[[dt³/3, dt²/2],[dt²/2, dt]]`, and a 3σ innovation gate. A track is confirmed after 2 hits and LOST
after 4 misses; it never coasts indefinitely. "Range rate" means range change between chirps,
not an acoustic Doppler shift.

**SLAM-lite.** The first full rotation gives a rectangle map. A seeded particle filter over
`(x, y, gyro bias)` weights each particle by `N(z − raycast(pose, map); σ) + outlier`. Loop
closure aligns the range-vs-heading curve when the phone returns home, which measures
accumulated gyro drift directly.

## Architecture
```
 speaker ── chirp / m-seq / ZC (4–10 kHz, audible) ──► room ──► mic (EC/NS/AGC off, settings shown)
                                                                   │ ring buffer, onsets every 0.5 s
            analytic matched filter (from-scratch FFT) ◄───────────┘
                 │ direct-path peak = latency reference
     ┌───────────┼───────────────┬──────────────┬───────────────┬────────────────┐
  CA-CFAR    echo profile     slow-time phase   Schroeder EDC   band features   gyro heading
  detections + confidence     (micro-motion)    → RT60/Sabine   → material      │
     │          gate                                                            ▼
  Kalman ─► gestures      3D echo view · floor plan · particle-filter SLAM · bat-vision
     │
  proof mode: seeded scenarios → stats table → export JSON → replay (RECORDED)
```
`src/dsp.mjs` core DSP · `src/detect.mjs` analytic MF, CFAR, coherent integration ·
`src/tracker.mjs` Kalman + gestures · `src/proof.mjs` scenarios/export/replay ·
`src/superres.mjs` NLS · `src/codes.mjs` m-seq/ZC · `src/acoustics.mjs` material, RT60 ·
`src/micromotion.mjs` · `src/slam.mjs` · `src/bistatic.mjs` · `src/scene.mjs` geometry, 3D,
bat-vision, spectrogram · `src/track.mjs` · `src/sim.mjs` · `src/lab-ui.mjs` · `index.html`.

## Engine: signal chain and real-device hardening

```
speaker: Hann chirp 4-10 kHz, 50 ms (audible)
   -> room -> mic (getUserMedia, EC/NS/AGC requested OFF; granted settings read back)
   -> chirp onsets (continuous mode) / fixed 350 ms slots (preflight)
   -> FFT matched filter -> direct-path calibration (cancels unknown audio latency)
   -> clipping check on the direct path
   -> echo profile + confidence gate (peak >= 10x noise floor)
   -> nearest PROMINENT peak (1.5x above the 6-25 cm in front of it; >= 50% of strongest)
      skips the phone's own ringing; in dense clutter falls back to a CLUTTERED reading
   -> blind zone: only if nothing measurable past 0.3 m -> "< 0.3 m", no number
   -> CA-CFAR + Kalman tracker (live)   |   5-chirp robust summary (preflight)
   -> d = c(T) * tau / 2, c from the temperature field
```

| Guard | What it prevents | Regression test |
| --- | --- | --- |
| Preflight uses the sweep's nearest-strong-peak rule | reverb collapse (old rule read 0.50-1.14 m on a 2.20 m wall) | `robust.test.mjs` heavy-reverb scene |
| Quality-weighted median + MAD outlier rejection, effective N, rejects named in the report | garbage chirps sinking the median | `robust.test.mjs` 2 garbage + 3 good |
| Direct-path clipping -> DEGRADED + "volume down" | trusting a saturated calibration peak | `robust.test.mjs` clipped direct path |
| Granted EC/NS/AGC read back; amber warning if any is still on | silently trusting requested settings | `robust.test.mjs` settings check |
| Temperature field feeds c(T) everywhere; preflight shows the correction | ~0.17 %/°C range bias | `robust.test.mjs` 30 °C vs 10 °C |
| Blind zone < 0.3 m -> "< 0.3 m" | fake 0.30 m reading with the phone touching a wall | `scene.test.mjs` touching-wall test |
| Prominence + clutter fallback | "TOO CLOSE" at every distance on a ringing phone; "< 0.3 m" forever among rubble/trees/furniture | `scene.test.mjs` ringing-phone and dense-clutter tests |

**Measured vs synthetic.** Every number in the tests is synthetic, seeded ground truth. In
headless Chrome with a fake mic file (an echo at 1.80 m plus reverb), live mode and preflight
both read 1.80 m confident and preflight PASSes against a 1.80 m tape. Measured on a real
phone: only what the preflight report you generate says. No other accuracy claim is made.

**Known limits.** Blind zone under ~0.3 m. The phone speaker is not a beam, so bearing comes
from the gyro and each map point is smeared across a wide angle. Gyro heading drifts over a
sweep (SLAM-lite corrects some of this in synthetic tests only). If the browser keeps AGC on,
reads may pump; use the 5-chirp preflight median. A structured interferer can pass the gate.

## Signals panels: the detail behind the one-line notes

- **Movement:** dots are raw CFAR ranges; the line is the Kalman-filtered range with a ±2σ band. "Range rate" is the change in range per second across successive chirps, not an acoustic Doppler shift. Approach and retreat gestures fire once per motion.
- **Echo strength:** cell-averaging CFAR. The amber threshold follows the local noise floor (guard 10 + 48 training cells, nominal Pfa 1e-6; measured ≈0.1 false alarms per frame on seeded noise, because matched-filter cells are correlated). Green marks detections, labeled with signal quality Q (peak / local background).
- **Sound picture:** spectrogram from 0 to 12 kHz against time after the direct arrival. The chirp sweeps 4→10 kHz in 50 ms; its echo is the same sweep shifted right by τ = 2d/c. The cyan line is the direct path.
- **Echo vs distance:** matched-filter correlation magnitude against distance. The cyan bar at 0 m is the direct speaker→mic path, used as the latency reference. If no peak stands above the noise floor, EchoMap says *uncertain* instead of inventing a number. Below it is a range waterfall, one row per chirp.

## Honesty
- **Synthetic numbers** come from simulated echoes with known ground truth. They show the
  algorithms are correct, not how well a given phone performs.
- **Live accuracy** depends on the speaker/mic, multipath and noise. The only live accuracy
  claim is the on-page tape-measure preflight.
- **Approximate by design.** Phone speakers aren't a beam and gyro heading drifts, so the 3D
  view is an orientation-projected visualization. SLAM assumes a rectangular room. The
  bistatic wall distance assumes the wall is parallel to the A–B baseline.
- **Experimental features.** Material and micro-motion are always shown with confidence and
  are never asserted. Material is uncalibrated on real surfaces. Micro-motion makes no health claims.
- **Known limit.** A strong structured interferer, such as another device playing a similar
  sweep, can pass the confidence gate. Coded waveforms reduce this; they don't eliminate it.
- **Blind zone under ~0.3 m.** Closer echoes merge with the direct speaker→mic sound and the
  phone's own ringing. If nothing is measurable past 0.3 m the app shows "< 0.3 m" instead of a
  number; it never reports a reading at the 0.30 m search edge (seeded test). Close clutter never
  blocks the reading: in dense surroundings it reports the nearest measurable echo past 0.45 m,
  labelled cluttered/approximate.
- The chirp is audible. Nothing here is ultrasonic or silent.
- Prototype. Not a navigation, medical, health, accessibility, or safety device.

## Run it
```sh
npm test       # 85/85
npm run demo   # http://localhost:8000. Synthetic modes and the Lab need no permissions.
```
Live modes need HTTPS (GitHub Pages) or localhost, mic permission, and the volume up. On iOS the
motion permission is requested when you tap Live sweep. **Two-phone mode:** phone A taps
"Bistatic transmit", phone B opens `…/#bistatic` and taps "Bistatic receive". Enter the tape-measured
A–B distance on B. The excess path is clock-free. The full two-way distance protocol and drift
correction are implemented and tested in `src/bistatic.mjs`; the live UI uses the tape distance.

AI disclosure: see DISCLOSURE.md.
