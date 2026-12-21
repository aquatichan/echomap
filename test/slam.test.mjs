import test from 'node:test'; import assert from 'node:assert/strict';
import { rayToPolygon, runSyntheticSlam, loopClosureOffset } from '../src/slam.mjs';
import { roomRayDistance } from '../src/sim.mjs';

test('ray cast to polygon matches rectangle ray geometry', () => {
  const poly = [{ x: -2.5, y: -2 }, { x: 2.5, y: -2 }, { x: 2.5, y: 2 }, { x: -2.5, y: 2 }];
  for (const hd of [0, 30, 90, 200, 333]) assert.ok(Math.abs(rayToPolygon(0, 0, hd, poly) - roomRayDistance(Math.PI / 2 - hd * Math.PI / 180)) < 1e-9);
  assert.equal(rayToPolygon(10, 10, 0, poly), Infinity);
});
test('SLAM: synthetic room + known out-and-back path with gyro drift and 5% clutter', () => {
  const r = runSyntheticSlam({ seed: 1 });
  assert.ok(r.plan && Math.abs(r.plan.widthM * r.plan.depthM - 20) < 2.5, JSON.stringify(r.plan && [r.plan.widthM, r.plan.depthM]));
  assert.ok(r.meanErrorM < 0.25, 'mean traj error ' + r.meanErrorM);
  assert.ok(r.meanErrorM < r.deadReckoningMeanErrorM / 2, JSON.stringify({ pf: r.meanErrorM, dr: r.deadReckoningMeanErrorM }));
  assert.ok(r.biasErrorDeg < 6, 'gyro bias error ' + r.biasErrorDeg); // measured ~4-5 deg; loop closure (below) is the accurate drift fix
});
test('loop closure: heading drift measured on return within 2 deg', () => {
  const r = runSyntheticSlam({ seed: 2 });
  assert.ok(Math.abs(r.loopClosure.offsetDeg - r.loopClosureTruthDeg) <= 2, JSON.stringify({ lc: r.loopClosure, truth: r.loopClosureTruthDeg }));
  const a = Array.from({ length: 72 }, (_, k) => ({ headingDeg: k * 5, distanceM: 2 + Math.sin(k / 5) }));
  assert.equal(loopClosureOffset(a, a.map(p => ({ ...p, headingDeg: p.headingDeg + 10 }))).offsetDeg, 10);
});
