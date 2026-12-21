import { test } from 'node:test';
import assert from 'node:assert/strict';
import { robustSummary, clipStatus, processingWarnings } from '../src/robust.mjs';
import { chirp, speedOfSound, estimateDistances } from '../src/dsp.mjs';
import { liveRead } from '../src/scene.mjs';

const lcg = s => () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5;

test('prevents garbage chirps sinking preflight: 2 garbage + 3 good -> correct median, garbage named', () => {
  const r = robustSummary([{ distanceM: 2.01, quality: 40 }, { distanceM: 0.53, quality: 12 }, { distanceM: 1.99, quality: 35 }, { distanceM: 4.7, quality: 11 }, { distanceM: 2.0, quality: 50 }]);
  assert.equal(r.medianM, 2.0); assert.deepEqual(r.rejected.sort(), [1, 3]); assert.equal(r.effectiveN, 3); assert.equal(r.reliable, true);
  const m = robustSummary([{ distanceM: 1.5 }, null, { distanceM: 1.52 }]); assert.deepEqual(m.missing, [1]); assert.equal(m.effectiveN, 2);
  assert.equal(robustSummary([null, null]).medianM, null);
});

test('prevents 0.53 m-style reverb collapse in preflight: heavy-reverb scene recovers the tape distance', () => {
  const sr = 48000, ref = chirp({ sampleRate: sr }), lag = 480, n = Math.round(0.35 * sr), tape = 2.2, c = speedOfSound(20);
  const reads = [];
  for (const seed of [1, 2, 3, 4, 5]) {
    const rnd = lcg(seed), rec = new Float64Array(n);
    for (let i = 0; i < ref.length; i++) { rec[lag + i] += ref[i]; rec[lag + Math.round(2 * tape / c * sr) + i] += 0.25 * ref[i]; }
    // dense diffuse reverb starting right after the direct path (RT60 ~0.5 s)
    for (let k = 60; k < n - ref.length - lag; k += 37) { const g = rnd() * 0.12 * Math.exp(-6.9 * (k / sr) / 0.5); for (let i = 0; i < ref.length; i += 1) rec[lag + k + i] += g * ref[i]; }
    for (let i = 0; i < n; i++) rec[i] += rnd() * 0.004;
    const r = liveRead(rec, ref, { sampleRate: sr }); reads.push({ distanceM: r.distanceM, quality: 1 });
  }
  const s = robustSummary(reads);
  assert.ok(s.medianM != null && Math.abs(s.medianM - tape) <= 0.05, JSON.stringify(reads));
});

test('prevents trusting a clipped direct path: full-scale speaker bleed is flagged, clean is not', () => {
  const ref = chirp({ sampleRate: 48000 }), seg = new Float64Array(8000), lag = 500;
  for (let i = 0; i < ref.length; i++) seg[lag + i] = Math.max(-1, Math.min(1, 3 * ref[i]));
  assert.equal(clipStatus(seg, lag, { chirpLen: ref.length }).clipped, true);
  const clean = seg.map((v, i) => i >= lag && i < lag + ref.length ? 0.5 * ref[i - lag] : 0);
  assert.equal(clipStatus(clean, lag, { chirpLen: ref.length }).clipped, false);
});

test('prevents silently trusting requested mic settings: granted AGC/NS/EC are reported', () => {
  assert.deepEqual(processingWarnings({ echoCancellation: false, noiseSuppression: false, autoGainControl: false }), []);
  assert.deepEqual(processingWarnings({ echoCancellation: false, noiseSuppression: true, autoGainControl: true }), ['noiseSuppression', 'autoGainControl']);
});

test('prevents temperature errors: 30 °C vs 10 °C distance shift matches c(T) physics', () => {
  const sr = 48000, ref = chirp({ sampleRate: sr }), rec = new Float64Array(Math.round(0.2 * sr)), lagEcho = 700;
  for (let i = 0; i < ref.length; i++) { rec[i] += ref[i]; rec[lagEcho + i] += 0.3 * ref[i]; }
  const d = t => estimateDistances(rec, ref, { sampleRate: sr, tempC: t, directLag: 0 })[0].distanceM;
  const ratio = d(30) / d(10), want = speedOfSound(30) / speedOfSound(10);
  assert.ok(Math.abs(ratio - want) < 0.002, `${ratio} vs ${want}`);
  assert.ok(want > 1.03 && want < 1.04); // ~0.17 %/°C over 20 °C
});

import { stability } from '../src/robust.mjs';
test('E2 prevents claiming a bouncing 0.31-0.55 m readout: UNSTABLE, no median; steady reads LOCK', () => {
  const bounce = stability([0.31, 0.55, 0.38, 0.52, 0.34]);
  assert.equal(bounce.state, 'UNSTABLE'); assert.equal(bounce.medianM, null);
  const steady = stability([1.79, 1.80, 1.81, 1.80, 1.80]);
  assert.equal(steady.state, 'LOCKED'); assert.equal(steady.medianM, 1.8);
  assert.equal(stability([1.80, null, 1.80, 1.81, 1.80]).state, 'SETTLING'); // one dropout never LOCKs
  assert.equal(stability([1.8, 1.8]).state, 'SETTLING');                     // too few reads
  assert.equal(stability([1.70, 1.80, 1.76, 1.84, 1.79]).state, 'SETTLING'); // 5 cm wobble
});
