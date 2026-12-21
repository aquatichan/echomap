// EchoMap bistatic two-phone mode.
// Phone A transmits (ideally its own code), phone B records. Clocks are NOT
// shared. What is clock-free:
//  * One-way excess path at B: echo arrival minus direct A->B arrival, both
//    in B's own recording -> (r1 + r2) - D. Offset cancels exactly.
//  * Phone-to-phone distance D by two-way timing: each phone records its own
//    beep and the other's; D = c/2 * [(aOther - aSelf)/fsA + (bOther - bSelf)/fsB].
//    Clock offset cancels; residual error is sample-rate mismatch x interval.
//  * Sample-rate drift: estimated from A's periodic beacon arriving at B
//    (measured period / nominal period) and divided out.
// Geometry: echo path r1 + r2 = D + excess defines an ellipse with foci A, B;
// for a wall parallel to the A-B baseline the wall distance is its semi-minor axis.
import { speedOfSound } from './dsp.mjs';

export function twoWayDistance({ aSelf, aOther, bSelf, bOther, fsA = 48000, fsB = 48000, tempC = 20 }) {
  return speedOfSound(tempC) / 2 * ((aOther - aSelf) / fsA + (bOther - bSelf) / fsB);
}
// Least-squares period of a periodic beacon's arrivals (sample indices) -> effective sample-rate ratio.
export function clockRatio(arrivals, nominalPeriodSec, nominalFs = 48000) {
  const n = arrivals.length; if (n < 3) return 1;
  const mk = (n - 1) / 2, ma = arrivals.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0; arrivals.forEach((a, k) => { num += (k - mk) * (a - ma); den += (k - mk) ** 2; });
  return (num / den) / (nominalPeriodSec * nominalFs);
}
export function excessPathM(directArrival, echoArrival, { fs = 48000, tempC = 20 } = {}) {
  return (echoArrival - directArrival) / fs * speedOfSound(tempC);
}
export function bistaticEllipse(D, excessM) {
  const a = (D + excessM) / 2, b2 = a * a - (D / 2) ** 2;
  return { sumM: D + excessM, semiMajorM: a, semiMinorM: b2 > 0 ? Math.sqrt(b2) : null, wallDistanceIfParallelM: b2 > 0 ? Math.sqrt(b2) : null };
}
