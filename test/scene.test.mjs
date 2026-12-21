import test from 'node:test'; import assert from 'node:assert/strict';
import { chirp, speedOfSound, estimateDistances } from '../src/dsp.mjs';
import { simulateRoom, roomRayDistance } from '../src/sim.mjs';
import { headingFromOrientation, headingDelta, binSweep, toXY, fitFloorPlan, detectCorners,
  projectPoint, batVisionState, spectrogram, framePeaksHz, chirpTrackHz, contactEtaSec,
  findChirpOnsets, liveRead, headingCoverageDeg } from '../src/scene.mjs';
import { trackMovingTarget } from '../src/track.mjs';

// Synthetic sweep through the REAL detector: rectangular room w x h, phone at
// (px,py), room rotated rotDeg relative to heading 0. Heading h points along
// (sin h, cos h) in the phone frame.
function syntheticSweep({ w = 5, h = 4, px = 2.5, py = 2, rotDeg = 0, steps = 72, noise = 0.02 } = {}) {
  const out = [];
  for (let i = 0; i < steps; i++) {
    const headingDeg = i * 360 / steps;
    const hr = headingDeg * Math.PI / 180, rot = rotDeg * Math.PI / 180;
    const truth = roomRayDistance(Math.PI / 2 - hr - rot, { w, h, x: px, y: py });
    const { received, reference, directLagSamples } = simulateRoom({ walls: [{ distanceM: truth, reflectivity: 0.8 }], noise, seed: i + 1 });
    const est = estimateDistances(received, reference, { directLag: directLagSamples, maxDistanceM: 8 });
    if (est.length) out.push({ headingDeg, distanceM: est[0].distanceM, truth });
  }
  return out;
}

