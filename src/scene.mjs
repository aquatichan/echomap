// EchoMap scene layer: sweep geometry, floor plan, 3D projection, bat-vision
// timing, spectrogram, continuous-chirp onsets. Pure functions, zero deps,
// every one covered by a synthetic ground-truth test in test/scene.test.mjs.
import { matchedFilter, findPeaks, estimateLiveDistances, echoProfile, fft, speedOfSound } from './dsp.mjs';

// ---------- headings (DeviceOrientation) ----------
export const normDeg = d => ((d % 360) + 360) % 360;
// Compass heading, degrees clockwise from north. iOS gives webkitCompassHeading
// (already clockwise); everyone else gives alpha (counter-clockwise).
export function headingFromOrientation(e) {
  if (e && Number.isFinite(e.webkitCompassHeading)) return normDeg(e.webkitCompassHeading);
  if (e && Number.isFinite(e.alpha)) return normDeg(360 - e.alpha);
  return null;
}
// Signed shortest rotation from a to b, in (-180, 180]. 350 -> 10 is +20, not -340.
export function headingDelta(a, b) { const d = normDeg(b - a); return d > 180 ? d - 360 : d; }

// ---------- sweep -> points ----------
// Heading 0 = +y ("forward"), 90 = +x (clockwise), so the map reads like a compass.
export function toXY({ headingDeg, distanceM }) {
  const a = headingDeg * Math.PI / 180;
  return { x: Math.sin(a) * distanceM, y: Math.cos(a) * distanceM };
}
// Median range per heading bin. Wrap-safe: 358 deg and 2 deg share the 0 deg bin.
export function binSweep(samples, binDeg = 5) {
  const nb = Math.round(360 / binDeg), bins = new Map();
  for (const s of samples) {
    if (!Number.isFinite(s.distanceM) || !Number.isFinite(s.headingDeg)) continue;
    const k = Math.round(normDeg(s.headingDeg) / binDeg) % nb;
    if (!bins.has(k)) bins.set(k, []);
    bins.get(k).push(s.distanceM);
  }
  return [...bins].map(([k, ds]) => {
    ds.sort((a, b) => a - b);
    const m = ds.length >> 1, med = ds.length % 2 ? ds[m] : (ds[m - 1] + ds[m]) / 2;
    return { headingDeg: k * binDeg, distanceM: med, count: ds.length };
  }).sort((a, b) => a.headingDeg - b.headingDeg);
}

// ---------- floor plan ----------
// Degrees of the circle covered by the sweep, counted in 10-degree bins.
export function headingCoverageDeg(samples, binDeg = 10) { return binSweep(samples, binDeg).length * binDeg; }
const quant = (arr, f) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(f * arr.length)))];
// Fit a rectangle (any rotation) to sweep points: for each candidate rotation,
// walls = near-extreme quantiles along the rotated axes; score = mean distance
// of points to their nearest wall. Lowest score wins. Returns walls labeled A..D
// nearest-first, corners, width x depth.
export function fitFloorPlan(samples, { minPoints = 8, minCoverageDeg = 270 } = {}) {
  const valid = samples.filter(s => Number.isFinite(s.distanceM) && Number.isFinite(s.headingDeg)), pts = valid.map(toXY);
  if (pts.length < minPoints) return null;
  // A rectangle fitted to a partial arc is invented: require the sweep to cover most of the circle.
  if (headingCoverageDeg(valid) < minCoverageDeg) return null;
  let best = null;
  for (let deg = 0; deg < 90; deg += 1) {
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    const us = pts.map(p => p.x * c + p.y * s), vs = pts.map(p => -p.x * s + p.y * c);
    const su = [...us].sort((a, b) => a - b), sv = [...vs].sort((a, b) => a - b);
    const u0 = quant(su, 0.03), u1 = quant(su, 0.97), v0 = quant(sv, 0.03), v1 = quant(sv, 0.97);
    let err = 0;
    for (let i = 0; i < pts.length; i++)
      err += Math.min(Math.abs(us[i] - u0), Math.abs(us[i] - u1), Math.abs(vs[i] - v0), Math.abs(vs[i] - v1));
    err /= pts.length;
    if (!best || err < best.err) best = { err, deg, u0, u1, v0, v1 };
  }
  const { deg, u0, u1, v0, v1, err } = best, a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const back = (u, v) => ({ x: u * c - v * s, y: u * s + v * c });
  const polygon = [back(u0, v0), back(u1, v0), back(u1, v1), back(u0, v1)];
  const r2 = x => Math.round(x * 100) / 100;
  const sides = [ // perpendicular foot from phone (origin) to each wall
    { foot: back(u0, 0), distanceM: Math.abs(u0) }, { foot: back(u1, 0), distanceM: Math.abs(u1) },
    { foot: back(0, v0), distanceM: Math.abs(v0) }, { foot: back(0, v1), distanceM: Math.abs(v1) },
  ].sort((p, q) => p.distanceM - q.distanceM);
  const walls = sides.map((w, i) => ({ label: 'ABCD'[i], distanceM: r2(w.distanceM),
    headingDeg: Math.round(normDeg(Math.atan2(w.foot.x, w.foot.y) * 180 / Math.PI)), foot: w.foot }));
  return { widthM: r2(u1 - u0), depthM: r2(v1 - v0), rotationDeg: deg, fitErrorM: r2(err), polygon, walls };
}
// Corners from range-vs-heading: in a convex room the range peaks at each corner
// (slope flips + to -); a sudden jump between neighbours is a discontinuity
// (doorway, furniture edge). Input: binSweep output.
export function detectCorners(binned, { jumpM = 0.6, minRise = 0.05 } = {}) {
  const n = binned.length, out = [];
  if (n < 5) return out;
  for (let i = 0; i < n; i++) {
    const p = binned[(i - 1 + n) % n], b = binned[i], q = binned[(i + 1) % n];
    const p2 = binned[(i - 2 + n) % n], q2 = binned[(i + 2) % n];
    if (b.distanceM >= p.distanceM && b.distanceM > q.distanceM &&
        b.distanceM - Math.min(p2.distanceM, q2.distanceM) >= minRise)
      out.push({ headingDeg: b.headingDeg, distanceM: b.distanceM, kind: 'corner' });
    else if (Math.abs(q.distanceM - b.distanceM) >= jumpM)
      out.push({ headingDeg: b.headingDeg, distanceM: b.distanceM, kind: 'discontinuity' });
  }
  return out;
}

