import test from 'node:test'; import assert from 'node:assert/strict';
import { SCENARIOS, runScenario, exportSequence, replaySequence } from '../src/proof.mjs';

const runs = Object.fromEntries(Object.keys(SCENARIOS).map(k => [k, runScenario(k, { seed: 3 })]));
test('proof: blank scenario stays quiet, never confirms a track, never maps a room', () => {
  const s = runs.none.stats;
  assert.equal(s.detectionRate, null);
  assert.ok(s.falseAlarmsPerFrame <= 0.2, JSON.stringify(s));
  assert.equal(s.confirmedFrames, 0, JSON.stringify(runs.none.track));
  assert.equal(s.mapsRoom, false);
});
test('proof: moving / two-reflector scenarios detected with cm error, tracker follows', () => {
  const m = runs.moving.stats, t = runs.two.stats;
  assert.ok(m.detectionRate >= 0.95 && m.medianErrorCm <= 3, JSON.stringify(m));
  assert.ok(Math.abs(m.finalRate + 0.75) <= 0.1, JSON.stringify(m));
  assert.ok(t.detectionRate >= 0.95 && t.falseAlarmsPerFrame <= 0.2, JSON.stringify(t));
});
test('proof: high-noise and weak-echo scenarios report numbers, no fabrication', () => {
  for (const k of ['highNoise', 'weak']) {
    const s = runs[k].stats;
    assert.ok(s.detectionRate >= 0 && s.detectionRate <= 1 && Number.isFinite(s.falseAlarmsPerFrame), JSON.stringify(s));
    assert.equal(s.mapsRoom, s.mapsRoom === true); // boolean, computed
  }
  assert.ok(runs.highNoise.stats.detectionRate < runs.moving.stats.detectionRate || runs.highNoise.stats.medianErrorCm >= runs.moving.stats.medianErrorCm);
});
test('proof: seeded runs are deterministic; export -> replay reproduces stats exactly (RECORDED)', () => {
  assert.deepEqual(runScenario('moving', { seed: 3 }).stats, runs.moving.stats);
  const rep = replaySequence(exportSequence(runs.two));
  assert.equal(rep.source, 'RECORDED'); assert.equal(rep.originalSource, 'SYNTHETIC');
  assert.deepEqual(rep.stats, runs.two.stats); assert.deepEqual(rep.track, runs.two.track);
  const live = replaySequence({ format: 'echomap-sequence', source: 'LIVE', frames: [{ t: 0, detections: [{ distanceM: 2 }] }, { t: 0.5, detections: [{ distanceM: 2.01 }] }] });
  assert.equal(live.stats.detectionRate, null); assert.equal(live.stats.falseAlarmsPerFrame, null);
  assert.throws(() => replaySequence('{"format":"other"}'));
});