test('heading: iOS compass vs alpha, and wrap-safe delta', () => {
  assert.equal(headingFromOrientation({ webkitCompassHeading: 370 }), 10);
  assert.equal(headingFromOrientation({ alpha: 90 }), 270);
  assert.equal(headingFromOrientation({}), null);
  assert.equal(headingDelta(350, 10), 20);
  assert.equal(headingDelta(10, 350), -20);
  assert.equal(headingDelta(0, 180), 180);
});
test('sweep binning handles 358/2 deg wrap and takes medians', () => {
  const b = binSweep([{ headingDeg: 358, distanceM: 2 }, { headingDeg: 2, distanceM: 2.2 }, { headingDeg: 1, distanceM: 9 },
                      { headingDeg: 90, distanceM: 3 }, { headingDeg: 45, distanceM: NaN }], 5);
  assert.equal(b.length, 2);
  assert.equal(b[0].headingDeg, 0); assert.equal(b[0].count, 3); assert.equal(b[0].distanceM, 2.2);
  const p = toXY({ headingDeg: 90, distanceM: 3 });
  assert.ok(Math.abs(p.x - 3) < 1e-9 && Math.abs(p.y) < 1e-9);
});
test('floor plan: synthetic 5x4 m sweep -> dims within 0.3 m, 4 walls labeled', () => {
  const plan = fitFloorPlan(syntheticSweep());
  assert.ok(Math.abs(plan.widthM - 5) <= 0.3 || Math.abs(plan.widthM - 4) <= 0.3, JSON.stringify(plan));
  const dims = [plan.widthM, plan.depthM].sort((a, b) => a - b);
  assert.ok(Math.abs(dims[0] - 4) <= 0.3 && Math.abs(dims[1] - 5) <= 0.3, JSON.stringify(dims));
  assert.deepEqual(plan.walls.map(w => w.label), ['A', 'B', 'C', 'D']);
  assert.ok(Math.abs(plan.walls[0].distanceM - 2) <= 0.1, JSON.stringify(plan.walls));
});
test('floor plan: rotated (25 deg), off-centre phone still recovers 5x4 within 0.3 m', () => {
  const plan = fitFloorPlan(syntheticSweep({ rotDeg: 25, px: 1.5, py: 1.2 }));
  const dims = [plan.widthM, plan.depthM].sort((a, b) => a - b);
  assert.ok(Math.abs(dims[0] - 4) <= 0.3 && Math.abs(dims[1] - 5) <= 0.3, JSON.stringify(plan));
  assert.ok(Math.abs(plan.walls[0].distanceM - 1.2) <= 0.1, JSON.stringify(plan.walls));
  assert.equal(fitFloorPlan([{ headingDeg: 0, distanceM: 1 }]), null);
});
test('corner detection finds the 4 corners of a rectangular room', () => {
  const corners = detectCorners(binSweep(syntheticSweep(), 5)).filter(c => c.kind === 'corner');
  assert.equal(corners.length, 4, JSON.stringify(corners));
  // true corner headings for 5x4 centred: atan2(2.5,2)=51.3 deg and its mirrors
  for (const t of [51.3, 128.7, 231.3, 308.7])
    assert.ok(corners.some(c => Math.abs(headingDelta(c.headingDeg, t)) <= 7.5), `${t} ${JSON.stringify(corners)}`);
});
test('3D projection: origin centred, up is up, behind camera culled', () => {
  const o = projectPoint([0, 0, 0], { w: 700, h: 400, pitch: 0 });
  assert.ok(Math.abs(o.x - 350) < 1e-9 && Math.abs(o.y - 200) < 1e-9);
  assert.ok(projectPoint([0, 0, 1], { w: 700, h: 400, pitch: 0 }).y < 200);
  assert.ok(projectPoint([1, 0, 0], { w: 700, h: 400, pitch: 0 }).x > 350);
  assert.equal(projectPoint([0, -20, 0], { dist: 9, pitch: 0 }), null);
});
test('bat-vision ring timing follows c = 343 m/s round trip', () => {
  const c = speedOfSound(20), d = 2;
  assert.ok(Math.abs(batVisionState(0.001, []).radiusM - c * 0.001) < 1e-9);
  assert.equal(batVisionState(0.5 * d / c, [d]).walls[0].phase, 'outgoing');
  const mid = batVisionState(1.5 * d / c, [d]).walls[0];
  assert.equal(mid.phase, 'returning'); assert.ok(Math.abs(mid.returnRadiusM - 1) < 1e-9);
  assert.equal(batVisionState(2 * d / c + 1e-6, [d]).walls[0].phase, 'heard');
  assert.ok(Math.abs(batVisionState(0, [d]).walls[0].heardSec - 2 * d / c) < 1e-12);
});
test('spectrogram shows direct and echo as two distinct sweeps', () => {
  const sr = 48000, wall = 2.5, lag = 240;
  const { received } = simulateRoom({ walls: [{ distanceM: wall, reflectivity: 1.5 }], directLagSamples: lag, noise: 0.005 });
  const sg = spectrogram(received, { sampleRate: sr, fftSize: 256, hop: 64 });
  const tau = 2 * wall / speedOfSound(20);
  const tMid = lag / sr + 0.038; // inside both chirps
  const frame = Math.round((tMid - sg.frameSec / 2) / sg.hopSec);
  const peaks = framePeaksHz(sg.frames[frame], sg.binHz, { count: 2, minHz: 3000 });
  const tc = frame * sg.hopSec + sg.frameSec / 2 - lag / sr;
  const fDirect = chirpTrackHz(tc), fEcho = chirpTrackHz(tc - tau);
  assert.equal(peaks.length, 2, JSON.stringify(peaks));
  assert.ok(Math.abs(peaks[1].hz - fDirect) <= 400, JSON.stringify({ peaks, fDirect }));
  assert.ok(Math.abs(peaks[0].hz - fEcho) <= 400, JSON.stringify({ peaks, fEcho }));
  assert.equal(chirpTrackHz(0), 4000); assert.equal(chirpTrackHz(0.05), 10000); assert.equal(chirpTrackHz(0.06), null);
});
test('moving target: velocity within 0.05 m/s and contact ETA', () => {
  const r = trackMovingTarget({ startM: 3, velocityMps: -0.5, seconds: 2 });
  assert.ok(Math.abs(r.velocityMps + 0.5) <= 0.05);
  assert.ok(Math.abs(contactEtaSec(r, 2) - 4) <= 0.5, String(contactEtaSec(r, 2)));
  assert.equal(contactEtaSec({ state: 'receding', velocityMps: 0.4 }, 2), null);
  assert.equal(contactEtaSec(null, 2), null);
});
test('continuous stream: onsets found under 150 ms latency, reads within 5 cm, noise yields nothing', () => {
  const sr = 48000, period = 0.5, wall = 1.8, ref = chirp({ sampleRate: sr });
  const echoLag = Math.round(2 * wall / speedOfSound(20) * sr), lat = Math.round(0.15 * sr);
  const n = Math.round(2 * sr), rec = new Float32Array(n);
  let seed = 5; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5;
  for (let k = 0; k < 4; k++) {
    const base = lat + Math.round(k * period * sr);
    for (let i = 0; i < ref.length; i++) {
      if (base + i < n) rec[base + i] += ref[i];
      if (base + echoLag + i < n) rec[base + echoLag + i] += 0.35 * ref[i];
    }
  }
  for (let i = 0; i < n; i++) rec[i] += rnd() * 0.03;
  const onsets = findChirpOnsets(rec, ref, { sampleRate: sr, periodSec: period });
  assert.equal(onsets.length, 4, JSON.stringify(onsets));
  onsets.forEach((o, k) => assert.ok(Math.abs(o - (lat + k * period * sr)) <= 2));
  for (const o of onsets) {
    const pre = Math.round(0.01 * sr), seg = rec.slice(o - pre, o - pre + Math.round(0.3 * sr));
    const r = liveRead(seg, ref, { sampleRate: sr });
    assert.ok(r.distanceM !== null && Math.abs(r.distanceM - wall) <= 0.05, JSON.stringify({ d: r.distanceM, c: r.profile.confidence }));
  }
  const noise = new Float32Array(sr); for (let i = 0; i < sr; i++) noise[i] = rnd() * 0.05;
  assert.equal(findChirpOnsets(noise, ref, { sampleRate: sr }).length, 0);
});

