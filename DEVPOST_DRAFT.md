# Devpost draft — Arbiter General Track (DO NOT SUBMIT without Aaron's yes)
**Title:** EchoMap — Your Phone Is a Bat
**Tagline:** Survivor-side acoustic void mapping. HOUND finds you; EchoMap helps you not need finding.
**Team:** Aaron Qin (solo)
**Repo:** https://github.com/aquatichan/echomap · **Live:** https://aquatichan.github.io/echomap
**Video:** [Aaron records per DEMO_SCRIPT.md, 2:30]

## Judges: try it in 60 seconds
Open the live link on your phone (Safari or Chrome, not an in-app browser). Volume max. Stand
1.5–2 m from a flat wall and tap **Find the void**; allow the mic (and motion on iPhone). Wait for
**LOCKED**, then turn slowly in a full circle. No mic? Tap **Try synthetic room**.

## Inspiration
Responder-side systems like HOUND bring hardware to the rubble. The person under it already has a
phone: a speaker, a microphone and a gyro. EchoMap asks what that phone can tell you about the
space you're trapped in, with no network and nothing to download.

## What it does
The phone plays an audible 4–10 kHz chirp, records the echoes, and turns them into distances with an
FFT matched filter written from scratch: `d = c·τ/2`, with unknown audio latency cancelled by
auto-calibrating on the direct speaker→mic path.
- **Find the void:** turn in a circle and EchoMap points to the **opening**, a direction that reads
  farther than the fitted room walls, plus the **nearest wall**. Corners are never called openings.
- **Readout you can trust:** **LOCKED / SETTLING / UNSTABLE** from the last 5 reads; the steady
  value is only claimed when LOCKED. If nothing is measurable past ~0.3 m it says **< 0.3 m** instead of a number; in dense clutter (rubble, trees) it still reports the nearest measurable echo, labelled cluttered.
- **Bat-vision:** full-screen sonar at the true speed of sound (slowed ×60), with the opening arrow
  and wall labels drawn survivor-size.
- **Tape-measure preflight:** 5 chirps, a quality-weighted median with outliers rejected and named,
  and PASS/MARGINAL/FAIL against a tape. That is the only live accuracy claim.
- **Under the hood:** adaptive detection (CFAR), a Kalman tracker for movement, chirp stacking
  (+12 dB), super-resolution, coded pings, room reverb (RT60), self-location (SLAM-lite) and
  two-phone ranging, all replayable in the Lab with seeded ground truth.
- **Real-phone guards:** mic clipping marks reads DEGRADED with a
  "volume down one step" hint; the browser's actual echo-cancellation/noise/auto-gain settings are read back and
  flagged; the speed of sound is temperature-corrected.

## How we built it
Zero-dependency vanilla JS and canvas, no build step, 16 small modules, **82 seeded deterministic tests**
(`node --test`). Every DSP, geometry and estimation function has a synthetic ground-truth test,
including failure cases: phase drift kills coherent gain, a forced wrong model order biases
super-resolution, the blank scenario must not map a room, and an empty scene must not trigger micro-motion.

## Results (honestly labelled)
- **SYNTHETIC:** 240/240 single-wall trials within 10 cm (p90 1.2 cm); 5×4 m floor plan within 0.3 m;
  CFAR ≈0.1 false alarms/frame; coherent gain 12.0 dB; SLAM 21 cm mean trajectory error vs 44 cm without.
- **Blank room maps nothing:** the no-target scenario confirms 0/20 tracks and maps no room (Lab table).
- **LIVE:** the on-page tape-measure preflight (PASS/MARGINAL/FAIL) is the only live accuracy claim.
  [Aaron: paste your preflight report line here before submitting.]

## Challenges
- The direct speaker→mic path dwarfs echoes, and browser audio latency is unknown.
- Matched-filter cells are correlated, so textbook CFAR under-thresholds; we calibrated it on seeded noise.
- A reverb bump could inherit the wall's confidence, so the sweep now requires the reported peak itself to be strong.
- A floor plan fitted to a partial arc would be invented, so it requires ≥270° of rotation.

- A phone touching a wall used to read a fake 0.30 m; it now says < 0.3 m (regression test). Close clutter never blocks the reading (regression test).
- Real readings bounced 0.31–0.55 m near a wall; the stability meter refuses to claim a value until it's LOCKED.

## What's next
Testing in real voids (stairwells, under tables), a low-duty "signal responders" ping using the
coded waveforms, two-phone ranging in real rooms, and calibrated surface signatures.

## Honest limits
Audible chirp, not ultrasonic. Meters, not tens of meters. Blind zone under ~0.3 m. Phone speakers
aren't beams: bearing comes from the gyro and the 3D view is approximate. Not rescue-validated. Material
and micro-motion are experimental and uncalibrated live. Not for navigation, health, or safety.

## AI disclosure
Fresh solo build Dec 18–20, 2026. AI-assisted (Muse; Claude Code) under Aaron's direction. See DISCLOSURE.md.
