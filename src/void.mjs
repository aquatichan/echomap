import { fitFloorPlan } from './scene.mjs';
import { rayToPolygon } from './slam.mjs';

// Void-finder: from a heading sweep, point at the most open direction and the
// nearest wall. Heading bins of binDeg; each bin's range = median of its reads.
// A bin whose reads are mostly "no echo" (null) is open beyond maxRangeM.
// Refuses (returns null) without enough coverage: never invents an opening.
// An OPENING is a direction that reads >= minExcessM farther than the fitted
// room wall in that direction (expectedM(heading), e.g. ray to the floor-plan
// rectangle). Without expectedM no opening is claimed: corners are always the
// farthest points of a closed room and must not be called openings.
export function findVoid(points, { binDeg = 20, minBins = 9, minPerBin = 2, maxRangeM = 6, expectedM = null, minExcessM = 0.5 } = {}) {
  const bins = new Map();
  for (const p of points) { if (!Number.isFinite(p.headingDeg)) continue;
    const k = Math.floor((((p.headingDeg % 360) + 360) % 360) / binDeg);
    if (!bins.has(k)) bins.set(k, []); bins.get(k).push(p.distanceM); }
  const rows = [];
  for (const [k, ds] of bins) { if (ds.length < minPerBin) continue;
    const ok = ds.filter(Number.isFinite).sort((a, b) => a - b), noEcho = ds.length - ok.length;
    const open = noEcho > ds.length / 2;
    const med = ok.length ? ok[ok.length >> 1] : null;
    rows.push({ headingDeg: k * binDeg + binDeg / 2, rangeM: open ? maxRangeM : med, open, n: ds.length }); }
  if (rows.length < minBins) return null;
  const byRange = rows.filter(r => r.rangeM != null).sort((a, b) => b.rangeM - a.rangeM);
  if (byRange.length < 2) return null;
  const wall = byRange[byRange.length - 1];
  if (!expectedM) return { opening: null, wall, coverageBins: rows.length, note: 'need a floor plan to tell an opening from a corner' };
  for (const r of byRange) { const e = expectedM(r.headingDeg); r.excessM = Number.isFinite(e) ? r.rangeM - Math.min(e, maxRangeM) : 0; }
  const best = [...byRange].sort((a, b) => b.excessM - a.excessM)[0];
  if (!(best.excessM >= minExcessM)) return { opening: null, wall, coverageBins: rows.length, note: 'no opening: every direction matches the room walls' };
  return { opening: best, wall, coverageBins: rows.length };
}

// Expected wall distance per heading for findVoid: rectangle fitted to the
// nearer 85% of reads, so a doorway (or the corners) cannot stretch the room.
// null when the sweep can't support a plan (coverage gate inside fitFloorPlan).
export function roomExpectation(points, { keep = 0.85 } = {}) {
  const ok = points.filter(p => Number.isFinite(p.distanceM) && Number.isFinite(p.headingDeg));
  if (ok.length < 12) return null;
  const cut = [...ok].map(p => p.distanceM).sort((a, b) => a - b)[Math.floor(keep * (ok.length - 1))];
  const full = fitFloorPlan(ok, { minPoints: 12 }); if (!full) return null;      // full-coverage gate
  const plan = fitFloorPlan(ok.filter(p => p.distanceM <= cut), { minPoints: 12, minCoverageDeg: 0 });
  return plan ? h => rayToPolygon(0, 0, h, plan.polygon) : null;
}
