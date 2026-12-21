import test from 'node:test'; import assert from 'node:assert/strict';
import { chirp } from '../src/dsp.mjs';
import { simulateRoom } from '../src/sim.mjs';
import { slowTimePhase, detectPeriodicMotion } from '../src/micromotion.mjs';

const ref = chirp({});
// 60 chirps at 2/s; target at 1.0 m with periodic displacement amp*sin(2 pi f t); latency jitter per chirp.
function frames({ amp = 0.004, f = 0.25, noise = 0.01, static: st = false, seed = 1 } = {}) {
  return Array.from({ length: 60 }, (_, k) => {
    const t = k / 2, d = 1.0 + (st ? 0 : amp * Math.sin(2 * Math.PI * f * t));
    return simulateRoom({ walls: [{ distanceM: d, reflectivity: 0.5 }], noise, seed: seed * 100 + k, directLagSamples: 240 + (k % 3) }).received;
  });
}
test('micro-motion: synthetic 4 mm, 0.25 Hz periodic displacement recovered (freq +-0.03 Hz, amp +-1.5 mm)', () => {
  const st = slowTimePhase(frames(), ref, { rangeM: 1.0 });
  const r = detectPeriodicMotion(st.displacementM);
  assert.equal(r.detected, true, JSON.stringify(r));
  assert.ok(Math.abs(r.freqHz - 0.25) <= 0.03 && Math.abs(r.amplitudeMm - 4) <= 1.5, JSON.stringify(r));
});
test('micro-motion: empty/static scene gives no detection (false-detection test, 3 seeds)', () => {
  for (const seed of [1, 2, 3]) {
    const r = detectPeriodicMotion(slowTimePhase(frames({ static: true, seed }), ref, { rangeM: 1.0 }).displacementM);
    assert.equal(r.detected, false, JSON.stringify(r));
  }
  assert.equal(detectPeriodicMotion([0, 1, 2]).detected, false);
});
