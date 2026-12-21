import test from 'node:test'; import assert from 'node:assert/strict';
import { chirp, speedOfSound, fft } from '../src/dsp.mjs';
import { cfarRange } from '../src/detect.mjs';
import { mSequence, codedWaveform, peakSidelobeDb } from '../src/codes.mjs';

const sr = 48000, c = speedOfSound(20);
const rng = seed => { let s = seed; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5; };
const add = (x, w, delay, g) => { const d0 = Math.floor(delay), f = delay - d0; for (let i = 0; i < w.length; i++) { if (d0 + i + 1 >= x.length) break; x[d0 + i] += g * w[i] * (1 - f); x[d0 + i + 1] += g * w[i] * f; } };
// own direct + own echo at 2.0 m; optional interferer waveform arriving as if from 1.0 m; optional in-band "music"
function scene(own, { other = null, otherGain = 0.5, music = 0, seed = 1 } = {}) {
  const x = new Float64Array(Math.round(0.16 * sr)), lag = 300;
  add(x, own, lag, 1); add(x, own, lag + 2 * 2.0 / c * sr, 0.3);
  if (other) add(x, other, lag + 2 * 1.0 / c * sr, otherGain);
  const r = rng(seed);
  for (let i = 0; i < x.length; i++) {
    x[i] += r() * 0.02;
    if (music) for (const [f, a] of [[4400, 1], [5500, 0.7], [6600, 0.5], [8800, 0.4]]) x[i] += music * a * Math.sin(2 * Math.PI * f * i / sr + f);
  }
  return { x, lag };
}
const near = (dets, d, tol = 0.05) => dets.some(e => Math.abs(e.distanceM - d) <= tol);

test('m-sequence is balanced, length 2^n-1, and its periodic autocorrelation is two-valued', () => {
  const m = mSequence(7); assert.equal(m.length, 127); assert.equal(Math.abs(m.reduce((a, b) => a + b, 0)), 1);
  for (const sh of [1, 5, 60]) assert.equal(m.reduce((s, v, i) => s + v * m[(i + sh) % 127], 0), -1);
  assert.notDeepEqual(mSequence(7, 'b'), m);
});
test('coded waveforms keep their energy in the 4-10 kHz band (audible band, same as chirp)', () => {
  for (const type of ['mseq', 'zc']) {
    const w = codedWaveform({ type }), n = 8192, re = new Float64Array(n), im = new Float64Array(n); re.set(w.slice(0, n)); fft(re, im);
    let inb = 0, tot = 0; for (let k = 1; k < n / 2; k++) { const e = re[k] ** 2 + im[k] ** 2, f = k * sr / n; tot += e; if (f >= 4000 && f <= 10000) inb += e; }
    assert.ok(inb / tot > 0.9, `${type} in-band ${(inb / tot).toFixed(3)}`);
  }
});
test('sidelobe comparison is measured and reported (chirp vs m-seq vs ZC)', () => {
  const ch = peakSidelobeDb(chirp({})), ms = peakSidelobeDb(codedWaveform({ type: 'mseq' })), zc = peakSidelobeDb(codedWaveform({ type: 'zc' }));
  for (const p of [ch, ms, zc]) assert.ok(p.pslDb < -10 && p.mainlobeSamples > 0, JSON.stringify({ ch, ms, zc }));
});
test('interference: another phone with the SAME chirp makes a ghost; a different code rejects it', () => {
  const ch = chirp({}), a = codedWaveform({ type: 'mseq' }), b = codedWaveform({ type: 'mseq', variant: 'b' });
  const s1 = scene(ch, { other: ch }), r1 = cfarRange(s1.x, ch, { directLag: s1.lag });
  assert.ok(near(r1.detections, 2.0) && near(r1.detections, 1.0), 'chirp should see ghost: ' + JSON.stringify(r1.detections));
  const s2 = scene(a, { other: b }), r2 = cfarRange(s2.x, a, { directLag: s2.lag });
  assert.ok(near(r2.detections, 2.0), JSON.stringify(r2.detections));
  assert.ok(!near(r2.detections, 1.0, 0.1), 'coded ghost: ' + JSON.stringify(r2.detections));
});
test('in-band "music" tones: chirp and coded ranging both still lock on the 2.0 m wall', () => {
  for (const w of [chirp({}), codedWaveform({ type: 'zc' })]) {
    const s = scene(w, { music: 0.3, seed: 5 }), r = cfarRange(s.x, w, { directLag: s.lag });
    assert.ok(near(r.detections, 2.0, 0.03), JSON.stringify(r.detections));
  }
});

import { distressPing } from '../src/codes.mjs';
import { matchedFilter } from '../src/dsp.mjs';
test('E12 distress ping: low duty cycle (<1%) and a ping buried in noise is still found at the right time', () => {
  const sr = 48000, d = distressPing({ sampleRate: sr });
  assert.ok(d.dutyPct < 1 && d.dutyPct > 0, String(d.dutyPct));
  let s = 9; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5;
  const rec = new Float64Array(sr), at = 20000; for (let i = 0; i < rec.length; i++) rec[i] = rnd() * 0.5;
  for (let i = 0; i < d.ping.length; i++) rec[at + i] += 0.05 * d.ping[i];   // ping ~ -20 dB below the noise
  const c = matchedFilter(rec, d.ping); let best = 0; for (let i = 0; i < c.length; i++) if (Math.abs(c[i]) > Math.abs(c[best])) best = i;
  assert.ok(Math.abs(best - at) <= 2, `found at ${best}, truth ${at}`);
});
