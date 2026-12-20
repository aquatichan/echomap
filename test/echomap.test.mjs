import test from 'node:test'; import assert from 'node:assert/strict';
import { chirp, fft, estimateDistances, speedOfSound } from '../src/dsp.mjs';
import { simulateRoom, roomRayDistance } from '../src/sim.mjs';

test('FFT round-trip and known sine peak', () => {
  const n = 1024, re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = Math.sin(2*Math.PI*32*i/n);
  const orig = [...re]; fft(re, im);
  let peak = 0; for (let i = 1; i < n/2; i++) if (Math.hypot(re[i],im[i]) > Math.hypot(re[peak],im[peak])) peak = i;
  assert.equal(peak, 32); fft(re, im, true);
  for (let i = 0; i < n; i++) assert.ok(Math.abs(re[i]-orig[i]) < 1e-9);
});
test('single wall recovered within 3 cm (synthetic)', () => {
  const { received, reference, directLagSamples } = simulateRoom({ walls: [{distanceM:1.5, reflectivity:0.6}] });
  const est = estimateDistances(received, reference, { directLag: directLagSamples });
  assert.ok(est.length >= 1); assert.ok(Math.abs(est[0].distanceM - 1.5) <= 0.03, JSON.stringify(est));
});
test('two walls recovered, sorted, within 5 cm', () => {
  const { received, reference, directLagSamples } = simulateRoom({
    walls: [{distanceM:1.2, reflectivity:0.7},{distanceM:2.8, reflectivity:0.9}], noise: 0.02, seed: 3 });
  const est = estimateDistances(received, reference, { directLag: directLagSamples, thresholdRatio: 0.15 });
  const ds = est.map(e => e.distanceM);
  assert.ok(ds.some(d => Math.abs(d-1.2) <= 0.05), JSON.stringify(ds));
  assert.ok(ds.some(d => Math.abs(d-2.8) <= 0.05), JSON.stringify(ds));
});
test('distance sweep 0.5–4 m stays within 5 cm', () => {
  for (const d of [0.5, 1, 2, 3, 4]) {
    const { received, reference, directLagSamples } = simulateRoom({ walls: [{distanceM:d, reflectivity:0.8}], seed: d*10 });
    const est = estimateDistances(received, reference, { directLag: directLagSamples });
    assert.ok(est.some(e => Math.abs(e.distanceM-d) <= 0.05), `d=${d} est=${JSON.stringify(est)}`);
  }
});
test('temperature changes speed of sound and estimate follows physics', () => {
  assert.ok(speedOfSound(30) > speedOfSound(10));
  const { received, reference, directLagSamples } = simulateRoom({ walls: [{distanceM:2, reflectivity:0.8}], tempC: 30 });
  const est = estimateDistances(received, reference, { directLag: directLagSamples, tempC: 30 });
  assert.ok(Math.abs(est[0].distanceM - 2) <= 0.03);
});
test('room ray geometry', () => {
  assert.equal(roomRayDistance(0), 2.5); assert.equal(roomRayDistance(Math.PI/2), 2);
  assert.ok(Math.abs(roomRayDistance(Math.PI/4) - 2.5/Math.cos(Math.PI/4)) < 1e-9 || roomRayDistance(Math.PI/4) <= 2.83);
});
test('chirp is windowed and bounded', () => {
  const c = chirp({}); assert.ok(Math.max(...c.map(Math.abs)) <= 0.8); assert.ok(Math.abs(c[0]) < 0.01);
});

import { estimateVelocity, trackMovingTarget, reconstructRoom, averageCorrelations } from '../src/track.mjs';
test('Doppler-by-ranging recovers approaching velocity (synthetic)', () => {
  const r = trackMovingTarget({ startM: 3, velocityMps: -0.5, seconds: 2 });
  assert.ok(Math.abs(r.velocityMps - -0.5) <= 0.05, JSON.stringify(r));
  assert.equal(r.state, 'approaching'); assert.ok(r.samples.length >= 18);
});
test('stationary target reads stationary; receding reads receding', () => {
  assert.equal(trackMovingTarget({startM:2, velocityMps:0}).state,'stationary');
  assert.equal(trackMovingTarget({startM:1.5, velocityMps:0.4}).state,'receding');
  assert.equal(estimateVelocity([{t:0,distanceM:2}]), null);
});
test('room reconstruction from polar sweep recovers 5x4 m room', async () => {
  const { roomRayDistance } = await import('../src/sim.mjs');
  const pts=[]; for(let i=0;i<72;i++){const a=i/72*Math.PI*2;pts.push({angleRad:a,distanceM:roomRayDistance(a)});}
  const room=reconstructRoom(pts);
  assert.ok(Math.abs(room.widthM-5)<=0.15, JSON.stringify(room));
  assert.ok(Math.abs(room.depthM-4)<=0.15, JSON.stringify(room));
});
test('coherent averaging preserves signal peak, cuts noise floor', () => {
  const sig=new Float64Array(100); sig[50]=10;
  const corrs=Array.from({length:16},(_,k)=>{const c=new Float64Array(100);
    for(let i=0;i<100;i++)c[i]=sig[i]+((k*37+i*13)%7-3)*0.3;return c;});
  const avg=averageCorrelations(corrs);
  assert.ok(avg[50]>9); assert.ok(avg[10]<1);
});