// ---------- 3D projection (orbit camera, no WebGL needed) ----------
// World: x right, y forward, z up (metres). Camera orbits the origin at `dist`,
// yaw about z, pitch tilts it above the floor looking down.
export function projectPoint([x, y, z], { yaw = 0, pitch = 0.5, dist = 9, fov = 1.0, w = 720, h = 460 } = {}) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const x1 = x * cy - y * sy, y1 = x * sy + y * cy;
  const depth = y1 * cp - z * sp, up = y1 * sp + z * cp;
  const zc = depth + dist;
  if (zc < 0.1) return null;
  const f = (h / 2) / Math.tan(fov / 2);
  return { x: w / 2 + x1 * f / zc, y: h / 2 - up * f / zc, depth: zc };
}

// ---------- bat-vision timing ----------
// tSec = real (un-slowed) time since the chirp left the speaker. Outgoing
// wavefront radius = c*t; it reaches a wall at d/c, the echo travels back and
// is heard at 2d/c. The renderer slows this down by a stated factor.
export function batVisionState(tSec, wallsM, { tempC = 20 } = {}) {
  const c = speedOfSound(tempC);
  return { radiusM: c * tSec, c, walls: wallsM.map(d => {
    const hit = d / c, heard = 2 * d / c;
    const phase = tSec < hit ? 'outgoing' : tSec < heard ? 'returning' : 'heard';
    return { distanceM: d, phase, hitSec: hit, heardSec: heard,
             returnRadiusM: phase === 'returning' ? d - c * (tSec - hit) : null };
  }) };
}

