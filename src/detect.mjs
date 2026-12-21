// EchoMap detection layer: analytic (complex) matched filter, cell-averaging
// CFAR, and coherent multi-chirp integration. Zero deps, seeded tests in
// test/detect.test.mjs.
import { fft, speedOfSound } from './dsp.mjs';
const nextPow2 = n => 1 << Math.ceil(Math.log2(n));

// Complex matched filter: cross-correlation with negative frequencies zeroed
// (analytic signal), so |z| is the smooth envelope and arg z the carrier phase.
export function analyticCorrelation(received, reference) {
  const n = nextPow2(received.length + reference.length);
  const rr = new Float64Array(n), ri = new Float64Array(n), fr = new Float64Array(n), fi = new Float64Array(n);
  rr.set(received); fr.set(reference); fft(rr, ri); fft(fr, fi);
  for (let i = 0; i < n; i++) {
    const a = rr[i] * fr[i] + ri[i] * fi[i], b = ri[i] * fr[i] - rr[i] * fi[i];
    const w = i === 0 || i === n / 2 ? 1 : i < n / 2 ? 2 : 0;
    rr[i] = a * w; ri[i] = b * w;
  }
  fft(rr, ri, true);
  return { re: rr.slice(0, received.length), im: ri.slice(0, received.length) };
}
export function envelopePower({ re, im }) {
  const p = new Float64Array(re.length);
  for (let i = 0; i < re.length; i++) p[i] = re[i] * re[i] + im[i] * im[i];
  return p;
}

// Cell-averaging CFAR. For each cell under test: noise = mean power of the
// training cells on both sides beyond the guard cells (restricted to
// [minLag, maxLag] so the direct path never pollutes the estimate);
// threshold = alpha * noise with alpha = N (Pfa^(-1/N) - 1) for exponential
// (square-law) noise. Adjacent crossings merge to their local maximum.
// quality = power / local background (the signal-quality score).
export function caCfar(power, { guard = 10, train = 48, pfa = 1e-6, minLag = 0, maxLag = power.length - 1, minSep = null } = {}) {
  const ps = new Float64Array(power.length + 1);
  for (let i = 0; i < power.length; i++) ps[i + 1] = ps[i] + power[i];
  const threshold = new Float64Array(power.length).fill(NaN), hits = [];
  for (let i = minLag; i <= maxLag; i++) {
    const l0 = Math.max(minLag, i - guard - train), l1 = i - guard - 1;
    const r0 = i + guard + 1, r1 = Math.min(maxLag, i + guard + train);
    let s = 0, cnt = 0;
    if (l1 >= l0) { s += ps[l1 + 1] - ps[l0]; cnt += l1 - l0 + 1; }
    if (r1 >= r0) { s += ps[r1 + 1] - ps[r0]; cnt += r1 - r0 + 1; }
    if (cnt < train) continue;
    const noise = s / cnt, alpha = cnt * (Math.pow(pfa, -1 / cnt) - 1);
    threshold[i] = alpha * noise;
    if (power[i] > threshold[i]) hits.push({ index: i, power: power[i], noise, quality: power[i] / (noise || 1e-30) });
  }
  hits.sort((a, b) => b.power - a.power);
  const sep = minSep ?? 2 * guard, kept = [];
  for (const h of hits) if (kept.every(k => Math.abs(k.index - h.index) >= sep)) kept.push(h);
  return { threshold, detections: kept.sort((a, b) => a.index - b.index) };
}

