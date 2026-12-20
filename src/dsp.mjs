// EchoMap DSP core: FMCW-style chirp + FFT matched filter. No dependencies.
// Distance from echo delay: d = c * tau / 2 (round trip).
export function speedOfSound(tempC = 20) { return 331.3 + 0.606 * tempC; } // m/s, dry air approx
export function chirp({ sampleRate = 48000, seconds = 0.05, f0 = 4000, f1 = 10000, amplitude = 0.8 } = {}) {
  const n = Math.round(sampleRate * seconds), out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate, k = (f1 - f0) / seconds;
    const phase = 2 * Math.PI * (f0 * t + 0.5 * k * t * t);
    const win = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)); // Hann
    out[i] = amplitude * win * Math.sin(phase);
  }
  return out;
}
export function fft(re, im, invert = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = 2 * Math.PI / len * (invert ? 1 : -1);
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cwr = 1, cwi = 0;
      for (let j = 0; j < len / 2; j++) {
        const ur = re[i+j], ui = im[i+j];
        const vr = re[i+j+len/2] * cwr - im[i+j+len/2] * cwi;
        const vi = re[i+j+len/2] * cwi + im[i+j+len/2] * cwr;
        re[i+j] = ur + vr; im[i+j] = ui + vi;
        re[i+j+len/2] = ur - vr; im[i+j+len/2] = ui - vi;
        [cwr, cwi] = [cwr * wr - cwi * wi, cwr * wi + cwi * wr];
      }
    }
  }
  if (invert) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const nextPow2 = n => 1 << Math.ceil(Math.log2(n));
// Cross-correlation of received with reference via FFT. Returns magnitude per lag (samples).
export function matchedFilter(received, reference) {
  const n = nextPow2(received.length + reference.length);
  const rr = new Float64Array(n), ri = new Float64Array(n);
  const fr = new Float64Array(n), fi = new Float64Array(n);
  rr.set(received); fr.set(reference);
  fft(rr, ri); fft(fr, fi);
  for (let i = 0; i < n; i++) { // R * conj(F)
    const a = rr[i] * fr[i] + ri[i] * fi[i];
    const b = ri[i] * fr[i] - rr[i] * fi[i];
    rr[i] = a; ri[i] = b;
  }
  fft(rr, ri, true);
  return rr.slice(0, received.length);
}
export function findPeaks(corr, { minLag = 0, maxLag = corr.length - 1, thresholdRatio = 0.25, minSeparation = 40 } = {}) {
  let max = 0; for (let i = minLag; i <= maxLag; i++) max = Math.max(max, Math.abs(corr[i]));
  const peaks = [];
  for (let i = Math.max(1, minLag); i < Math.min(corr.length - 1, maxLag); i++) {
    const v = Math.abs(corr[i]);
    if (v < thresholdRatio * max) continue;
    if (v < Math.abs(corr[i-1]) || v < Math.abs(corr[i+1])) continue;
    // parabolic interpolation for sub-sample lag
    const a = Math.abs(corr[i-1]), b = v, c = Math.abs(corr[i+1]);
    const delta = (a - c) / (2 * (a - 2*b + c) || 1);
    peaks.push({ lag: i + delta, magnitude: v });
  }
  peaks.sort((x, y) => y.magnitude - x.magnitude);
  const kept = [];
  for (const p of peaks) if (kept.every(k => Math.abs(k.lag - p.lag) >= minSeparation)) kept.push(p);
  return kept.sort((x, y) => x.lag - y.lag);
}
// Auto-calibrate the direct speaker->mic lag: it is the strongest correlation peak
// in the recording. Live WebAudio round-trip latency (output + input) is unknown and
// device-dependent — often 50–300 ms, i.e. thousands of samples — so assuming the
// direct path arrives when playback was triggered puts every echo outside the search
// window. Finding the direct peak first makes live ranging latency-invariant.
export function calibrateDirectLag(received, reference) {
  const corr = matchedFilter(received, reference);
  let best = 0;
  for (let i = 1; i < corr.length; i++) if (Math.abs(corr[i]) > Math.abs(corr[best])) best = i;
  if (best === 0 || best === corr.length - 1) return best;
  const a = Math.abs(corr[best - 1]), b = Math.abs(corr[best]), c = Math.abs(corr[best + 1]);
  return best + (a - c) / (2 * (a - 2 * b + c) || 1);
}
// Live-mode estimate: auto-calibrate direct lag, then measure echoes relative to it.
// extraOffsetSamples lets the user nudge for speaker/mic geometry after a tape check.
export function estimateLiveDistances(received, reference, opts = {}) {
  const { extraOffsetSamples = 0, ...rest } = opts;
  const directLag = calibrateDirectLag(received, reference) + extraOffsetSamples;
  return { directLag, estimates: estimateDistances(received, reference, { ...rest, directLag }) };
}
// Estimate wall distances. directLag = lag of direct speaker->mic path (calibration).
export function estimateDistances(received, reference, { sampleRate = 48000, tempC = 20, directLag = 0, maxDistanceM = 8, minDistanceM = 0.3, thresholdRatio = 0.2 } = {}) {
  const corr = matchedFilter(received, reference);
  const c = speedOfSound(tempC);
  const lagFor = d => directLag + (2 * d / c) * sampleRate;
  const peaks = findPeaks(corr, { minLag: Math.floor(lagFor(minDistanceM)), maxLag: Math.ceil(lagFor(maxDistanceM)), thresholdRatio });
  return peaks.map(p => ({
    distanceM: Math.round(((p.lag - directLag) / sampleRate) * c / 2 * 1000) / 1000,
    magnitude: p.magnitude, lag: p.lag,
  }));
}

// Summarize repeated live reads: median is robust to one garbage chirp
// (a cough, a door, AGC pumping) in a way a single read or a mean is not.
export function summarizeReads(reads) {
  const ds = reads.filter(d => Number.isFinite(d)).sort((a, b) => a - b);
  if (!ds.length) return { count: 0, medianM: null, spreadM: null, reliable: false };
  const mid = Math.floor(ds.length / 2);
  const medianM = ds.length % 2 ? ds[mid] : (ds[mid - 1] + ds[mid]) / 2;
  const spreadM = ds[ds.length - 1] - ds[0];
  return { count: ds.length, medianM: Math.round(medianM * 1000) / 1000,
           spreadM: Math.round(spreadM * 1000) / 1000,
           reliable: ds.length >= 3 && spreadM <= 0.3 };
}
