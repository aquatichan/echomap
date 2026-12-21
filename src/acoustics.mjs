// EchoMap experimental acoustics: surface-material guess and reverb (RT60) ->
// room-volume range. Both are labeled EXPERIMENTAL / ESTIMATE in the UI and
// return null instead of a guess when the evidence is too weak.
import { matchedFilter, speedOfSound } from './dsp.mjs';

const peakNear = (corr, lag, w = 4) => {
  let m = 0; for (let i = Math.max(0, Math.round(lag) - w); i <= Math.min(corr.length - 1, Math.round(lag) + w); i++) m = Math.max(m, Math.abs(corr[i]));
  return m;
};

// Material guess from the echo's spectral tilt. Split the chirp into its
// low half (4-7 kHz) and high half (7-10 kHz), matched-filter each, and compare
// echo/direct in each band. Hard surfaces (drywall, glass, concrete) reflect
// highs about as well as lows; soft ones (curtains, sofas, people) eat the highs.
// hfRatio = (echoHi/directHi) / (echoLo/directLo). No echo -> opening/far.
export function materialGuess(received, reference, { sampleRate = 48000, tempC = 20, directLag, echoDistanceM } = {}) {
  if (directLag == null) return { label: 'unknown', confidence: 0, reason: 'no direct path' };
  if (echoDistanceM == null) return { label: 'opening', confidence: 0.3, reason: 'no confident echo: open space, doorway, or out of range', hfRatio: null };
  const half = reference.length >> 1, taper = (x, k, N) => x * (0.5 - 0.5 * Math.cos(2 * Math.PI * k / (N - 1)));
  // re-window each half so the cut at mid-chirp doesn't throw range sidelobes over the echo
  const lo = reference.slice(0, half).map((v, k) => taper(v, k, half)), hi = reference.slice(half).map((v, k) => taper(v, k, reference.length - half));
  const echoLag = directLag + 2 * echoDistanceM / speedOfSound(tempC) * sampleRate;
  const cLo = matchedFilter(received, lo), cHi = matchedFilter(received, hi);
  const dLo = peakNear(cLo, directLag), dHi = peakNear(cHi, directLag + half);
  const eLo = peakNear(cLo, echoLag), eHi = peakNear(cHi, echoLag + half);
  if (!(dLo > 0 && dHi > 0 && eLo > 0)) return { label: 'unknown', confidence: 0, reason: 'band peaks missing', hfRatio: null };
  const hfRatio = (eHi / dHi) / (eLo / dLo);
  const r = Math.round(hfRatio * 100) / 100;
  if (hfRatio > 1.6) return { label: 'unknown', hfRatio: r, confidence: 0, reason: 'implausible spectral tilt (clutter or overlap), not guessing' };
  if (hfRatio >= 0.85) return { label: 'hard', hfRatio: r, confidence: Math.min(0.9, 0.5 + (hfRatio - 0.85)), reason: `highs reflected ${(hfRatio * 100).toFixed(0)}% as well as lows` };
  if (hfRatio <= 0.65) return { label: 'soft', hfRatio: r, confidence: Math.min(0.9, 0.5 + (0.65 - hfRatio)), reason: `highs absorbed: only ${(hfRatio * 100).toFixed(0)}% of lows` };
  return { label: 'mixed', hfRatio: r, confidence: 0.35, reason: `in-between spectral tilt (${(hfRatio * 100).toFixed(0)}%)` };
}