// ---------- spectrogram ----------
export function spectrogram(signal, { sampleRate = 48000, fftSize = 256, hop = 64 } = {}) {
  const win = new Float64Array(fftSize);
  for (let i = 0; i < fftSize; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (fftSize - 1));
  const frames = [];
  for (let start = 0; start + fftSize <= signal.length; start += hop) {
    const re = new Float64Array(fftSize), im = new Float64Array(fftSize);
    for (let i = 0; i < fftSize; i++) re[i] = signal[start + i] * win[i];
    fft(re, im);
    const mag = new Float32Array(fftSize / 2);
    for (let i = 0; i < fftSize / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
    frames.push(mag);
  }
  return { frames, binHz: sampleRate / fftSize, hopSec: hop / sampleRate, frameSec: fftSize / sampleRate };
}
// Strongest local maxima of one spectrogram frame, in Hz.
export function framePeaksHz(mag, binHz, { count = 2, minSepBins = 3, minHz = 0 } = {}) {
  const cand = [];
  for (let i = Math.max(1, Math.ceil(minHz / binHz)); i < mag.length - 1; i++)
    if (mag[i] >= mag[i - 1] && mag[i] > mag[i + 1]) cand.push({ bin: i, mag: mag[i] });
  cand.sort((a, b) => b.mag - a.mag);
  const kept = [];
  for (const c of cand) { if (kept.every(k => Math.abs(k.bin - c.bin) >= minSepBins)) kept.push(c); if (kept.length >= count) break; }
  return kept.map(k => ({ hz: k.bin * binHz, mag: k.mag })).sort((a, b) => a.hz - b.hz);
}
// Instantaneous frequency of the linear chirp `delaySec` after it started (null outside it).
export function chirpTrackHz(tSec, { f0 = 4000, f1 = 10000, seconds = 0.05 } = {}) {
  return tSec < 0 || tSec > seconds ? null : f0 + (f1 - f0) * tSec / seconds;
}

// ---------- moving target ----------
export function contactEtaSec(track, distanceM) {
  if (!track || track.state !== 'approaching' || !(track.velocityMps < 0) || !Number.isFinite(distanceM)) return null;
  return Math.round(distanceM / -track.velocityMps * 10) / 10;
}

// ---------- continuous live stream (sweep / track / bat-vision) ----------
// A looping chirp every periodSec; the mic records continuously. Find each
// chirp's direct-path arrival inside a recent window: matched-filter peaks at
// >= ratio of the window max, at least 0.6 period apart, standing >= minSnr
// above the median correlation (so a window of pure noise yields nothing),
// with tailSec of audio after it so its echoes are fully captured.
export function findChirpOnsets(win, ref, { sampleRate = 48000, periodSec = 0.5, tailSec = 0.12, ratio = 0.5, minSnr = 25 } = {}) {
  const corr = matchedFilter(win, ref);
  const mags = []; for (let i = 0; i < corr.length; i += 11) mags.push(Math.abs(corr[i]));
  mags.sort((a, b) => a - b);
  const floor = mags[mags.length >> 1] || 1e-12;
  return findPeaks(corr, { thresholdRatio: ratio, minSeparation: Math.round(periodSec * 0.6 * sampleRate) })
    .filter(p => p.magnitude / floor >= minSnr && p.lag + tailSec * sampleRate <= win.length)
    .map(p => Math.round(p.lag));
}
// One live read from a segment starting just before a direct arrival. Same
// detector settings as the 5-chirp preflight path. distanceM is null unless the
// echo-profile confidence gate passes (honesty: no fabricated points).
export function liveRead(seg, ref, { sampleRate = 48000, tempC = 20, cal = 0 } = {}) {
  const { directLag, estimates } = estimateLiveDistances(seg, ref,
    { sampleRate, tempC, extraOffsetSamples: cal, thresholdRatio: 0.12, minDistanceM: 0.5 });
  const profile = echoProfile(seg, ref, { sampleRate, tempC, directLag });
  const raw = estimates.length ? estimates[0].distanceM : null;
  // Near-field ringing: on a real phone the speaker/body keeps ringing after
  // the direct path, so the profile has a loud decaying tail through the first
  // ~0.3-0.9 m whose bumps are not walls. A peak counts only if it is
  // PROMINENT: 1.5x louder than everything 6-25 cm in front of it. Ringing bumps
  // sit on the falling slope of louder ringing and fail; a wall echo past the
  // ringing passes. (A peak at the 0.30 m window edge with a louder blind zone
  // in front of it is the same skirt -- the phone touching a wall.)
  const MIN = 0.3, LEAD0 = 0.06, LEAD1 = 0.25, PROM = 1.5;
  const pts = profile.points;
  const ahead = d => Math.max(0, ...pts.filter(p => p.distanceM >= Math.max(0.08, d - LEAD1) && p.distanceM <= d - LEAD0).map(p => p.magnitude));
  const cands = profile.peaks.filter(p => p.distanceM >= MIN && p.snr >= 10 && p.magnitude >= 0.03 && p.magnitude >= PROM * ahead(p.distanceM));
  let distanceM = null, echoQuality = 'none';
  if (profile.confidence === 'confident' && cands.length) {
    // Nearest prominent peak comparable to the strongest prominent one, so a
    // weak clutter bump is not reported under the wall's confidence.
    const top = Math.max(...cands.map(p => p.magnitude));
    distanceM = cands.filter(p => p.magnitude >= 0.5 * top).sort((p, q) => p.distanceM - q.distanceM)[0].distanceM;
    echoQuality = 'clear';
  } else if (profile.confidence === 'confident') {
    // Cluttered surroundings (rubble, trees, furniture all around): a dense
    // wash of echoes means nothing is 1.5x above its lead-in. Never block the
    // reading on that -- the user cannot "step back" under rubble. Report the
    // nearest echo past the ringing skirt (>= 0.45 m) that still rises above
    // what is just in front of it, labelled cluttered. Plausibility: an echo
    // from >= 0.45 m cannot be nearly as loud as the direct path (> 0.6x is a
    // correlation sidelobe, e.g. a mismatched waveform) and needs snr >= 20.
    const c2 = profile.peaks.filter(p => p.distanceM >= 0.45 && p.snr >= 20 && p.magnitude >= 0.03 && p.magnitude <= 0.6 && p.magnitude >= 1.15 * ahead(p.distanceM))
      .sort((p, q) => p.distanceM - q.distanceM);
    if (c2.length) { distanceM = c2[0].distanceM; echoQuality = 'cluttered'; }
  }
  // nearField: something (or the phone's own ringing) within 0.3 m dominates.
  // Informational only; tooClose means near-field AND no reading at all.
  const blind = Math.max(0, ...pts.filter(p => p.distanceM >= 0.08 && p.distanceM < MIN).map(p => p.magnitude));
  const topAll = Math.max(0, ...profile.peaks.map(p => p.magnitude));
  const nearField = profile.peaks.length > 0 && blind >= topAll;
  const tooClose = distanceM == null && nearField;
  return { directLag, profile, rawDistanceM: raw, distanceM, tooClose, nearField, echoQuality };
}
