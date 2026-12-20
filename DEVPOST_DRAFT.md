# Devpost draft — Arbiter General Track (DO NOT SUBMIT without Aaron's yes)
**Title:** EchoMap — Your Phone Is a Bat
**Tagline:** FMCW acoustic ranging in the browser: chirp, listen, and map the walls
around you with a from-scratch FFT matched filter. No LiDAR, no app install.
**Team:** Aaron Qin (solo)
**Repo:** [PUBLIC REPO URL after Aaron's publish yes]
**Video:** [Aaron records per DEMO_SCRIPT.md, 2–3 min]

## What it does
EchoMap emits a 4–10 kHz swept chirp from the phone speaker, records the echoes, and
cross-correlates the recording against the transmitted chirp with an FFT matched
filter written from scratch. Each correlation peak is an echo; its delay gives wall
distance via d = c·τ/2 with temperature-corrected speed of sound. A polar sweep maps
the room. A synthetic mode runs the identical detector on simulated echoes with known
ground truth so anyone can verify it without a quiet room.

## How we built it
Zero-dependency JavaScript: Hann-windowed chirp synthesis, iterative radix-2 FFT,
matched filtering, parabolic sub-sample peak interpolation, deterministic room
simulator. WebAudio for live capture (echo cancellation/noise suppression off).
12 tests; Doppler-by-ranging velocity tracking and room reconstruction; 240-trial synthetic sweep: 240/240 walls detected within 10 cm, p90 error
1.2 cm (simulated echoes — live accuracy is device-dependent and not claimed).

## Challenges
Speaker→mic direct-path bleed dwarfs wall echoes (minimum-range gate); browser audio
latency varies by device and is unknown a priori, so live mode auto-calibrates on the
direct-path correlation peak before measuring echoes relative to it; multipath creates ghost peaks
(separation + thresholding); audible chirps are annoying (short, swept, volume-aware).

## What's next
Orientation-fused
room reconstruction, ESP32 node version, ultrasonic band on hardware that supports it.

## Honest limits
Prototype. Synthetic-validated only. Not for navigation or safety.