test('liveRead ignores a weak early clutter bump and reports the strong wall', () => {
  const sr = 48000, ref = chirp({ sampleRate: sr }), lag = 480, n = Math.round(0.3 * sr), rec = new Float64Array(n);
  const at = d => lag + Math.round(2 * d / speedOfSound(20) * sr);
  for (let i = 0; i < ref.length; i++) { rec[lag + i] += ref[i]; rec[at(0.6) + i] += 0.07 * ref[i]; rec[at(1.8) + i] += 0.3 * ref[i]; }
  let s = 11; for (let i = 0; i < n; i++) rec[i] += ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 0.004;
  const r = liveRead(rec, ref, { sampleRate: sr });
  assert.ok(Math.abs(r.rawDistanceM - 0.6) <= 0.05, 'raw first peak is the clutter: ' + r.rawDistanceM);
  assert.ok(Math.abs(r.distanceM - 1.8) <= 0.05, JSON.stringify({ d: r.distanceM, peaks: r.profile.peaks }));
});

test('floor plan refuses a partial sweep (coverage gate)', () => {
  const full = syntheticSweep();
  assert.equal(headingCoverageDeg(full), 360);
  const partial = full.filter(p => p.headingDeg < 120);
  assert.ok(headingCoverageDeg(partial) < 270);
  assert.equal(fitFloorPlan(partial), null);
  assert.notEqual(fitFloorPlan(full), null);
});

test('liveRead: phone touching the wall -> tooClose, no fake reading at the 0.30 m window edge', () => {
  const sr = 48000, ref = chirp({ sampleRate: sr }), lag = 480, n = Math.round(0.3 * sr);
  const at = d => lag + Math.round(2 * d / speedOfSound(20) * sr);
  const make = (taps, seed) => { const rec = new Float64Array(n);
    for (let i = 0; i < ref.length; i++) { rec[lag + i] += ref[i]; for (const [d, g] of taps) rec[at(d) + i] += g * ref[i]; }
    let s = seed; for (let i = 0; i < n; i++) rec[i] += ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 0.004;
    return rec; };
  // touching: echo merged with the direct path + phone-body / phone-wall ringing decaying past 0.30 m
  const ring = [[0.02, 0.8], [0.09, 0.55], [0.16, 0.4], [0.23, 0.3], [0.31, 0.22], [0.38, 0.12], [0.45, 0.06]];
  for (const seed of [3, 7, 19]) {
    const r = liveRead(make(ring, seed), ref, { sampleRate: sr });
    assert.equal(r.distanceM, null, 'must not claim a distance: ' + JSON.stringify({ d: r.distanceM, peaks: r.profile.peaks.slice(0, 3) }));
    assert.equal(r.tooClose, true);
  }
  // a real wall just past the cutoff, with a clean blind zone, is still reported
  const ok = liveRead(make([[0.34, 0.4]], 5), ref, { sampleRate: sr });
  assert.ok(ok.distanceM != null && Math.abs(ok.distanceM - 0.34) <= 0.03 && !ok.tooClose, JSON.stringify({ d: ok.distanceM, tc: ok.tooClose }));
});

