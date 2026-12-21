import test from 'node:test'; import assert from 'node:assert/strict';
import { createTracker, createGestureClassifier } from '../src/tracker.mjs';
import { simulateRoom } from '../src/sim.mjs';
import { cfarRange } from '../src/detect.mjs';

const rng = seed => { let s = seed; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5; };
const run = (truth, { dt = 0.1, n = 30, noise = 0.02, seed = 1, drop = () => false, extra = () => [] } = {}) => {
  const trk = createTracker(), r = rng(seed), out = [];
  for (let k = 0; k < n; k++) { const t = k * dt, d = truth(t);
    const z = drop(k) ? [] : [d + r() * 2 * noise]; out.push({ t, d, ...trk.step(t, [...z, ...extra(k, t)]) }); }
  return out;
};

test('Kalman: approach and retreat range-rate within 0.1 m/s, filtered beats raw', () => {
  const a = run(t => 3 - 0.5 * t), b = run(t => 1 + 0.4 * t, { seed: 2 });
  assert.equal(a.at(-1).state, 'confirmed');
  assert.ok(Math.abs(a.at(-1).rate + 0.5) <= 0.1, String(a.at(-1).rate));
  assert.ok(Math.abs(b.at(-1).rate - 0.4) <= 0.1, String(b.at(-1).rate));
  const errF = a.slice(10).reduce((s, o) => s + Math.abs(o.range - o.d), 0), errR = a.slice(10).reduce((s, o) => s + Math.abs(o.measurement - o.d), 0);
  assert.ok(errF < errR, JSON.stringify({ errF, errR }));
});
test('Kalman: short occlusion keeps the track, uncertainty grows then shrinks', () => {
  const o = run(t => 2.5 - 0.3 * t, { drop: k => k >= 12 && k <= 14 });
  assert.equal(o[14].state, 'confirmed'); assert.equal(o[14].associated, false);
  assert.ok(o[14].sigmaRange > o[11].sigmaRange);
  assert.ok(o[20].sigmaRange < o[14].sigmaRange);
  assert.ok(Math.abs(o[20].range - o[20].d) < 0.05);
});
test('Kalman: outlier is gated out and does not yank the track', () => {
  const o = run(t => 2.0, { extra: k => k === 15 ? [] : [], drop: k => k === 15 });
  const trk = createTracker(); let last;
  for (let k = 0; k < 20; k++) last = trk.step(k * 0.1, k === 12 ? [3.6] : [2.0 + (k % 3 - 1) * 0.01]);
  assert.ok(Math.abs(last.range - 2.0) < 0.03, String(last.range));
  const trk2 = createTracker(); for (let k = 0; k < 12; k++) trk2.step(k * 0.1, [2.0]);
  assert.equal(trk2.step(1.2, [3.6]).associated, false);
  assert.ok(o.length === 30);
});
test('Kalman: track is LOST after too many misses (no coasting forever), restarts tentative', () => {
  const o = run(t => 2.0, { drop: k => k >= 10 && k < 20 });
  assert.equal(o[12].state, 'confirmed'); // 3 misses tolerated
  assert.equal(o[13].state, 'lost');      // 4th miss -> lost
  assert.equal(o[14].state, 'none'); assert.equal(o[14].range, null);
  assert.equal(o[20].state, 'tentative'); assert.equal(o[21].state, 'confirmed');
});
test('Kalman end-to-end on CFAR detections of a synthetic walker (0.5 m/s)', () => {
  const trk = createTracker(); let last;
  for (let k = 0; k <= 20; k++) { const t = k * 0.1, d = 3 - 0.5 * t;
    const s = simulateRoom({ walls: [{ distanceM: d, reflectivity: 0.8 }], noise: 0.02, seed: 40 + k });
    last = trk.step(t, cfarRange(s.received, s.reference, { directLag: s.directLagSamples }).detections.map(x => x.distanceM)); }
  assert.equal(last.state, 'confirmed'); assert.ok(Math.abs(last.rate + 0.5) <= 0.05, String(last.rate));
});
test('gesture: approach fires once (cooldown), retreat fires, stationary jitter never triggers', () => {
  const g = createGestureClassifier(), trk = createTracker(), fired = [];
  const r = rng(8);
  for (let k = 0; k < 40; k++) { const t = k * 0.1, d = 3 - 0.6 * Math.min(t, 2.5);
    const res = g(t, trk.step(t, [d + r() * 0.03])); if (res.gesture) fired.push([t, res.gesture]); }
  assert.equal(fired.length, 1, JSON.stringify(fired)); assert.equal(fired[0][1], 'approach');
  const g2 = createGestureClassifier(), t2 = createTracker(); let ret = null;
  for (let k = 0; k < 30; k++) { const t = k * 0.1, res = g2(t, t2.step(t, [1 + 0.5 * t])); if (res.gesture) { ret = res.gesture; break; } }
  assert.equal(ret, 'retreat');
  // false-trigger test: 60 s stationary with 3 cm noise and occasional misses
  const g3 = createGestureClassifier(), t3 = createTracker(), r3 = rng(77); let falses = 0;
  for (let k = 0; k < 600; k++) { const t = k * 0.1; const res = g3(t, t3.step(t, k % 17 === 0 ? [] : [2 + r3() * 0.06])); if (res.gesture) falses++; }
  assert.equal(falses, 0);
});
