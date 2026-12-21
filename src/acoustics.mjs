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
export function rt60Estimate(received, reference, { sampleRate = 48000, directLag } = {}) {
  const corr = matchedFilter(received, reference);
  if (directLag == null) { let b = 0; for (let i = 1; i < corr.length; i++) if (Math.abs(corr[i]) > Math.abs(corr[b])) b = i; directLag = b; }
  const mags = []; for (let i = 0; i < corr.length; i += 13) mags.push(Math.abs(corr[i]));
  mags.sort((a, b) => a - b);
  if (Math.abs(corr[Math.round(directLag)]) < 20 * (mags[mags.length >> 1] || 1e-12)) return null; // no real impulse
  const start = Math.round(directLag + 0.003 * sampleRate), end = corr.length - reference.length;
  if (end - start < 0.1 * sampleRate) return null;
  const e = new Float64Array(end - start);
  for (let i = 0; i < e.length; i++) e[i] = corr[start + i] ** 2;
  const tailN = Math.floor(e.length * 0.15); let noise = 0;
  for (let i = e.length - tailN; i < e.length; i++) noise += e[i];
  noise /= tailN;
  const sch = new Float64Array(e.length); let acc = 0;
  for (let i = e.length - 1; i >= 0; i--) { acc += Math.max(0, e[i] - noise); sch[i] = acc; }
  if (!(sch[0] > 0)) return null;
  const db = i => 10 * Math.log10(sch[i] / sch[0] + 1e-30);
  let i5 = -1, i25 = -1;
  for (let i = 0; i < e.length; i++) { const d = db(i); if (i5 < 0 && d <= -5) i5 = i; if (d <= -25) { i25 = i; break; } }
  if (i5 < 0 || i25 < 0 || i25 - i5 < 0.01 * sampleRate) return null;
  let n = 0, mx = 0, my = 0, sxy = 0, sxx = 0;
  for (let i = i5; i <= i25; i += 4) { const x = i / sampleRate, y = db(i); n++; mx += x; my += y; sxy += x * y; sxx += x * x; }
  const slope = (sxy - mx * my / n) / (sxx - mx * mx / n); // dB per second, negative
  if (!(slope < 0)) return null;
  return Math.round(-60 / slope * 1000) / 1000;
}

// Sabine: RT60 = 0.161 V / (S * alpha). Assume a roughly cube-ish room
// (S = 6 V^(2/3)) and a mean absorption alpha between 0.1 (bare, hard) and
// 0.3 (furnished). Then V = (6 * alpha * RT60 / 0.161)^3. Returns a range, not a number.
export function sabineVolumeRange(rt60, { alphaLo = 0.1, alphaHi = 0.3 } = {}) {
  if (!(rt60 > 0)) return null;
  const v = a => Math.round((6 * a * rt60 / 0.161) ** 3 * 10) / 10;
  return { minM3: v(alphaLo), maxM3: v(alphaHi), assumptions: `Sabine, cube-ish room, mean absorption ${alphaLo}-${alphaHi}` };
}