test('liveRead: prevents "always TOO CLOSE" on a ringing phone: wall past louder near-field ringing is still found', () => {
  // Real phones ring after the direct path: a loud, randomly-phased decaying
  // tail through the first ~0.5-1 m. The old blind-zone rule saw its bump at
  // the 0.30 m edge and nulled every read (TOO CLOSE at any distance).
  const sr = 48000, ref = chirp({ sampleRate: sr }), lag = 480, n = Math.round(0.3 * sr);
  const at = d => lag + Math.round(2 * d / speedOfSound(20) * sr);
  const mk = (amp, tau, step, seed) => {
    const rec = new Float64Array(n);
    for (let i = 0; i < ref.length; i++) rec[lag + i] += ref[i];
    let s = seed; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5;
    for (let d = 0.02; d <= 1.2; d += step) { const g = amp * step / 0.012 * Math.exp(-d / tau) * rnd() * 2; for (let i = 0; i < ref.length; i++) rec[at(d) + i] += g * ref[i]; }
    for (let i = 0; i < ref.length; i++) rec[at(1.5) + i] += 0.12 * ref[i];
    for (let i = 0; i < n; i++) rec[i] += rnd() * 0.004;
    return liveRead(rec, ref, { sampleRate: sr });
  };
  for (const seed of [3, 7, 11]) {
    const r = mk(0.7, 0.18, 0.012, seed);
    assert.ok(r.distanceM != null && Math.abs(r.distanceM - 1.5) <= 0.05 && !r.tooClose, JSON.stringify({ seed, d: r.distanceM, tc: r.tooClose }));
    // heavy ringing: never a fake near-field reading
    const h = mk(2, 0.4, 0.003, seed);
    assert.ok(h.distanceM == null || h.distanceM > 1.0, JSON.stringify({ seed, heavy: h.distanceM }));
  }
});

test('liveRead: prevents "< 0.3 m forever" in clutter (rubble/trees/furniture): dense echoes still give a reading, never a block', () => {
  // You cannot "step back" under rubble. Near-field ringing + a diffuse wash
  // of echoes + many nearby reflectors used to leave nothing 1.5x prominent,
  // so the read was nulled as TOO CLOSE. A cluttered reading must come back.
  const sr = 48000, ref = chirp({ sampleRate: sr }), lag = 480, n = Math.round(0.3 * sr);
  const at = d => lag + Math.round(2 * d / speedOfSound(20) * sr);
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    let s = seed * 7919; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
    const rec = new Float64Array(n); for (let i = 0; i < ref.length; i++) rec[lag + i] += ref[i];
    const add = (d, g) => { for (let i = 0; i < ref.length; i++) rec[at(d) + i] += g * ref[i]; };
    for (let d = 0.02; d <= 0.9; d += 0.004) add(d, 2.5 * 0.33 * Math.exp(-d / 0.3) * (rnd() - 0.5) * 2);
    for (let d = 0.3; d <= 5; d += 0.003) add(d, 0.05 * Math.exp(-(d - 0.3) / 1.2) * (rnd() - 0.5) * 2);
    for (let k = 0; k < 12; k++) { const d = 0.35 + rnd() * 2.15; add(d, (0.04 + rnd() * 0.12) * (rnd() < 0.5 ? 1 : -1)); }
    for (let i = 0; i < n; i++) rec[i] += (rnd() - 0.5) * 0.004;
    const r = liveRead(rec, ref, { sampleRate: sr });
    assert.ok(r.distanceM != null && r.distanceM >= 0.45 && !r.tooClose, JSON.stringify({ seed, d: r.distanceM, tc: r.tooClose, q: r.echoQuality }));
  }
});

test('liveRead: prevents a fabricated cluttered reading from a mismatched waveform (chirp heard, ZC expected)', async () => {
  // A ZC reference correlated against a chirp recording gives sidelobes nearly
  // as loud as the "direct path"; the clutter fallback once reported one as 0.47 m.
  const { codedWaveform } = await import('../src/codes.mjs');
  const sr = 48000, ch = chirp({ sampleRate: sr }), zc = codedWaveform({ type: 'zc', sampleRate: sr });
  const n = sr * 2, x = new Float64Array(n), echo = Math.round(2 * 1.8 / speedOfSound(20) * sr);
  let s = 3; const r = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5;
  const bursts = [Math.round(sr * 0.12), Math.round(sr * 0.62), Math.round(sr * 1.12)];
  for (const b of bursts) for (let i = 0; i < ch.length; i++) { x[b + i] += 0.6 * ch[i]; x[b + echo + i] += 0.2 * ch[i]; }
  const L = Math.round(0.45 * sr), rev = new Float64Array(L + ch.length);
  for (let k = 1; k < L; k++) { const g = r() * 0.02 * Math.exp(-6.9078 * (k / sr) / 0.35); for (let i = 0; i < ch.length; i++) rev[k + i] += g * ch[i]; }
  for (const b of bursts) for (let i = 0; i < rev.length && b + i < n; i++) x[b + i] += rev[i];
  for (let i = 0; i < n; i++) x[i] += r() * 0.002;
  const W = Math.round(0.3 * sr); let fake = 0;
  for (let off = 0; off + W <= n; off += Math.round(sr * 0.137)) {
    const res = liveRead(x.subarray(off, off + W), zc, { sampleRate: sr });
    if (res.echoQuality === 'cluttered') fake++;
  }
  assert.equal(fake, 0);
});
