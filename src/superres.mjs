// EchoMap super-resolution delay estimation. The 4-10 kHz chirp has
// B = 6 kHz, so matched-filter (Rayleigh) range resolution is
// dR = c / 2B ~ 2.9 cm: two reflectors closer than that merge into one peak.
// 15-20 cm apart is ALREADY resolved by the plain matched filter.
// Here: parametric nonlinear least squares. Model the echo region as
// sum_k a_k * s(t - tau_k) with exact fractional delays (FFT phase ramp),
// grid-search tau pairs, closed-form amplitudes, and pick model order K by a
// residual-energy penalty. Works below dR only at high SNR with the right
// model; fails on coherent near-cancelling pairs (flagged ill-conditioned)
// and is biased when the order is forced wrong. Both failures are reported.
import { fft, speedOfSound } from './dsp.mjs';
const nextPow2 = n => 1 << Math.ceil(Math.log2(n));

export function rangeResolutionM({ f0 = 4000, f1 = 10000, tempC = 20 } = {}) { return speedOfSound(tempC) / (2 * (f1 - f0)); }

// Copies of `reference` delayed by fractional sample amounts, length len.
export function fractionalDelays(reference, delays, len) {
  const n = nextPow2(len + reference.length), Rr = new Float64Array(n), Ri = new Float64Array(n);
  Rr.set(reference); fft(Rr, Ri);
  return delays.map(tau => {
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const f = k < n / 2 ? k : k - n, a = -2 * Math.PI * f * tau / n, c = Math.cos(a), s = Math.sin(a);
      re[k] = Rr[k] * c - Ri[k] * s; im[k] = Rr[k] * s + Ri[k] * c;
    }
    if (n % 2 === 0) { im[n / 2] = 0; }
    fft(re, im, true);
    return re.slice(0, len);
  });
}
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

export function superResolve(received, reference, { sampleRate = 48000, tempC = 20, directLag, centerDistanceM,
  halfWindowM = 0.08, step = 0.5, maxK = 2, penalty = 25 } = {}) {
  const c = speedOfSound(tempC), lagOf = d => directLag + 2 * d / c * sampleRate, dOf = lag => (lag - directLag) / sampleRate * c / 2;
  const lo = lagOf(centerDistanceM - halfWindowM), hi = lagOf(centerDistanceM + halfWindowM);
  const start = Math.max(0, Math.floor(lo) - 4), end = Math.min(received.length, Math.ceil(hi) + reference.length + 4), len = end - start;
  const lags = []; for (let l = lo; l <= hi; l += step) lags.push(l);
  const S = fractionalDelays(reference, lags.map(l => l - start), len), r = received.slice(start, end);
  const cv = S.map(s => dot(r, s)), G = S.map(() => new Float64Array(S.length));
  for (let i = 0; i < S.length; i++) for (let j = i; j < S.length; j++) G[i][j] = G[j][i] = dot(S[i], S[j]);
  const rr = dot(r, r);
  let b1 = null;
  for (let i = 0; i < S.length; i++) { const e = cv[i] * cv[i] / G[i][i]; if (!b1 || e > b1.e) b1 = { e, i }; }
  const k1 = { distanceM: Math.round(dOf(lags[b1.i]) * 10000) / 10000, amplitude: cv[b1.i] / G[b1.i][b1.i] };
  const res1 = rr - b1.e;
  let b2 = null;
  if (maxK >= 2) for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
    const a = G[i][i], b = G[i][j], d = G[j][j], det = a * d - b * b;
    if (det <= 1e-12 * a * d) continue;
    const x = (d * cv[i] - b * cv[j]) / det, y = (a * cv[j] - b * cv[i]) / det, e = x * cv[i] + y * cv[j];
    if (!b2 || e > b2.e) b2 = { e, i, j, x, y, cond: (a * d) / det };
  }
  const res2 = b2 ? rr - b2.e : res1, sigma2 = res2 / len;
  const useK2 = !!b2 && (res1 - res2) > penalty * sigma2;
  const k2 = b2 ? [{ distanceM: Math.round(dOf(lags[b2.i]) * 10000) / 10000, amplitude: b2.x }, { distanceM: Math.round(dOf(lags[b2.j]) * 10000) / 10000, amplitude: b2.y }] : null;
  const illConditioned = !!b2 && useK2 && (b2.cond > 50 || Math.sign(b2.x) !== Math.sign(b2.y));
  return { order: useK2 ? 2 : 1, components: useK2 ? k2 : [k1], k1, k2, illConditioned,
           residualReductionDb: Math.round(10 * Math.log10(res1 / Math.max(res2, 1e-30)) * 10) / 10,
           resolutionM: rangeResolutionM({ tempC }) };
}
