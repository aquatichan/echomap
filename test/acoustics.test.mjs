import test from 'node:test'; import assert from 'node:assert/strict';
import { chirp, speedOfSound } from '../src/dsp.mjs';
import { materialGuess, rt60Estimate, sabineVolumeRange } from '../src/acoustics.mjs';

const sr = 48000;
function rng(seed) { let s = seed; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5; }
// Direct + one echo at wallM; `soft` low-passes the echo (one-pole, ~2.5 kHz
// cutoff, applied twice = 2-pole) the way a porous absorber eats highs.
function scene({ wallM = 2, soft = false, seed = 1 } = {}) {
  const ref = chirp({ sampleRate: sr }), n = Math.round(0.15 * sr), rec = new Float64Array(n), lag = 240;
  const eLag = lag + Math.round(2 * wallM / speedOfSound(20) * sr);
  let echo = Array.from(ref, v => 0.3 * v);
  if (soft) { const a = Math.exp(-2 * Math.PI * 2500 / sr); for (let pass = 0; pass < 2; pass++) { let y = 0; echo = echo.map(v => (y = (1 - a) * v + a * y) * 1.8); } }
  for (let i = 0; i < ref.length; i++) { rec[lag + i] += ref[i]; rec[eLag + i] += echo[i]; }
  const r = rng(seed); for (let i = 0; i < n; i++) rec[i] += r() * 0.005;
  return { rec, ref, lag };
}
test('material guess: flat echo reads hard, low-passed echo reads soft, no echo = opening', () => {
  const h = scene(); const g = materialGuess(h.rec, h.ref, { directLag: h.lag, echoDistanceM: 2 });
  assert.equal(g.label, 'hard', JSON.stringify(g));
  const s = scene({ soft: true }); const g2 = materialGuess(s.rec, s.ref, { directLag: s.lag, echoDistanceM: 2 });
  assert.equal(g2.label, 'soft', JSON.stringify(g2));
  assert.ok(g2.hfRatio < g.hfRatio);
  assert.equal(materialGuess(h.rec, h.ref, { directLag: h.lag, echoDistanceM: null }).label, 'opening');
  assert.ok(g.confidence <= 0.9 && g2.confidence <= 0.9);
});
// Reverberant recording: chirp convolved with exponentially decaying noise of known RT60.
function reverb(rtSec, seed = 3) {
  const ref = chirp({ sampleRate: sr }), n = Math.round(0.6 * sr), lag = 240, r = rng(seed);
  const h = new Float64Array(n - lag - ref.length); h[0] = 1;
  for (let i = 1; i < h.length; i++) h[i] = r() * 0.15 * Math.exp(-6.9078 * (i / sr) / rtSec);
  const rec = new Float64Array(n);
  for (let k = 0; k < h.length; k++) { const g = h[k]; if (Math.abs(g) < 1e-7) continue; for (let i = 0; i < ref.length; i++) rec[lag + k + i] += g * ref[i]; }
  const r2 = rng(seed + 9); for (let i = 0; i < n; i++) rec[i] += r2() * 1e-5;
  return { rec, ref, lag };
}
test('RT60 (Schroeder T20) recovers known decay within 15%', () => {
  for (const rt of [0.25, 0.4]) {
    const { rec, ref, lag } = reverb(rt);
    const est = rt60Estimate(rec, ref, { sampleRate: sr, directLag: lag });
    assert.ok(est !== null && Math.abs(est - rt) / rt <= 0.15, `rt=${rt} est=${est}`);
  }
});
test('RT60 refuses pure noise; Sabine volume range is ordered and grows with RT60', () => {
  const ref = chirp({ sampleRate: sr }), r = rng(7), noise = new Float64Array(0.4 * sr).map(() => r() * 0.05);
  const est = rt60Estimate(noise, ref, { sampleRate: sr, directLag: 240 });
  assert.ok(est === null || est < 0.05, String(est));
  const a = sabineVolumeRange(0.4), b = sabineVolumeRange(0.8);
  assert.ok(a.minM3 < a.maxM3 && b.minM3 > a.minM3);
  assert.ok(Math.abs(a.minM3 - (6 * 0.1 * 0.4 / 0.161) ** 3) < 0.1);
  assert.equal(sabineVolumeRange(null), null);
});

import { rt60Detail, materialBenchmark, classifyMaterial, materialFeatures, synthMaterialEcho } from '../src/acoustics.mjs';
test('RT60 detail: ok status with EDC + fit interval; explicit failure states', () => {
  const { rec, ref, lag } = reverb(0.4);
  const d = rt60Detail(rec, ref, { sampleRate: sr, directLag: lag });
  assert.equal(d.status, 'ok'); assert.ok(d.edc.length > 50 && d.fitEndSec > d.fitStartSec);
  const ref2 = chirp({ sampleRate: sr }), r = rng(7), noise = new Float64Array(0.4 * sr).map(() => r() * 0.05);
  assert.equal(rt60Detail(noise, ref2, { sampleRate: sr, directLag: 240 }).status, 'no-impulse');
  const short = new Float64Array(240 + ref2.length + 2000); short.set(ref2, 240);
  assert.equal(rt60Detail(short, ref2, { sampleRate: sr, directLag: 240 }).status, 'window-too-short');
});
test('material classifier: held-out synthetic accuracy + confusion matrix; never asserts without confidence', () => {
  const ref = chirp({ sampleRate: sr }), b = materialBenchmark(ref, { train: 20, test: 20 });
  assert.ok(b.accuracy >= 0.8, JSON.stringify({ acc: b.accuracy, cm: b.confusion }));
  for (const m of Object.keys(b.confusion)) assert.equal(Object.values(b.confusion[m]).reduce((a, c) => a + c, 0), 20);
  const e = synthMaterialEcho('soft', { seed: 4242, distanceM: 1.7, reference: ref });
  const c = classifyMaterial(materialFeatures(e.received, ref, { directLag: e.directLag, echoDistanceM: 1.7 }), b.model);
  assert.ok(c.confidence > 0 && c.confidence <= 1 && c.scores);
  assert.equal(classifyMaterial(null, b.model).confidence, null);
});
