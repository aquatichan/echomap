# Demo script (2:30; Tech 35 / Innovation 25 / Polish 25 / Presentation 15)

## Preflight (before recording, on the phone at https://aquatichan.github.io/echomap)
- Volume max, quiet room, flat wall 1–3 m away, tape measure on the floor.
- Type the tape distance and tap **Live chirp ×5 (preflight)**. You want PASS on screen; if MARGINAL/FAIL, move closer to a flatter wall.
- Tap **Live sweep** once: allow mic + motion (iOS). Check the "mic reported: echoCancellation=false…" line.
  Do one full slow turn and confirm points land in the 3D echo view.
- Walk toward the phone once: the track graph should say "track confirmed … range rate −0.x m/s" and "gesture: APPROACH".
- Fallback for any live shot that misbehaves: the SYNTHETIC version of the same view, clearly labelled.

## Script
0:00 **Hook: bat-vision.** Dark room. Tap Bat-vision, then Live sweep: green wavefronts, wall arcs flash, labels float.
     "No LiDAR, no hardware, no ML. Plain signal processing on any phone."
0:15 **3D echo view assembles.** Rotate slowly in place; columns build up around you, then it auto-rotates.
     (Backup: Synthetic room sweep → 5×4 m room, SYNTHETIC.)
0:40 **Live tape-measure PASS.** Tape on floor, tap Live chirp ×5: median + "PASS, tape error X cm".
     "That's the only live accuracy claim I make, and I measure it on camera."
1:00 **Tracker follows.** Live sweep running, someone walks toward the phone and back: raw dots + Kalman line with ±2σ band,
     "range rate −0.5 m/s · closing, contact in 3 s", gesture APPROACH then RETREAT.
1:20 **CFAR adapts.** Point at the CFAR panel: the yellow threshold rides the noise floor and the green detection shows its quality in dB.
     Lab → Run "No target": blank room, zero confirmed tracks, "maps a room: no".
1:40 **Floor plan + spectrogram.** Floor plan tab (Wall A–D, W × D; SLAM pose ring if live). Scroll to the spectrogram:
     chirp and echo, the same sweep shifted by τ = 2d/c.
1:55 **Proof panel / Lab.** Coherent ×16 (+12.0 dB, weak echo emerges), Super-resolution (2 cm pair, naive merges),
     Coded waveforms (second phone's ghost rejected). Terminal: `npm test` 70/70.
2:15 **Limits + next.** "Audible chirp, not ultrasonic. Phone speakers aren't beams, so the 3D view is approximate.
     Material and micro-motion are experimental. Next: two-phone bistatic in the wild." Close on bat-vision.