// RT60 by Schroeder backward integration of the matched-filter impulse
// response, T20 fit (-5 to -25 dB), extrapolated to 60 dB. Starts 3 ms after
// the direct path so the direct spike doesn't dominate; subtracts the noise
// floor estimated from the last 15% of the window. Null if < 25 dB of decay.
export function rt60Detail(received, reference, { sampleRate = 48000, directLag } = {}) {
  const fail = status => ({ rt60: null, status, edc: [], fitStartSec: null, fitEndSec: null });
  const corr = matchedFilter(received, reference);
  if (directLag == null) { let b = 0; for (let i = 1; i < corr.length; i++) if (Math.abs(corr[i]) > Math.abs(corr[b])) b = i; directLag = b; }
  const mags = []; for (let i = 0; i < corr.length; i += 13) mags.push(Math.abs(corr[i]));
  mags.sort((a, b) => a - b);
  if (Math.abs(corr[Math.round(directLag)]) < 20 * (mags[mags.length >> 1] || 1e-12)) return fail('no-impulse');
  const start = Math.round(directLag + 0.003 * sampleRate), end = corr.length - reference.length;
  if (end - start < 0.1 * sampleRate) return fail('window-too-short');
  const e = new Float64Array(end - start);
  for (let i = 0; i < e.length; i++) e[i] = corr[start + i] ** 2;
  const tailN = Math.floor(e.length * 0.15); let noise = 0;
  for (let i = e.length - tailN; i < e.length; i++) noise += e[i];
  noise /= tailN;
  const sch = new Float64Array(e.length); let acc = 0;
  for (let i = e.length - 1; i >= 0; i--) { acc += Math.max(0, e[i] - noise); sch[i] = acc; }
  if (!(sch[0] > 0)) return fail('no-decay-energy');
  const db = i => 10 * Math.log10(sch[i] / sch[0] + 1e-30);
  const edc = []; const stepN = Math.max(1, Math.floor(e.length / 120));
  for (let i = 0; i < e.length; i += stepN) edc.push([Math.round((i / sampleRate) * 10000) / 10000, Math.round(Math.max(-80, db(i)) * 10) / 10]);
  let i5 = -1, i25 = -1;
  for (let i = 0; i < e.length; i++) { const d = db(i); if (i5 < 0 && d <= -5) i5 = i; if (d <= -25) { i25 = i; break; } }
  if (i5 < 0 || i25 < 0 || i25 - i5 < 0.01 * sampleRate) return { ...fail('insufficient-decay (<25 dB above noise)'), edc };
  let n = 0, mx = 0, my = 0, sxy = 0, sxx = 0;
  for (let i = i5; i <= i25; i += 4) { const x = i / sampleRate, y = db(i); n++; mx += x; my += y; sxy += x * y; sxx += x * x; }
  const slope = (sxy - mx * my / n) / (sxx - mx * mx / n); // dB per second, negative
  if (!(slope < 0)) return { ...fail('no-slope'), edc };
  return { rt60: Math.round(-60 / slope * 1000) / 1000, status: 'ok', edc, fitStartSec: i5 / sampleRate, fitEndSec: i25 / sampleRate, slopeDbPerSec: slope };
}
export function rt60Estimate(received, reference, opts = {}) { return rt60Detail(received, reference, opts).rt60; }