// CFAR ranging on one recording: auto-calibrate on the direct path, run CFAR
// over [minDistanceM, maxDistanceM], convert detections to metres with
// parabolic sub-sample refinement on the envelope. Also returns a binned dB
// view (normalised to the direct path) of power and threshold for plotting.
export function cfarRange(received, reference, { sampleRate = 48000, tempC = 20, directLag = null,
  minDistanceM = 0.3, maxDistanceM = 6, pfa = 1e-6, guard = 10, train = 48, bins = 240 } = {}) {
  const z = analyticCorrelation(received, reference), p = envelopePower(z);
  if (directLag == null) { let b = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[b]) b = i; directLag = b; }
  const c = speedOfSound(tempC), lagFor = d => directLag + 2 * d / c * sampleRate;
  const minLag = Math.max(0, Math.floor(lagFor(minDistanceM))), maxLag = Math.min(p.length - 2, Math.ceil(lagFor(maxDistanceM)));
  const { threshold, detections } = caCfar(p, { guard, train, pfa, minLag, maxLag });
  const dp = p[Math.round(directLag)] || 1e-30, env = i => Math.sqrt(p[i]);
  const dets = detections.map(d => {
    const a = env(d.index - 1), b = env(d.index), cc = env(d.index + 1);
    const lag = d.index + (a - cc) / (2 * (a - 2 * b + cc) || 1);
    return { distanceM: Math.round((lag - directLag) / sampleRate * c / 2 * 1000) / 1000, lag,
             quality: d.quality, qualityDb: Math.round(10 * Math.log10(d.quality) * 10) / 10, relDb: 10 * Math.log10(d.power / dp) };
  });
  const view = [];
  for (let b = 0; b < bins; b++) {
    const d0 = b / bins * maxDistanceM, d1 = (b + 1) / bins * maxDistanceM;
    let mp = 0, ts = 0, tn = 0;
    for (let i = Math.max(0, Math.floor(lagFor(d0))); i <= Math.min(p.length - 1, Math.ceil(lagFor(d1))); i++) {
      mp = Math.max(mp, p[i]); if (Number.isFinite(threshold[i])) { ts += threshold[i]; tn++; }
    }
    view.push({ distanceM: (d0 + d1) / 2, powerDb: 10 * Math.log10(mp / dp + 1e-12), thresholdDb: tn ? 10 * Math.log10(ts / tn / dp + 1e-12) : null });
  }
  return { directLag, detections: dets, view, minDistanceM, maxDistanceM };
}

// Coherent multi-chirp integration. Each chirp's complex correlation is
// shifted so its direct path lands on the first chirp's, and rotated by the
// conjugate of its direct-path phase (removes latency jitter and carrier
// phase). Then: single = |z0|^2, noncoherent = mean |zk|^2, coherent =
// |mean zk|^2. Uncorrelated noise averages down in coherent mode; a stable
// echo does not. If the echo's phase drifts between chirps (motion), coherent
// gain collapses: that failure is reported, not hidden.
export function integrateChirps(segments, reference) {
  const zs = segments.map(s => analyticCorrelation(s, reference));
  const dl = zs.map(z => { let b = 0; for (let i = 1; i < z.re.length; i++) if (z.re[i] ** 2 + z.im[i] ** 2 > z.re[b] ** 2 + z.im[b] ** 2) b = i; return b; });
  const d0 = dl[0], len = Math.min(...zs.map((z, k) => z.re.length - Math.max(0, dl[k] - d0))) - 1;
  const N = segments.length, cr = new Float64Array(len), ci = new Float64Array(len), nc = new Float64Array(len), single = new Float64Array(len);
  zs.forEach((z, k) => {
    const sh = dl[k] - d0, m = Math.hypot(z.re[dl[k]], z.im[dl[k]]) || 1, pr = z.re[dl[k]] / m, pi = -z.im[dl[k]] / m;
    for (let j = 0; j < len; j++) {
      const i = j + sh; if (i < 0 || i >= z.re.length) continue;
      const re = z.re[i] * pr - z.im[i] * pi, im = z.re[i] * pi + z.im[i] * pr;
      cr[j] += re / N; ci[j] += im / N; nc[j] += (re * re + im * im) / N;
      if (k === 0) single[j] = re * re + im * im;
    }
  });
  const coherent = new Float64Array(len); for (let j = 0; j < len; j++) coherent[j] = cr[j] ** 2 + ci[j] ** 2;
  return { directLag: d0, single, noncoherent: nc, coherent };
}
// Peak-to-floor in dB: power at idx (max within +-w) over the median of the
// power in [lo, hi) excluding +-excl around idx.
export function peakToFloorDb(power, idx, { lo, hi, w = 3, excl = 40 } = {}) {
  let pk = 0; for (let i = idx - w; i <= idx + w; i++) pk = Math.max(pk, power[i]);
  const fl = []; for (let i = lo; i < hi; i++) if (Math.abs(i - idx) > excl) fl.push(power[i]);
  fl.sort((a, b) => a - b);
  return 10 * Math.log10(pk / (fl[fl.length >> 1] || 1e-30));
}
