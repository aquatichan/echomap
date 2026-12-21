// EchoMap real-device robustness helpers. Pure functions, zero deps,
// each covered by a regression test in test/robust.test.mjs.

// Weighted, outlier-rejecting summary of repeated reads.
// reads: [{distanceM, quality}] (quality = peak/noise or any positive weight;
// null distance = no read). Outliers: |d - median| > max(3 * 1.4826 * MAD, 5 cm).
// Survivors give a quality-weighted median. Rejected reads are named by index.
export function robustSummary(reads) {
  const all = reads.map((r, i) => ({ i, d: r && Number.isFinite(r.distanceM) ? r.distanceM : null, w: r && r.quality > 0 ? r.quality : 1 }));
  const valid = all.filter(r => r.d != null);
  const missing = all.filter(r => r.d == null).map(r => r.i);
  if (!valid.length) return { count: 0, effectiveN: 0, medianM: null, spreadM: null, rejected: [], missing, reliable: false };
  const med = xs => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const m0 = med(valid.map(r => r.d)), mad = med(valid.map(r => Math.abs(r.d - m0)));
  const tol = Math.max(3 * 1.4826 * mad, 0.05);
  const keep = valid.filter(r => Math.abs(r.d - m0) <= tol), rejected = valid.filter(r => Math.abs(r.d - m0) > tol).map(r => r.i);
  const s = [...keep].sort((a, b) => a.d - b.d), W = s.reduce((t, r) => t + r.w, 0);
  let acc = 0, wm = s[s.length - 1].d; for (const r of s) { acc += r.w; if (acc >= W / 2) { wm = r.d; break; } }
  const spreadM = s[s.length - 1].d - s[0].d;
  return { count: valid.length, effectiveN: keep.length, medianM: Math.round(wm * 1000) / 1000, spreadM: Math.round(spreadM * 1000) / 1000,
           rejected, missing, reliable: keep.length >= 3 && spreadM <= 0.3 };
}

// Clipping guard for the loud direct speaker->mic path. Looks at the chirp-long
// window starting at directLag; clipped if >= minRun samples sit at full scale.
export function clipStatus(seg, directLag, { chirpLen = 2400, fullScale = 0.98, minRun = 3 } = {}) {
  const a = Math.max(0, Math.round(directLag)), b = Math.min(seg.length, a + chirpLen);
  let n = 0, peak = 0;
  for (let i = a; i < b; i++) { const v = Math.abs(seg[i]); if (v > peak) peak = v; if (v >= fullScale) n++; }
  return { clipped: n >= minRun, clippedSamples: n, peak: Math.round(peak * 1000) / 1000 };
}

// Read back what the browser actually applied; requested != granted.
export function processingWarnings(settings = {}) {
  return ['echoCancellation', 'noiseSuppression', 'autoGainControl'].filter(k => settings[k] === true);
}

// Readout stability over the last N live reads. LOCKED only when every one of
// the last N reads is confident and their std dev is under 3 cm; the median is
// only claimed when LOCKED. Any uncertain read in the window => SETTLING at best.
export function stability(reads, { n = 5, lockedStd = 0.03, unstableStd = 0.10 } = {}) {
  const w = reads.slice(-n);
  const ok = w.filter(d => Number.isFinite(d));
  if (ok.length < 2) return { state: 'SETTLING', stdM: null, medianM: null, n: ok.length };
  const mean = ok.reduce((a, b) => a + b, 0) / ok.length;
  const std = Math.sqrt(ok.reduce((a, b) => a + (b - mean) ** 2, 0) / (ok.length - 1));
  const s = [...ok].sort((a, b) => a - b), m = s.length >> 1, med = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  const state = std >= unstableStd ? 'UNSTABLE' : (std < lockedStd && ok.length === n && w.length === n) ? 'LOCKED' : 'SETTLING';
  return { state, stdM: Math.round(std * 1000) / 1000, medianM: state === 'LOCKED' ? Math.round(med * 1000) / 1000 : null, n: ok.length };
}
