import test from 'node:test'; import assert from 'node:assert/strict';
import { chirp, speedOfSound, estimateDistances } from '../src/dsp.mjs';
import { simulateRoom } from '../src/sim.mjs';
import { superResolve, fractionalDelays, rangeResolutionM } from '../src/superres.mjs';

const sr = 48000, ref = chirp({}), lag0 = 240, c = speedOfSound(20);
const rng = seed => { let s = seed; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5; };
// Exact fractional-delay synthesis: direct + reflectors [{d, a}] + noise.
function scene(refl, { noise = 0.001, seed = 1 } = {}) {
  const n = 7000, x = new Float64Array(n);
  const delays = [lag0, ...refl.map(r => lag0 + 2 * r.d / c * sr)], gains = [1, ...refl.map(r => r.a)];
  fractionalDelays(ref, delays, n).forEach((s, k) => { for (let i = 0; i < n; i++) x[i] += gains[k] * s[i]; });
  const r = rng(seed); for (let i = 0; i < n; i++) x[i] += r() * noise;
  return x;
}

test('resolution figure: dR = c/2B ~ 2.9 cm; 15-20 cm pairs are already resolved by the plain filter', () => {
  assert.ok(Math.abs(rangeResolutionM() - 0.0286) < 0.001);
  const { received, reference, directLagSamples } = simulateRoom({ walls: [{ distanceM: 2.0, reflectivity: 0.6 }, { distanceM: 2.18, reflectivity: 0.6 }], noise: 0.01 });
  const ds = estimateDistances(received, reference, { directLag: directLagSamples, thresholdRatio: 0.15 }).map(e => e.distanceM);
  assert.ok(ds.some(d => Math.abs(d - 2.0) < 0.03) && ds.some(d => Math.abs(d - 2.18) < 0.03), JSON.stringify(ds));
});
test('NLS resolves two reflectors 2.0 cm apart (below dR) that naive peak-picking merges', () => {
  const x = scene([{ d: 2.0, a: 0.4 }, { d: 2.02, a: 0.3 }]);
  const naive = estimateDistances(x, ref, { directLag: lag0, thresholdRatio: 0.15 }).filter(e => e.distanceM > 1.9 && e.distanceM < 2.1);
  assert.equal(naive.length, 1, JSON.stringify(naive));
  const sr2 = superResolve(x, ref, { directLag: lag0, centerDistanceM: 2.01 });
  assert.equal(sr2.order, 2, JSON.stringify(sr2));
  const ds = sr2.components.map(k => k.distanceM).sort();
  assert.ok(Math.abs(ds[0] - 2.0) <= 0.004 && Math.abs(ds[1] - 2.02) <= 0.004, JSON.stringify(ds));
  assert.equal(sr2.illConditioned, false);
});
test('NLS model order: a single reflector stays K=1', () => {
  const x = scene([{ d: 1.5, a: 0.4 }], { seed: 4 });
  const s = superResolve(x, ref, { directLag: lag0, centerDistanceM: 1.51 });
  assert.equal(s.order, 1, JSON.stringify(s)); assert.ok(Math.abs(s.components[0].distanceM - 1.5) <= 0.003);
});
test('failure case: forcing K=1 on a 2-reflector scene gives a biased in-between range', () => {
  const x = scene([{ d: 2.0, a: 0.4 }, { d: 2.02, a: 0.4 }]);
  const s = superResolve(x, ref, { directLag: lag0, centerDistanceM: 2.01, maxK: 1 });
  const d = s.components[0].distanceM;
  assert.ok(d > 2.004 && d < 2.016, String(d)); // sits between: wrong model order = wrong answer
});
test('failure case: coherent near-cancelling pair is flagged ill-conditioned or unresolved, never silently "fine"', () => {
  const x = scene([{ d: 2.0, a: 0.4 }, { d: 2.004, a: -0.38 }]);
  const s = superResolve(x, ref, { directLag: lag0, centerDistanceM: 2.0 });
  assert.ok(s.order === 1 || s.illConditioned, JSON.stringify(s));
});
