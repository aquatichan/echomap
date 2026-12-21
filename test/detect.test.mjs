import test from 'node:test'; import assert from 'node:assert/strict';
import { chirp, speedOfSound } from '../src/dsp.mjs';
import { simulateRoom } from '../src/sim.mjs';
import { cfarRange, caCfar, integrateChirps, peakToFloorDb } from '../src/detect.mjs';

const rng = seed => { let s = seed; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5; };
const hit = (dets, d, tol = 0.05) => dets.some(x => Math.abs(x.distanceM - d) <= tol);

test('CFAR: 0 targets -> (almost) no detections over 20 seeded noise frames', () => {
  let fa = 0;
  for (let s = 1; s <= 20; s++) {
    const { received, reference, directLagSamples } = simulateRoom({ walls: [], noise: 0.02, seed: s });
    fa += cfarRange(received, reference, { directLag: directLagSamples }).detections.length;
  }
  assert.ok(fa / 20 <= 0.2, `false alarms/frame ${fa / 20}`);
});
test('CFAR: 1 and 2 targets detected (rate >= 95% over seeds), sub-5 cm', () => {
  let ok1 = 0, ok2 = 0, fa = 0;
  for (let s = 1; s <= 20; s++) {
    const a = simulateRoom({ walls: [{ distanceM: 1.7, reflectivity: 0.5 }], noise: 0.02, seed: s });
    const r1 = cfarRange(a.received, a.reference, { directLag: a.directLagSamples });
    if (hit(r1.detections, 1.7)) ok1++;
    const b = simulateRoom({ walls: [{ distanceM: 1.2, reflectivity: 0.5 }, { distanceM: 3.1, reflectivity: 0.7 }], noise: 0.02, seed: s + 50 });
    const r2 = cfarRange(b.received, b.reference, { directLag: b.directLagSamples });
    if (hit(r2.detections, 1.2) && hit(r2.detections, 3.1)) ok2++;
    fa += r2.detections.filter(d => !(Math.abs(d.distanceM - 1.2) < 0.1 || Math.abs(d.distanceM - 3.1) < 0.1)).length;
  }
  assert.ok(ok1 >= 19 && ok2 >= 19, JSON.stringify({ ok1, ok2 }));
  assert.ok(fa / 20 <= 0.3, `false alarms/frame ${fa / 20}`);
});
test('CFAR adapts to a rising noise floor (fixed threshold would fire)', () => {
  const { received, reference, directLagSamples } = simulateRoom({ walls: [{ distanceM: 1.0, reflectivity: 0.8 }], noise: 0.0, seed: 4, seconds: 0.12 });
  const r = rng(9), n = received.length;
  for (let i = 0; i < n; i++) received[i] += r() * 0.002 * (1 + 150 * (i / n) ** 2); // noise grows steeply with range
  const res = cfarRange(received, reference, { directLag: directLagSamples });
  assert.ok(hit(res.detections, 1.0), JSON.stringify(res.detections));
  const far = res.detections.filter(d => d.distanceM > 1.3);
  assert.ok(far.length <= 1, 'far false alarms: ' + JSON.stringify(far));
  // a fixed threshold set at the near-range noise would be crossed far out:
  const med = arr => arr.sort((a, b) => a - b)[arr.length >> 1];
  const near = med(res.view.filter(v => v.distanceM > 0.4 && v.distanceM < 0.8).map(v => v.powerDb));
  const farDb = med(res.view.filter(v => v.distanceM > 4).map(v => v.powerDb));
  assert.ok(farDb > near + 6, JSON.stringify({ near, farDb })); // matched filter smooths noise over the 50 ms chirp // floor really rose; CFAR still quiet out there
});
test('CFAR: strong direct path does not create near-range false alarms; weak wall still found', () => {
  const { received, reference, directLagSamples } = simulateRoom({ walls: [{ distanceM: 0.9, reflectivity: 0.12 }], directGain: 3, noise: 0.01, seed: 2 });
  const res = cfarRange(received, reference, { directLag: directLagSamples });
  assert.ok(hit(res.detections, 0.9), JSON.stringify(res.detections));
  assert.ok(res.detections.every(d => d.distanceM > 0.35), JSON.stringify(res.detections));
  assert.ok(res.detections[0].qualityDb > 10);
  assert.equal(caCfar(new Float64Array(10), { train: 24 }).detections.length, 0);
});
test('coherent integration: 16 chirps gain >= 9 dB, beats noncoherent; weak echo emerges', () => {
  const ref = chirp({}), segs = [];
  const r = rng(21);
  for (let k = 0; k < 16; k++) {
    const lag = 240 + (k % 5) * 0.37 + k; // latency jitter, fractional + integer
    const { received } = simulateRoom({ walls: [{ distanceM: 2.0, reflectivity: 0.03 }], noise: 0.12, seed: 100 + k, directLagSamples: lag });
    segs.push(received.slice(Math.floor(k), Math.floor(k) + 5600));
  }
  const res = integrateChirps(segs, ref);
  const echoIdx = res.directLag + Math.round(2 * 2.0 / speedOfSound(20) * 48000);
  const win = { lo: res.directLag + 150, hi: res.directLag + 1600 };
  const gS = peakToFloorDb(res.single, echoIdx, win), gN = peakToFloorDb(res.noncoherent, echoIdx, win), gC = peakToFloorDb(res.coherent, echoIdx, win);
  assert.ok(gC - gS >= 9, JSON.stringify({ gS, gN, gC }));
  assert.ok(gC - gN >= 6, JSON.stringify({ gS, gN, gC }));
  const cf = p => caCfar(p, { minLag: win.lo, maxLag: win.hi }).detections.some(d => Math.abs(d.index - echoIdx) <= 4);
  assert.equal(cf(res.coherent), true);
});
test('coherent integration fails honestly when echo phase drifts (moving reflector)', () => {
  const ref = chirp({}), segs = [], r = rng(5);
  for (let k = 0; k < 16; k++) {
    const { received } = simulateRoom({ walls: [{ distanceM: 2.0 + r() * 0.04, reflectivity: 0.03 }], noise: 0.12, seed: 300 + k });
    segs.push(received);
  }
  const res = integrateChirps(segs, ref);
  const echoIdx = res.directLag + Math.round(2 * 2.0 / speedOfSound(20) * 48000);
  const win = { lo: res.directLag + 150, hi: res.directLag + 1600 };
  const gain = peakToFloorDb(res.coherent, echoIdx, { ...win, w: 10 }) - peakToFloorDb(res.single, echoIdx, { ...win, w: 10 });
  assert.ok(gain < 6, 'phase-drift coherent gain should collapse, got ' + gain.toFixed(1));
});
