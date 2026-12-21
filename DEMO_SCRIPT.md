# Demo script (2:30; Tech 35 / Innovation 25 / Polish 25 / Presentation 15)

## Preflight (before recording)
- Open https://aquatichan.github.io/echomap on the phone (mic needs HTTPS). Volume max, quiet room.
- Flat wall 1–3 m away, with a tape measure on the floor. Type the tape distance into the page and tap
  **Live chirp ×5 (preflight)**. Note the verdict. PASS goes on camera; MARGINAL/FAIL, change spot or device first.
- Tap **Live sweep** once off-camera. On iOS, allow motion + mic. Rotate a full turn slowly (~20 s)
  and confirm points land on Radar / 3D room. If the gyro is denied, range, tracking and bat-vision still work live.
- Backup for any shot that fails live: the SIMULATED version of the same view (clearly labeled).

## Script
0:00 **Hook.** Dark room, phone in hand, tap **Bat-vision**, tap **Live sweep**. Green rings pulse out, wall arcs
     flash, distance labels float. "No LiDAR, no hardware, no ML. Plain signal processing on any phone."
0:15 **3D room assembles.** Close bat-vision, open the **3D room** tab and rotate slowly in place. Wall columns
     pile up around you; stop and let it auto-rotate. (If live is sparse, run **Synthetic room sweep**:
     a 5×4 m room builds, labeled SIMULATED.)
0:45 **Tape-measure verdict.** Point at the wall with the tape on the floor, tap **Live chirp ×5**: big median number,
     **PASS** plus the tape error on screen. "That's the only live accuracy claim I make, and I measure it on camera."
1:10 **Floor plan.** Open the **Floor plan** tab: Wall A–D distances, corners, width × depth.
     (Synthetic: 5.02 × 4.02 m vs truth 5 × 4.)
1:25 **Spectrogram.** Scroll to the spectrogram: the 4→10 kHz chirp and its echo, the same sweep shifted by τ = 2d/c.
     "Matched filter finds that shift. d = c·τ/2."
1:45 **Doppler walk.** Live sweep running, someone walks toward the phone (or the phone moves toward the wall):
     range-vs-time graph slopes down, "−0.4 m/s approaching · contact in 3.1 s". Synthetic button as backup.
2:05 **Proof panel.** Terminal `npm test` 33/33 (floor plan ±0.3 m, spectrogram, ring timing, noise refuses to
     fabricate), then the proof panel: synthetic stats labeled simulated-only.
2:12 **Optional 8 s:** Camera overlay: crosshair on the wall, live distance plus "surface guess: hard (experimental)".
2:20 **Limits.** Phone speaker isn't a beam, gyro drifts, accuracy is device-dependent; not a safety device.
     "Bats do it for free. So can your phone."
