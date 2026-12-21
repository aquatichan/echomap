import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findVoid, roomExpectation } from '../src/void.mjs';
import { fitFloorPlan } from '../src/scene.mjs';
import { rayToPolygon } from '../src/slam.mjs';
const withPlan = pts => findVoid(pts, { expectedM: roomExpectation(pts) });

// 3x3 m room, phone at centre, heading 0 = +y; doorway in the 090 wall opens to 5 m.
const square = h => { const a = h * Math.PI / 180, x = Math.sin(a), y = Math.cos(a); return 1.5 / Math.max(Math.abs(x), Math.abs(y)); };
const sweep = (door = true) => { const pts = []; for (let h = 0; h < 360; h += 5) pts.push({ headingDeg: h, distanceM: door && h >= 80 && h <= 100 ? 5.0 : square(h) }); return pts; };

test('E11 void-finder: known room opening (doorway at 090) is found, nearest wall is a flat wall', () => {
  const v = withPlan(sweep());
  assert.ok(v && v.opening, JSON.stringify(v));
  assert.ok(Math.abs(v.opening.headingDeg - 90) <= 15 && Math.abs(v.opening.rangeM - 5) < 0.1, JSON.stringify(v.opening));
  assert.ok(Math.abs(v.wall.rangeM - 1.5) < 0.1 && Math.abs(((v.wall.headingDeg % 90) + 90) % 90 - 0) <= 15 || Math.abs((v.wall.headingDeg % 90) - 90) <= 15, JSON.stringify(v.wall));
});
test('E11 void-finder: "no echo" headings count as open space beyond range', () => {
  const pts = sweep(false).map(p => p.headingDeg >= 200 && p.headingDeg <= 220 ? { ...p, distanceM: null } : p);
  const v = withPlan(pts); assert.ok(v.opening.open && Math.abs(v.opening.headingDeg - 210) <= 15, JSON.stringify(v.opening));
});
test('E11 void-finder refuses to invent an opening: partial sweep -> null, closed round room -> no opening', () => {
  assert.equal(findVoid(sweep().filter(p => p.headingDeg < 120)), null);
  const round = []; for (let h = 0; h < 360; h += 5) round.push({ headingDeg: h, distanceM: 2 + 0.02 * Math.sin(h) });
  assert.equal(findVoid(round).opening, null);
});

test('E11 void-finder prevents calling a corner an opening: closed 5x4 room -> no opening, even though corners read farthest', () => {
  const rect = h => { const a = h * Math.PI / 180, x = Math.sin(a), y = Math.cos(a); return Math.min(Math.abs(x) > 1e-9 ? 2.5 / Math.abs(x) : Infinity, Math.abs(y) > 1e-9 ? 2.0 / Math.abs(y) : Infinity); };
  const pts = []; for (let h = 0; h < 360; h += 5) pts.push({ headingDeg: h, distanceM: rect(h) });
  assert.equal(withPlan(pts).opening, null);
  assert.equal(findVoid(pts).opening, null); // no plan -> never claims an opening
});
