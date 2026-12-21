// EchoMap replayable proof mode: seeded synthetic scenarios run through the
// real CFAR + tracker, scored against ground truth; any run (synthetic or a
// recorded live session) exports to JSON and replays to identical stats.
import { simulateRoom } from './sim.mjs';
import { cfarRange } from './detect.mjs';
import { createTracker } from './tracker.mjs';
import { fitFloorPlan } from './scene.mjs';

export const SCENARIOS = {
  none:      { label: 'No target (blank, open space)', noise: 0.02, walls: () => [] },
  moving:    { label: 'Moving target 3.0 m -> 1.5 m at -0.75 m/s', noise: 0.02, walls: t => [{ distanceM: 3 - 0.75 * t, reflectivity: 0.8 }] },
  two:       { label: 'Two reflectors at 1.20 m and 2.60 m', noise: 0.02, walls: () => [{ distanceM: 1.2, reflectivity: 0.5 }, { distanceM: 2.6, reflectivity: 0.7 }] },
  highNoise: { label: 'High noise (sigma 2.5, ~break point), wall at 1.80 m', noise: 2.5, walls: () => [{ distanceM: 1.8, reflectivity: 0.8 }] },
  weak:      { label: 'Weak echo (reflectivity 0.0055, ~break point), wall at 2.20 m', noise: 0.02, walls: () => [{ distanceM: 2.2, reflectivity: 0.0055 }] },
};
const r3 = x => Math.round(x * 1000) / 1000;

export function runScenario(name, { frames = 20, dt = 0.1, seed = 1 } = {}) {
  const sc = SCENARIOS[name]; if (!sc) throw new Error('unknown scenario ' + name);
  const seq = [];
  for (let k = 0; k < frames; k++) {
    const t = r3(k * dt), walls = sc.walls(t);
    const sim = simulateRoom({ walls, noise: sc.noise, seed: seed * 1000 + k });
    const res = cfarRange(sim.received, sim.reference, { directLag: sim.directLagSamples, bins: 120 });
    seq.push({ t, truth: walls.map(w => r3(w.distanceM)),
      detections: res.detections.map(d => ({ distanceM: d.distanceM, qualityDb: d.qualityDb })),
      view: res.view.map(v => [r3(v.distanceM), Math.round(v.powerDb * 10) / 10, v.thresholdDb == null ? null : Math.round(v.thresholdDb * 10) / 10]) });
  }
  const conditions = { scenario: name, label: sc.label, frames, dt, seed, noiseSigma: sc.noise, sampleRate: 48000, chirp: '4-10 kHz, 50 ms, Hann', cfar: 'CA, guard 10, train 48, nominal Pfa 1e-6' };
  return { source: 'SYNTHETIC', conditions, frames: seq, ...evaluate(seq) };
}

// Tracker + scoring from frames alone, so a replay reproduces it exactly.
// A detection within 10 cm of a truth range is a hit; others are false alarms.
// mapsRoom: would these detections, spread round a full sweep, yield a floor plan?
export function evaluate(frames, { tol = 0.1 } = {}) {
  const trk = createTracker(), track = [];
  let truthN = 0, hits = 0, fa = 0, scored = 0; const errs = [];
  for (const f of frames) {
    const ds = f.detections.map(d => d.distanceM);
    if (Array.isArray(f.truth)) {
      scored++;
      const used = new Set();
      for (const tr of f.truth) {
        truthN++;
        let bi = -1; ds.forEach((d, i) => { if (!used.has(i) && Math.abs(d - tr) <= tol && (bi < 0 || Math.abs(d - tr) < Math.abs(ds[bi] - tr))) bi = i; });
        if (bi >= 0) { used.add(bi); hits++; errs.push(Math.abs(ds[bi] - tr)); }
      }
      fa += ds.length - used.size;
    }
    const s = trk.step(f.t, ds);
    track.push({ t: f.t, state: s.state, range: s.range == null ? null : r3(s.range), rate: s.rate == null ? null : r3(s.rate), sigma: s.sigmaRange == null ? null : r3(s.sigmaRange) });
  }
  errs.sort((a, b) => a - b);
  const sweep = frames.flatMap((f, k) => f.detections.slice(0, 1).map(d => ({ headingDeg: 360 * k / frames.length, distanceM: d.distanceM })));
  const plan = fitFloorPlan(sweep, { minPoints: 12, minCoverageDeg: 270 });
  return { track, stats: {
    frames: frames.length,
    detectionRate: truthN ? r3(hits / truthN) : null,
    falseAlarmsPerFrame: scored ? r3(fa / scored) : null,
    medianErrorCm: errs.length ? Math.round(errs[errs.length >> 1] * 1000) / 10 : null,
    p90ErrorCm: errs.length ? Math.round(errs[Math.min(errs.length - 1, Math.floor(errs.length * 0.9))] * 1000) / 10 : null,
    confirmedFrames: track.filter(t => t.state === 'confirmed').length,
    finalRate: track.at(-1)?.rate ?? null,
    mapsRoom: !!plan,
  } };
}
export function exportSequence(run) {
  return JSON.stringify({ format: 'echomap-sequence', version: 1, source: run.source, conditions: run.conditions, frames: run.frames });
}
export function replaySequence(json) {
  const d = typeof json === 'string' ? JSON.parse(json) : json;
  if (d.format !== 'echomap-sequence') throw new Error('not an EchoMap sequence');
  return { source: 'RECORDED', originalSource: d.source, conditions: d.conditions, frames: d.frames, ...evaluate(d.frames) };
}
