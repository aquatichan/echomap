// EchoMap target tracking: 1D constant-velocity Kalman filter on [range,
// range-rate], gated nearest-neighbour association, tentative -> confirmed
// after N hits, LOST after too many misses (never coasts forever). Plus an
// approach/retreat gesture classifier with cooldown and an uncertain state.
// "Range rate" = d(range)/dt from successive ranges, not acoustic Doppler shift.

export function createTracker({ q = 0.6, r = 0.03, gateSigma = 3, confirmHits = 2, maxMisses = 3, pickNearest = true } = {}) {
  let x = null, P = null, hits = 0, misses = 0, lastT = null, state = 'none';
  const snapshot = (associated, z) => x ? { state, range: x[0], rate: x[1], sigmaRange: Math.sqrt(P[0][0]), sigmaRate: Math.sqrt(P[1][1]), associated, measurement: z ?? null, hits, misses }
                                         : { state, range: null, rate: null, sigmaRange: null, sigmaRate: null, associated: false, measurement: z ?? null, hits, misses };
  function predict(dt) {
    if (!(dt > 0)) return;
    const [p00, p01] = P[0], [p10, p11] = P[1];
    x = [x[0] + dt * x[1], x[1]];
    const a = p00 + dt * (p10 + p01) + dt * dt * p11, b = p01 + dt * p11, c = p10 + dt * p11, d = p11;
    P = [[a + q * dt ** 3 / 3, b + q * dt * dt / 2], [c + q * dt * dt / 2, d + q * dt]];
  }
  function step(t, detections = []) {
    const zs = detections.filter(Number.isFinite);
    if (x) predict(t - lastT);
    lastT = t;
    if (!x) {
      if (state === 'lost') state = 'none';
      if (!zs.length) return snapshot(false);
      const z = pickNearest ? Math.min(...zs) : zs[0];
      x = [z, 0]; P = [[r * r, 0], [0, 1]]; hits = 1; misses = 0; state = 'tentative';
      return snapshot(true, z);
    }
    const S = P[0][0] + r * r;
    let best = null;
    for (const z of zs) { const d2 = (z - x[0]) ** 2 / S; if (d2 <= gateSigma ** 2 && (!best || d2 < best.d2)) best = { z, d2 }; }
    if (best) {
      const nu = best.z - x[0], k0 = P[0][0] / S, k1 = P[1][0] / S;
      x = [x[0] + k0 * nu, x[1] + k1 * nu];
      P = [[(1 - k0) * P[0][0], (1 - k0) * P[0][1]], [P[1][0] - k1 * P[0][0], P[1][1] - k1 * P[0][1]]];
      hits++; misses = 0; if (hits >= confirmHits) state = 'confirmed';
      return snapshot(true, best.z);
    }
    misses++;
    if (state === 'tentative' || misses > maxMisses) { const out = { ...snapshot(false), state: 'lost' }; x = null; P = null; hits = 0; state = 'lost'; return out; }
    return snapshot(false);
  }
  return { step, get state() { return state; } };
}

// Approach / retreat gesture on top of a confirmed track. Fires once when the
// filtered range rate is fast enough AND the range actually travelled within
// the window; 'uncertain' if fast but the rate estimate is too noisy;
// cooldown prevents double triggers.
export function createGestureClassifier({ minRate = 0.3, maxRateSigma = 0.35, minTravel = 0.15, windowSec = 1.2, cooldownSec = 1.5 } = {}) {
  let hist = [], lastFire = -Infinity, armed = true; // re-arm only after the motion stops
  return function step(t, trk) {
    if (!trk || trk.state !== 'confirmed') { hist = []; return { gesture: null, status: 'idle' }; }
    hist.push({ t, range: trk.range }); hist = hist.filter(h => h.t >= t - windowSec);
    if (!armed && Math.abs(trk.rate) < minRate / 2) armed = true;
    if (t - lastFire < cooldownSec || !armed) return { gesture: null, status: 'cooldown' };
    const travel = hist[hist.length - 1].range - hist[0].range;
    if (Math.abs(trk.rate) >= minRate && Math.abs(travel) >= minTravel && Math.sign(travel) === Math.sign(trk.rate)) {
      if (trk.sigmaRate > maxRateSigma || Math.abs(trk.rate) < 1.5 * trk.sigmaRate) return { gesture: null, status: 'uncertain' };
      lastFire = t; hist = []; armed = false;
      return { gesture: trk.rate < 0 ? 'approach' : 'retreat', status: 'fired' };
    }
    return { gesture: null, status: Math.abs(trk.rate) >= minRate / 2 ? 'uncertain' : 'idle' };
  };
}