// ---------- material classification (EXPERIMENTAL) ----------
// Features of one echo: per-band echo/direct ratio in 3 bands (4-6, 6-8,
// 8-10 kHz), spectral tilt (hi - lo, dB), spreading-compensated level (dB),
// and tail energy 1.5-8 ms after the echo peak (ringing/diffuse, dB).
export function materialFeatures(received, reference, { sampleRate = 48000, tempC = 20, directLag, echoDistanceM } = {}) {
  if (directLag == null || echoDistanceM == null) return null;
  const n = reference.length, thirds = [0, 1, 2].map(b => { const a = Math.floor(b * n / 3), z = Math.floor((b + 1) * n / 3), L = z - a;
    return { ref: reference.slice(a, z).map((v, k) => v * (0.5 - 0.5 * Math.cos(2 * Math.PI * k / (L - 1)))), off: a }; });
  const echoLag = directLag + 2 * echoDistanceM / speedOfSound(tempC) * sampleRate;
  const bandDb = thirds.map(({ ref, off }) => { const cc = matchedFilter(received, ref);
    return 20 * Math.log10((peakNear(cc, echoLag + off) + 1e-12) / (peakNear(cc, directLag + off) + 1e-12)); });
  const full = matchedFilter(received, reference), pk = peakNear(full, echoLag) ** 2;
  let tail = 0; const t0 = Math.round(echoLag + 0.0015 * sampleRate), t1 = Math.min(full.length, Math.round(echoLag + 0.008 * sampleRate));
  for (let i = t0; i < t1; i++) tail += full[i] ** 2;
  return { tiltDb: bandDb[2] - bandDb[0], levelDb: (bandDb[0] + bandDb[1] + bandDb[2]) / 3 + 20 * Math.log10(1 + echoDistanceM),
           tailDb: 10 * Math.log10(tail / (t1 - t0) / (pk + 1e-30) + 1e-12), bandDb };
}
export const MATERIALS = ['hard wall', 'glass', 'soft', 'opening'];
// Seeded synthetic signature for one material at distance d (ground truth for training/testing only).
export function synthMaterialEcho(kind, { seed = 1, distanceM = 2, sampleRate = 48000, reference } = {}) {
  let s = seed * 7919 + kind.length; const r = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5;
  const n = Math.round(0.12 * sampleRate), x = new Float64Array(n), lag = 240, c = speedOfSound(20);
  const eLag = Math.round(lag + 2 * distanceM / c * sampleRate), jit = 1 + r() * 0.5;
  for (let i = 0; i < reference.length; i++) x[lag + i] += reference[i];
  let echo = Array.from(reference);
  let gain = { 'hard wall': 0.8, glass: 0.9, soft: 0.45, opening: 0.025 }[kind] * jit / (1 + distanceM);
  if (kind === 'soft') { const a = Math.exp(-2 * Math.PI * (2200 + r() * 800) / sampleRate); for (let p = 0; p < 2; p++) { let y = 0; echo = echo.map(v => (y = (1 - a) * v + a * y)); } gain *= 2.2; }
  if (kind === 'opening') { // no specular wall: a few weak, smeared scatterers
    for (let k = 0; k < 6; k++) { const d = eLag + Math.round(r() * 300); for (let i = 0; i < echo.length && d + i < n; i++) x[d + i] += gain * echo[i] * r(); }
  } else for (let i = 0; i < echo.length && eLag + i < n; i++) x[eLag + i] += gain * echo[i];
  if (kind === 'glass') { // panel ringing: decaying train of weak re-radiations after the specular echo
    for (let k = 1; k <= 24; k++) { const d = eLag + k * (9 + Math.round(r() * 4)), g = gain * 0.35 * Math.exp(-k / 8) * (r() > 0 ? 1 : -1);
      for (let i = 0; i < echo.length && d + i < n; i++) x[d + i] += g * echo[i]; } }
  for (let i = 0; i < n; i++) x[i] += r() * 0.004;
  return { received: x, directLag: lag, echoDistanceM: distanceM };
}
const FEATS = f => [f.tiltDb, f.levelDb, f.tailDb];
export function trainMaterialClassifier(samples) { // [{label, features}]
  const dims = 3, all = samples.map(s => FEATS(s.features));
  const mean = [...Array(dims)].map((_, j) => all.reduce((a, v) => a + v[j], 0) / all.length);
  const sd = [...Array(dims)].map((_, j) => Math.sqrt(all.reduce((a, v) => a + (v[j] - mean[j]) ** 2, 0) / all.length) || 1);
  const centroids = {};
  for (const m of MATERIALS) { const v = samples.filter(s => s.label === m).map(s => FEATS(s.features).map((x, j) => (x - mean[j]) / sd[j]));
    if (v.length) centroids[m] = [...Array(dims)].map((_, j) => v.reduce((a, x) => a + x[j], 0) / v.length); }
  return { mean, sd, centroids };
}
export function classifyMaterial(features, model) {
  if (!features) return { label: 'opening', confidence: null, reason: 'no confident echo', scores: null };
  const z = FEATS(features).map((x, j) => (x - model.mean[j]) / model.sd[j]);
  const d2 = Object.fromEntries(Object.entries(model.centroids).map(([m, c]) => [m, c.reduce((a, v, j) => a + (v - z[j]) ** 2, 0)]));
  const w = Object.fromEntries(Object.entries(d2).map(([m, d]) => [m, Math.exp(-d / 2)])), tot = Object.values(w).reduce((a, b) => a + b, 0) || 1;
  const scores = Object.fromEntries(Object.entries(w).map(([m, v]) => [m, v / tot]));
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return { label: best[0], confidence: Math.round(best[1] * 100) / 100, scores };
}
// Build train/test sets from seeded synthetic signatures; returns model + confusion matrix on held-out seeds.
export function materialBenchmark(reference, { train = 30, test = 30 } = {}) {
  const make = (seed0, n) => MATERIALS.flatMap(m => Array.from({ length: n }, (_, k) => {
    const d = 1 + ((seed0 + k) * 0.137) % 2, e = synthMaterialEcho(m, { seed: seed0 + k, distanceM: d, reference });
    return { label: m, features: materialFeatures(e.received, reference, { directLag: e.directLag, echoDistanceM: d }) };
  }));
  const model = trainMaterialClassifier(make(1, train)), heldOut = make(1000, test);
  const confusion = Object.fromEntries(MATERIALS.map(a => [a, Object.fromEntries(MATERIALS.map(b => [b, 0]))]));
  let correct = 0;
  for (const s of heldOut) { const p = classifyMaterial(s.features, model).label; confusion[s.label][p]++; if (p === s.label) correct++; }
  return { model, confusion, accuracy: Math.round(correct / heldOut.length * 1000) / 1000, n: heldOut.length };
}

// Sabine: RT60 = 0.161 V / (S * alpha). Assume a roughly cube-ish room
// (S = 6 V^(2/3)) and a mean absorption alpha between 0.1 (bare, hard) and
// 0.3 (furnished). Then V = (6 * alpha * RT60 / 0.161)^3. Returns a range, not a number.
export function sabineVolumeRange(rt60, { alphaLo = 0.1, alphaHi = 0.3 } = {}) {
  if (!(rt60 > 0)) return null;
  const v = a => Math.round((6 * a * rt60 / 0.161) ** 3 * 10) / 10;
  return { minM3: v(alphaLo), maxM3: v(alphaHi), assumptions: `Sabine, cube-ish room, mean absorption ${alphaLo}-${alphaHi}` };
}
