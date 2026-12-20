# Demo script (2:30; Tech 35 / Innovation 25 / Polish 25 / Presentation 15)

## Preflight (do this BEFORE recording, Sat night or Sun morning — not Sun evening)
- Live mic needs a secure context: laptop `npm run demo` on localhost, or the
  published GitHub Pages URL on the phone. A `file://` page will not get mic access.
- Quiet room, volume max, flat wall 1–3 m away, tape measure already on the floor.
- Enter the tape distance in the page first, then tap Live chirp once off-camera: it fires 5 chirps, reports median + spread, computes tape error + PASS/MARGINAL/FAIL verdict, and offers a one-tap "Copy preflight report" — paste that in chat, no transcribing. It auto-calibrates on the direct speaker→mic peak
  (shows the latency it found, e.g. "auto-calibrated at 140 ms"), so no manual
  offset should be needed; nudge calibration only if all 3 reads are off the same way.
- If live reads are consistently wrong/no peaks on that device, switch device
  (laptop ↔ phone) during preflight — do not discover this on camera Sunday night.

## Script
0:00 Hook, dark room, phone in hand: "No LiDAR, no hardware, no ML — plain signal processing on any phone. Bats do it for free. Watch."
0:10 Synthetic sweep full-screen: polar map draws the 5×4 m room, error stats appear.
0:40 Whiteboard/overlay 20s: chirp 4→10 kHz, matched filter, peak = echo, d=c·τ/2.
1:00 LIVE: tape measure to wall (show number, type it into the page), tap Live chirp — show the echo-profile radar peak + waterfall stripe landing near the tape number, verdict on screen.
     If live misses on camera, keep it in — adjust calibration, retry once. Honesty > polish.
1:45 Terminal: npm test 18/18, then the 240-trial sweep result (synthetic, labeled).
2:05 Doppler button: moving target velocity + room reconstruction (5×4 m recovered).
2:20 Limits + next: device-dependent, not safety/navigation; ESP32 node next.
