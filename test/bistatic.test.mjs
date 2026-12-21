import test from 'node:test'; import assert from 'node:assert/strict';
import { speedOfSound } from '../src/dsp.mjs';
import { cfarRange, analyticCorrelation, envelopePower } from '../src/detect.mjs';
import { codedWaveform } from '../src/codes.mjs';
import { twoWayDistance, clockRatio, excessPathM, bistaticEllipse } from '../src/bistatic.mjs';

const c = speedOfSound(20), fs = 48000;
// Ground truth: A at (0,0), B at (D,0), wall y = h parallel to baseline.
// B's clock: local = (global + offset) * (1 + drift).
function world({ D = 1.5, h = 2.0, offset = 0.123, driftPpm = 50 } = {}) {
  const k = 1 + driftPpm * 1e-6, toB = tg => (tg + offset) * fs * k;
  const TA = 0.3, bEmitLocal = 0.9 * fs, TB = bEmitLocal / (fs * k) - offset;
  const echoPath = 2 * Math.hypot(D / 2, h);
  return { D, h, k, aSelf: TA * fs, aOther: (TB + D / c) * fs, bSelf: bEmitLocal, bOther: toB(TA + D / c), bEcho: toB(TA + echoPath / c),
           beaconAtB: Array.from({ length: 8 }, (_, n) => toB(TA + n * 0.5 + D / c)) };
}
test('two-way phone-to-phone distance cancels a 123 ms clock offset (within 2 cm even with 50 ppm drift)', () => {
  const w = world();
  const D = twoWayDistance(w);
  assert.ok(Math.abs(D - 1.5) <= 0.02, String(D));
  const big = world({ offset: 7.7, driftPpm: 0 });
  assert.ok(Math.abs(twoWayDistance(big) - 1.5) < 1e-6);
});
test('drift estimated from the periodic beacon and corrected; corrected error smaller than raw', () => {
  const w = world({ driftPpm: 400 });
  const ratio = clockRatio(w.beaconAtB, 0.5);
  assert.ok(Math.abs((ratio - 1) * 1e6 - 400) < 1, String(ratio));
  const raw = Math.abs(twoWayDistance(w) - 1.5), fixed = Math.abs(twoWayDistance({ ...w, fsB: fs * ratio }) - 1.5);
  assert.ok(fixed < raw && fixed < 0.005, JSON.stringify({ raw, fixed }));
});
test('reflected-path geometry: excess path at B (clock-free) -> ellipse -> wall at 2.0 m', () => {
  const w = world({ driftPpm: 0 });
  const ex = excessPathM(w.bOther, w.bEcho), el = bistaticEllipse(1.5, ex);
  assert.ok(Math.abs(el.wallDistanceIfParallelM - 2.0) <= 0.005, JSON.stringify(el));
  assert.equal(bistaticEllipse(1.5, -0.1).semiMinorM, null);
});
test('end-to-end signal: B records A\'s coded beacon direct + wall echo; CFAR gives excess path -> wall', () => {
  const code = codedWaveform({ type: 'zc' }), x = new Float64Array(Math.round(0.2 * fs)), D = 1.5, h = 2.0;
  const direct = 500.3, echo = direct + (2 * Math.hypot(D / 2, h) - D) / c * fs;
  const add = (lag, g) => { const d0 = Math.floor(lag), f = lag - d0; for (let i = 0; i < code.length; i++) { x[d0 + i] += g * code[i] * (1 - f); x[d0 + i + 1] += g * code[i] * f; } };
  add(direct, 0.7); add(echo, 0.2);
  let s = 3; for (let i = 0; i < x.length; i++) x[i] += ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 0.01;
  const p = envelopePower(analyticCorrelation(x, code)); let dl = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[dl]) dl = i;
  const det = cfarRange(x, code, { directLag: dl }).detections[0]; // cfarRange reports c*tau/2 -> excess = 2*d
  const el = bistaticEllipse(D, 2 * det.distanceM);
  assert.ok(Math.abs(el.wallDistanceIfParallelM - h) <= 0.04, JSON.stringify({ det, el }));
});
