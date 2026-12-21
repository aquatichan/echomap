// EchoMap micro-motion (EXPERIMENTAL). Track the echo's carrier phase at one
// stable range bin across chirps ("slow time"), referenced to the direct path
// so audio-latency jitter cancels. Displacement = phase * lambda / (4 pi).
// A periodic-motion detector looks for a clear spectral peak at 0.1-0.8 Hz
// with a minimum amplitude. Language: "periodic micro-motion", never health.
import { analyticCorrelation } from './detect.mjs';
import { speedOfSound } from './dsp.mjs';

export function slowTimePhase(segments, reference, { sampleRate = 48000, tempC = 20, rangeM, centerHz = 7000 } = {}) {
  const c = speedOfSound(tempC), off = 2 * rangeM / c * sampleRate;
  let bin = null; const phases = [], mags = [];
  for (const seg of segments) {
    const z = analyticCorrelation(seg, reference), p = i => z.re[i] ** 2 + z.im[i] ** 2;
    let d = 0; for (let i = 1; i < z.re.length; i++) if (p(i) > p(d)) d = i;
    if (bin === null) { // choose the stable echo bin once (peak within +-6 samples of the expected range)
      let b = Math.round(d + off); for (let i = b - 6; i <= b + 6; i++) if (p(i) > p(b)) b = i; bin = b - d;
    }
    const e = d + bin, re = z.re[e] * z.re[d] + z.im[e] * z.im[d], im = z.im[e] * z.re[d] - z.re[e] * z.im[d];
    phases.push(Math.atan2(im, re)); mags.push(Math.sqrt(p(e) / p(d)));
  }
  for (let k = 1; k < phases.length; k++) { while (phases[k] - phases[k - 1] > Math.PI) phases[k] -= 2 * Math.PI; while (phases[k] - phases[k - 1] < -Math.PI) phases[k] += 2 * Math.PI; }
  const lambda = c / centerHz;
  // phase advances as the path shortens: displacement (+ = moving away) = -phase * lambda / 4pi
  return { phases, mags, displacementM: phases.map(ph => -ph * lambda / (4 * Math.PI)), binOffsetSamples: bin };
}
export function detectPeriodicMotion(series, { frameRate = 2, fMin = 0.1, fMax = 0.8, minScore = 10, minAmplitudeM = 0.0005 } = {}) {
  const n = series.length; if (n < 16) return { detected: false, reason: 'need >= 16 frames', freqHz: null, amplitudeMm: null, score: 0 };
  const t = series.map((_, k) => k / frameRate), mt = t.reduce((a, b) => a + b) / n, my = series.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0; for (let k = 0; k < n; k++) { sxy += (t[k] - mt) * (series[k] - my); sxx += (t[k] - mt) ** 2; }
  const y = series.map((v, k) => v - my - sxy / sxx * (t[k] - mt)); // detrended
  const grid = []; for (let f = fMin; f <= Math.min(fMax, frameRate / 2); f += 0.005) {
    let re = 0, im = 0; for (let k = 0; k < n; k++) { re += y[k] * Math.cos(2 * Math.PI * f * t[k]); im -= y[k] * Math.sin(2 * Math.PI * f * t[k]); }
    grid.push({ f, pow: re * re + im * im, amp: 2 * Math.hypot(re, im) / n });
  }
  const best = grid.reduce((a, b) => b.pow > a.pow ? b : a), sorted = grid.map(g => g.pow).sort((a, b) => a - b);
  const score = best.pow / (sorted[sorted.length >> 1] || 1e-30);
  const detected = score >= minScore && best.amp >= minAmplitudeM;
  return { detected, freqHz: Math.round(best.f * 1000) / 1000, cyclesPerMin: Math.round(best.f * 600) / 10, amplitudeMm: Math.round(best.amp * 10000) / 10, score: Math.round(score * 10) / 10,
           reason: detected ? 'clear periodic peak' : score < minScore ? 'no clear periodic peak' : 'periodic peak below amplitude floor' };
}