import { calibrateDirectLag, estimateLiveDistances } from '../src/dsp.mjs';
test('live auto-calibration survives 150 ms unknown audio latency (synthetic)', () => {
  // Real WebAudio round-trip latency is unknown and device-dependent. Simulate a
  // 150 ms direct-path delay (7200 samples @48k) with a wall at 2.0 m: assuming
  // zero latency finds nothing; auto-calibrating on the direct peak recovers it.
  const { received, reference } = simulateRoom({
    walls: [{ distanceM: 2.0, reflectivity: 0.8 }], seconds: 0.6,
    directLagSamples: 7200, noise: 0.02, seed: 7 });
  assert.ok(Math.abs(calibrateDirectLag(received, reference) - 7200) <= 2);
  const { estimates } = estimateLiveDistances(received, reference, { thresholdRatio: 0.12, minDistanceM: 0.5 });
  assert.ok(estimates.some(e => Math.abs(e.distanceM - 2.0) <= 0.05), JSON.stringify(estimates));
});

import { summarizeReads } from '../src/dsp.mjs';
test('median of repeated live reads rejects one garbage chirp', () => {
  const s = summarizeReads([1.98, 2.03, 0.61, 2.0, 1.95]);
  assert.equal(s.medianM, 1.98); assert.equal(s.count, 5);
  assert.equal(summarizeReads([]).medianM, null);
  assert.equal(summarizeReads([2.0, 2.05, 1.97]).reliable, true);
  assert.equal(summarizeReads([2.0, 2.9]).reliable, false);
});
test('5-chirp segmented live read recovers wall under 150 ms latency + noise', () => {
  // Mirror index.html live mode: 5 chirps spaced 350 ms, each 350 ms segment
  // auto-calibrated independently, first peak per segment, median across reads.
  const sr = 48000, spacing = Math.round(sr * 0.35), wallM = 2.0;
  const ref = chirp({ sampleRate: sr });
  const c = speedOfSound(20), echoLag = Math.round(2 * wallM / c * sr);
  const latency = Math.round(sr * 0.15);
  const rec = new Float32Array(spacing * 5 + sr * 0.4);
  let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5;
  for (let k = 0; k < 5; k++) {
    const base = k * spacing + latency;
    for (let i = 0; i < ref.length; i++) {
      rec[base + i] += ref[i];                       // direct speaker->mic
      rec[base + echoLag + i] += 0.35 * ref[i];      // wall echo, attenuated
    }
  }
  for (let i = 0; i < rec.length; i++) rec[i] += rnd() * 0.04;
  const reads = [];
  for (let k = 0; k < 5; k++) {
    const seg = rec.slice(k * spacing, (k + 1) * spacing);
    const { estimates } = estimateLiveDistances(seg, ref,
      { sampleRate: sr, thresholdRatio: 0.12, minDistanceM: 0.5 });
    if (estimates.length) reads.push(estimates[0].distanceM);
  }
  const s = summarizeReads(reads);
  assert.ok(s.count >= 4, JSON.stringify(reads));
  assert.ok(Math.abs(s.medianM - wallM) <= 0.05, JSON.stringify({ reads, s }));
});

import { echoProfile } from '../src/dsp.mjs';
import { simulateRoom as simRoom2 } from '../src/sim.mjs';
test('echo profile peaks at the true wall and is confident', () => {
  const { received, reference, directLagSamples } = simRoom2({ walls: [{ distanceM: 2.0, reflectivity: 0.8 }], noise: 0.02, seed: 7 });
  const p = echoProfile(received, reference, { directLag: directLagSamples });
  assert.equal(p.confidence, 'confident', p.reason);
  assert.ok(Math.abs(p.confidentDistanceM - 2.0) <= 0.1, JSON.stringify(p.peaks));
  assert.equal(p.points.length, 240);
  const argmax = p.points.slice(12).reduce((a, b) => b.magnitude > a.magnitude ? b : a);
  assert.ok(Math.abs(argmax.distanceM - 2.0) <= 0.15, JSON.stringify(argmax));
});
test('echo profile refuses to fabricate a distance from noise', () => {
  const ref = chirp({});
  let s = 99; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5;
  const noiseOnly = new Float64Array(48000 * 0.12);
  for (let i = 0; i < noiseOnly.length; i++) noiseOnly[i] = rnd() * 0.05;
  const p = echoProfile(noiseOnly, ref, { directLag: 240 });
  assert.notEqual(p.confidence, 'confident', JSON.stringify(p));
  assert.equal(p.confidentDistanceM, null);
});

import { preflightReport } from '../src/dsp.mjs';
test('preflight report passes close consistent reads vs tape', () => {
  const r = preflightReport({ reads: [1.98, 2.02, 2.0, 2.05, 1.96], tapeM: 2.0, directMs: 141 });
  assert.equal(r.verdict, 'pass', r.text);
  assert.ok(Math.abs(r.errorM) <= 0.05, r.text);
  assert.match(r.text, /tape 2\.00 m/);
});
test('preflight report fails far or empty reads, never invents tape error', () => {
  assert.equal(preflightReport({ reads: [3.1, 3.2, 3.0], tapeM: 2.0 }).verdict, 'fail');
  assert.equal(preflightReport({ reads: [], tapeM: 2.0 }).verdict, 'fail');
  const noTape = preflightReport({ reads: [2.0, 2.01, 1.99] });
  assert.equal(noTape.verdict, 'no-tape');
  assert.equal(noTape.errorM, null);
});
