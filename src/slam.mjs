// EchoMap acoustic SLAM-lite (approximate). Map = rectangle fitted from the
// first full rotation (fitFloorPlan). Pose = (x, y, gyro bias) tracked by a
// seeded particle filter: gyro heading minus bias gives the ray direction, the
// range read is compared with the ray cast to the map wall (robust likelihood
// with an outlier floor for clutter). Loop closure: when the phone comes back
// to where it mapped, aligning the new range-vs-heading curve to the first
// one measures accumulated gyro drift directly.
import { fitFloorPlan, binSweep, headingDelta } from './scene.mjs';

export function rayToPolygon(x, y, headingDeg, poly) {
  const h = headingDeg * Math.PI / 180, dx = Math.sin(h), dy = Math.cos(h); let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], ex = q.x - p.x, ey = q.y - p.y, den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((p.x - x) * ey - (p.y - y) * ex) / den, u = ((p.x - x) * dy - (p.y - y) * dx) / den;
    if (t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) best = Math.min(best, t);
  }
  return best;
}
// Heading offset (deg) that best aligns pass B's range-vs-heading curve onto pass A's.
export function loopClosureOffset(passA, passB, { binDeg = 5, searchDeg = 30 } = {}) {
  const A = binSweep(passA, binDeg); if (A.length < 12) return null;
  const at = h => { // circular linear interpolation of pass A's range-vs-heading curve
    h = ((h % 360) + 360) % 360; let i = A.findIndex(b => b.headingDeg > h); if (i < 0) i = 0;
    const b = A[i], a = A[(i - 1 + A.length) % A.length], span = ((b.headingDeg - a.headingDeg) + 360) % 360 || 360;
    const f = (((h - a.headingDeg) + 360) % 360) / span; return a.distanceM + (b.distanceM - a.distanceM) * f; };
  const B = passB.filter(p => Number.isFinite(p.distanceM));
  let best = null;
  for (let off = -searchDeg; off <= searchDeg; off += 0.25) {
    const res = B.map(p => Math.abs(at(p.headingDeg - off) - p.distanceM)).sort((x, y) => x - y);
    const m = res.slice(0, Math.ceil(res.length * 0.8)).reduce((x, y) => x + y, 0) / Math.ceil(res.length * 0.8); // trimmed: ignores clutter
    if (!best || m < best.residualM) best = { offsetDeg: off, residualM: m };
  }
  return best;
}
export function createSlam(polygon, { particles = 400, seed = 1, sigmaMove = 0.05, sigmaBias = 0.3, sigmaRange = 0.08, outlier = 0.15 } = {}) {
  let s = seed; const u = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const g = () => { let a = 0; for (let i = 0; i < 6; i++) a += u(); return (a - 3) * Math.SQRT2; }; // ~N(0,1)
  let P = Array.from({ length: particles }, () => ({ x: g() * 0.05, y: g() * 0.05, b: 0, w: 1 / particles }));
  function step(gyroDeg, rangeM) {
    for (const p of P) { p.x += g() * sigmaMove; p.y += g() * sigmaMove; p.b += g() * sigmaBias; }
    if (Number.isFinite(rangeM)) {
      let tot = 0;
      for (const p of P) {
        const pr = rayToPolygon(p.x, p.y, gyroDeg - p.b, polygon);
        const like = Number.isFinite(pr) ? Math.exp(-((rangeM - pr) ** 2) / (2 * sigmaRange ** 2)) + outlier : outlier * 0.1;
        p.w *= like; tot += p.w;
      }
      for (const p of P) p.w /= tot || 1;
      const ess = 1 / P.reduce((a, p) => a + p.w * p.w, 0);
      if (ess < P.length / 2) { // systematic resampling
        const out = [], n = P.length; let c = P[0].w, i = 0; const r0 = u() / n;
        for (let m = 0; m < n; m++) { const t = r0 + m / n; while (t > c && i < n - 1) c += P[++i].w; out.push({ ...P[i], w: 1 / n }); }
        P = out;
      }
    }
    return estimate();
  }
  function estimate() {
    let x = 0, y = 0, b = 0; for (const p of P) { x += p.w * p.x; y += p.w * p.y; b += p.w * p.b; }
    let vx = 0; for (const p of P) vx += p.w * ((p.x - x) ** 2 + (p.y - y) ** 2);
    return { x, y, biasDeg: b, spreadM: Math.sqrt(vx) };
  }
  return { step, estimate };
}
// Synthetic benchmark with known path. Room w x h, phone starts at (px, py)
// in room coords; map frame = start frame. Returns trajectories + errors.
export function runSyntheticSlam({ w = 5, h = 4, px = 2.5, py = 2, seed = 1, driftPerStepDeg = 0.06, noiseM = 0.02, outlierRate = 0.05 } = {}) {
  let s = seed * 31 + 7; const u = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const roomPoly = [{ x: -px, y: -py }, { x: w - px, y: -py }, { x: w - px, y: h - py }, { x: -px, y: h - py }]; // start frame
  const read = (x, y, hd) => { if (u() < outlierRate) return 0.4 + u() * 0.6; return rayToPolygon(x, y, hd, roomPoly) + (u() - 0.5) * 2 * noiseM * 1.7; };
  const mapping = []; for (let k = 0; k < 72; k++) mapping.push({ headingDeg: k * 5, distanceM: read(0, 0, k * 5) });
  const plan = fitFloorPlan(mapping);
  const way = [[0, 0], [1.0, 0.6], [-0.6, 0.8], [0, 0]], legs = 3, perLeg = 50, truth = [];
  for (let L = 0; L < legs; L++) for (let k = 0; k < perLeg; k++) { const f = k / perLeg, a = way[L], b = way[L + 1]; truth.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f }); }
  for (let k = 0; k < 72; k++) truth.push({ x: 0, y: 0 }); // back home: one more full rotation for loop closure
  const slam = createSlam(plan.polygon, { seed });
  const est = [], ret = [];
  truth.forEach((p, k) => {
    const hd = (k * 5) % 360, drift = driftPerStepDeg * k, z = read(p.x, p.y, hd);
    const e = slam.step(hd + drift, z); est.push({ ...e, truthX: p.x, truthY: p.y, truthDriftDeg: drift });
    if (k >= truth.length - 72) ret.push({ headingDeg: hd + drift, distanceM: z });
  });
  const errs = est.map(e => Math.hypot(e.x - e.truthX, e.y - e.truthY)), dr = est.map(e => Math.hypot(e.truthX, e.truthY));
  const lc = loopClosureOffset(mapping, ret), lastDrift = est.at(-1).truthDriftDeg, meanReturnDrift = driftPerStepDeg * (truth.length - 36);
  return { plan, truth, est, meanErrorM: errs.reduce((a, b) => a + b) / errs.length, finalErrorM: errs.at(-1),
           deadReckoningMeanErrorM: dr.reduce((a, b) => a + b) / dr.length, biasErrorDeg: Math.abs(est.at(-1).biasDeg - lastDrift),
           loopClosure: lc, loopClosureTruthDeg: meanReturnDrift };
}
