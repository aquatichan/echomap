// EchoMap Lab: proof mode + evidence demos, all rendered into one canvas.
// Every panel carries a SYNTHETIC / RECORDED / LIVE label.
import { chirp, speedOfSound, estimateDistances } from './dsp.mjs';
import { simulateRoom } from './sim.mjs';
import { cfarRange, integrateChirps, peakToFloorDb, caCfar } from './detect.mjs';
import { SCENARIOS, runScenario, exportSequence, replaySequence } from './proof.mjs';
import { superResolve, fractionalDelays, rangeResolutionM } from './superres.mjs';
import { codedWaveform, peakSidelobeDb } from './codes.mjs';
import { materialBenchmark, MATERIALS, rt60Detail, sabineVolumeRange } from './acoustics.mjs';
import { slowTimePhase, detectPeriodicMotion } from './micromotion.mjs';
import { runSyntheticSlam } from './slam.mjs';
import { twoWayDistance, clockRatio, excessPathM, bistaticEllipse } from './bistatic.mjs';

const COL = { accent: '#7fe9ff', ok: '#39ff88', warn: '#ff7b72', direct: '#ffc069', dim: '#5e8a73', line: '#12241c', text: '#eafff2', syn: '#b9a3ff' };
export function plot(ctx, box, series, { xmin, xmax, ymin, ymax, title = '', xlab = '', ylab = '' } = {}) {
  const { x, y, w, h } = box, X = v => x + 34 + (v - xmin) / (xmax - xmin) * (w - 44), Y = v => y + h - 16 - (v - ymin) / (ymax - ymin) * (h - 30);
  ctx.strokeStyle = COL.line; ctx.strokeRect(x + 34, y + 14, w - 44, h - 30);
  ctx.fillStyle = COL.dim; ctx.font = '10px ui-monospace, Menlo, monospace';
  ctx.fillText(String(+ymax.toFixed(2)), x + 2, y + 20); ctx.fillText(String(+ymin.toFixed(2)), x + 2, y + h - 16);
  ctx.fillText(String(+xmin.toFixed(2)), x + 34, y + h - 3); ctx.fillText(String(+xmax.toFixed(2)) + ' ' + xlab, x + w - 70, y + h - 3);
  ctx.fillStyle = COL.text; ctx.font = '600 11px ui-monospace, Menlo, monospace'; ctx.fillText(title, x + 38, y + 11);
  for (const s of series) {
    ctx.strokeStyle = ctx.fillStyle = s.color; ctx.lineWidth = s.width || 1.5; ctx.setLineDash(s.dash || []);
    if (s.band) { ctx.globalAlpha = 0.18; ctx.beginPath(); s.band.forEach(([a, lo], i) => i ? ctx.lineTo(X(a), Y(lo)) : ctx.moveTo(X(a), Y(lo)));
      [...s.band].reverse().forEach(([a, , hi]) => ctx.lineTo(X(a), Y(hi))); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1; continue; }
    if (s.dots) { for (const [a, b] of s.pts) if (b >= ymin && b <= ymax) { ctx.beginPath(); ctx.arc(X(a), Y(b), s.r || 2.5, 0, 7); ctx.fill(); } continue; }
    ctx.beginPath(); let pen = false;
    for (const [a, b] of s.pts) { if (b == null || !Number.isFinite(b)) { pen = false; continue; } const yy = Y(Math.max(ymin, Math.min(ymax, b))); pen ? ctx.lineTo(X(a), yy) : ctx.moveTo(X(a), yy); pen = true; }
    ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
    if (s.label) { ctx.font = '10px ui-monospace, Menlo, monospace'; ctx.fillText(s.label, X(s.pts.at(-1)[0]) - 60, Y(s.pts.at(-1)[1]) - 4); }
  }
  return { X, Y };
}
const tag = (ctx, text, kind = 'SYNTHETIC') => { ctx.fillStyle = kind === 'LIVE' ? COL.ok : kind === 'RECORDED' ? COL.direct : COL.syn; ctx.font = '700 11px ui-monospace, Menlo, monospace'; ctx.fillText(kind + ' · ' + text, 8, ctx.canvas.height - 6); };

export function initLab({ $, getLiveRecording }) {
  const cv = $('lab'), ctx = cv.getContext('2d'), out = $('labOut');
  const clear = () => { ctx.clearRect(0, 0, cv.width, cv.height); };
  let lastRun = null;

  function drawProof(run) {
    clear(); const W = cv.width, fr = run.frames, T = fr.at(-1).t || 1, kind = run.source === 'SYNTHETIC' ? 'SYNTHETIC' : run.source;
    const maxR = 4;
    const truthPts = fr.flatMap(f => (f.truth || []).map(d => [f.t, d]));
    const detPts = fr.flatMap(f => f.detections.map(d => [f.t, d.distanceM]));
    plot(ctx, { x: 0, y: 0, w: W, h: 84 }, [{ pts: truthPts, dots: true, color: COL.dim, r: 4 }, { pts: detPts, dots: true, color: COL.accent }],
      { xmin: 0, xmax: T, ymin: 0, ymax: maxR, title: '1 · ground truth (grey) vs CFAR detections (blue), range m', xlab: 's' });
    const last = fr.at(-1);
    plot(ctx, { x: 0, y: 84, w: W, h: 84 }, [
      { pts: last.view.map(v => [v[0], v[1]]), color: COL.accent },
      { pts: last.view.map(v => [v[0], v[2]]), color: COL.direct, dash: [4, 3] },
      { pts: last.detections.map(d => [d.distanceM, -5]), dots: true, color: COL.ok, r: 4 }],
      { xmin: 0, xmax: 6, ymin: -80, ymax: 0, title: '2 · last frame: echo power dB (blue) + CFAR threshold (yellow), detections (green)', xlab: 'm' });
    // 3: CFAR heat over time
    const y0 = 172, hh = 70, cw = (W - 44) / fr.length;
    ctx.fillStyle = COL.text; ctx.font = '600 11px ui-monospace, Menlo, monospace'; ctx.fillText('3 · power above CFAR threshold, every frame (bright = detection)', 38, y0 + 10);
    fr.forEach((f, k) => f.view.forEach(v => { if (v[0] > maxR || v[2] == null) return; const m = v[1] - v[2];
      const a = Math.max(0, Math.min(1, (m + 6) / 10)); if (a < 0.05) return; ctx.fillStyle = m > 0 ? `rgba(57,255,136,${Math.max(0.6, a)})` : `rgba(127,233,255,${a * 0.5})`;
      ctx.fillRect(34 + k * cw, y0 + 14 + (1 - v[0] / maxR) * (hh - 16), cw + 0.5, 3); }));
    const tr = run.track, band = tr.filter(t => t.range != null).map(t => [t.t, t.range - 2 * t.sigma, t.range + 2 * t.sigma]);
    plot(ctx, { x: 0, y: 244, w: W, h: 84 }, [
      { band, color: COL.ok }, { pts: truthPts, dots: true, color: COL.dim, r: 3 },
      { pts: tr.map(t => [t.t, t.state === 'confirmed' ? t.range : null]), color: COL.ok, width: 2 },
      { pts: tr.map(t => [t.t, t.state === 'tentative' ? t.range : null]), color: COL.warn, dots: true }],
      { xmin: 0, xmax: T, ymin: 0, ymax: maxR, title: '4 · Kalman track ±2σ (green = confirmed, red = tentative), truth grey', xlab: 's' });
    tag(ctx, run.conditions?.label || 'recorded session', kind);
    const s = run.stats;
    out.textContent = `${kind} — ${run.conditions ? JSON.stringify(run.conditions) : 'no ground truth (recorded live)'}\n` +
      `detection rate ${s.detectionRate ?? 'n/a (no truth)'} · false alarms/frame ${s.falseAlarmsPerFrame ?? 'n/a'} · median range error ${s.medianErrorCm ?? '–'} cm (p90 ${s.p90ErrorCm ?? '–'} cm)\n` +
      `tracker confirmed ${s.confirmedFrames}/${s.frames} frames · final range rate ${s.finalRate ?? '–'} m/s · maps a room: ${s.mapsRoom ? 'YES' : 'no'}\n` +
      (run.source === 'SYNTHETIC' ? 'Simulated echoes only; these numbers are not live accuracy.' : 'Replayed from an exported sequence: identical inputs give identical outputs.');
  }
  $('labRun').onclick = () => { lastRun = runScenario($('labScenario').value, { seed: +$('labSeed').value || 1 }); drawProof(lastRun); };
  $('labTable').onclick = () => {
    const rows = Object.keys(SCENARIOS).map(k => { const r = runScenario(k, { seed: +$('labSeed').value || 1 }).stats;
      return `${k.padEnd(10)} det ${String(r.detectionRate ?? 'n/a').padEnd(5)} FA/frame ${String(r.falseAlarmsPerFrame).padEnd(5)} err ${String(r.medianErrorCm ?? '–').padEnd(4)} cm  confirmed ${r.confirmedFrames}/20  mapsRoom ${r.mapsRoom}`; });
    out.textContent = 'SYNTHETIC scenario table (seed ' + ($('labSeed').value || 1) + ', 20 frames each, CA-CFAR nominal Pfa 1e-6):\n' + rows.join('\n') + '\nSimulated echoes only.';
  };
  $('labExport').onclick = async () => {
    const live = getLiveRecording(), run = live && live.frames.length ? { source: 'LIVE', conditions: null, frames: live.frames } : lastRun;
    if (!run) { out.textContent = 'Run a scenario or record a live session first.'; return; }
    const json = exportSequence(run), blob = new Blob([json], { type: 'application/json' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `echomap-${run.source.toLowerCase()}-sequence.json`; a.click();
    try { await navigator.clipboard.writeText(json); } catch {}
    out.textContent = `Exported ${run.frames.length} ${run.source} frames (downloaded + copied). Use Replay to rerun them through CFAR + tracker.`;
  };
  $('labReplayFile').onchange = async e => { const f = e.target.files[0]; if (!f) return;
    try { drawProof(replaySequence(await f.text())); } catch (err) { out.textContent = 'Replay failed: ' + err.message; } };

  $('labCoherent').onclick = () => {
    const ref = chirp({}), segs = [];
    for (let k = 0; k < 16; k++) segs.push(simulateRoom({ walls: [{ distanceM: 2.0, reflectivity: 0.03 }], noise: 0.12, seed: 100 + k, directLagSamples: 240 + (k % 5) * 0.37 }).received);
    const r = integrateChirps(segs, ref), sr = 48000, c = speedOfSound(20), dl = r.directLag, ei = dl + Math.round(4 / c * sr);
    const win = { lo: dl + 150, hi: dl + 1600 }, toDb = (p, i) => 10 * Math.log10(p[i] / p[dl] + 1e-12);
    const pts = p => { const o = []; for (let i = dl + 80; i < dl + 1500; i += 3) o.push([(i - dl) / sr * c / 2, toDb(p, i)]); return o; };
    clear();
    plot(ctx, { x: 0, y: 0, w: cv.width, h: 320 }, [
      { pts: pts(r.single), color: COL.dim, label: 'single chirp' }, { pts: pts(r.noncoherent), color: COL.accent, label: 'noncoherent ×16' },
      { pts: pts(r.coherent), color: COL.ok, width: 2, label: 'coherent ×16' }],
      { xmin: 0.2, xmax: 5.4, ymin: -110, ymax: -20, title: 'Weak echo at 2.00 m (reflectivity 0.03, noise 0.12): single vs noncoherent vs coherent (dB re direct)', xlab: 'm' });
    const g = p => peakToFloorDb(p, ei, win), det = p => caCfar(p, { minLag: win.lo, maxLag: win.hi }).detections.some(d => Math.abs(d.index - ei) <= 4);
    tag(ctx, '16 chirps, latency jitter, phase-compensated on direct path');
    out.textContent = `SYNTHETIC. Peak-to-floor at the 2.00 m echo: single ${g(r.single).toFixed(1)} dB (CFAR ${det(r.single) ? 'detects' : 'misses'}), noncoherent ${g(r.noncoherent).toFixed(1)} dB (${det(r.noncoherent) ? 'detects' : 'misses'}), coherent ${g(r.coherent).toFixed(1)} dB (${det(r.coherent) ? 'detects' : 'misses'}).\nMeasured coherent gain over single: ${(g(r.coherent) - g(r.single)).toFixed(1)} dB (ideal 10·log10(16) = 12.0 dB). Fails if the echo phase drifts between chirps (moving target): tested.`;
  };
  $('labSuperres').onclick = () => {
    const ref = chirp({}), sr = 48000, c = speedOfSound(20), lag0 = 240, n = 7000, x = new Float64Array(n);
    const refl = [{ d: 2.0, a: 0.4 }, { d: 2.02, a: 0.3 }];
    fractionalDelays(ref, [lag0, ...refl.map(r => lag0 + 2 * r.d / c * sr)], n).forEach((s, k) => { const g = k ? refl[k - 1].a : 1; for (let i = 0; i < n; i++) x[i] += g * s[i]; });
    let s0 = 1; for (let i = 0; i < n; i++) x[i] += ((s0 = (s0 * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 0.001;
    const naive = estimateDistances(x, ref, { directLag: lag0, thresholdRatio: 0.15 }).filter(e => e.distanceM > 1.9 && e.distanceM < 2.1);
    const nls = superResolve(x, ref, { directLag: lag0, centerDistanceM: 2.01 }), k1 = superResolve(x, ref, { directLag: lag0, centerDistanceM: 2.01, maxK: 1 });
    const cf = cfarRange(x, ref, { directLag: lag0, bins: 2400 });
    clear();
    const p = plot(ctx, { x: 0, y: 0, w: cv.width, h: 320 }, [{ pts: cf.view.filter(v => v.distanceM > 1.85 && v.distanceM < 2.17).map(v => [v.distanceM, v.powerDb]), color: COL.accent, width: 2, label: 'matched-filter envelope' }],
      { xmin: 1.85, xmax: 2.17, ymin: -40, ymax: -5, title: `Two reflectors 2.00 m + 2.02 m (2 cm apart, below ΔR = c/2B ≈ ${(rangeResolutionM() * 100).toFixed(1)} cm)`, xlab: 'm' });
    ctx.lineWidth = 2;
    for (const [d, col, lab, yy] of [[2.0, COL.dim, 'truth', 40], [2.02, COL.dim, 'truth', 40], ...naive.map(e => [e.distanceM, COL.warn, 'naive peak', 60]), ...nls.components.map(k => [k.distanceM, COL.ok, 'NLS K=2', 80]), [k1.components[0].distanceM, COL.direct, 'forced K=1', 100]]) {
      ctx.strokeStyle = ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(p.X(d), yy); ctx.lineTo(p.X(d), 300); ctx.stroke(); ctx.font = '10px ui-monospace, Menlo, monospace'; ctx.fillText(lab, p.X(d) + 3, yy);
    }
    ctx.lineWidth = 1; tag(ctx, 'exact fractional delays, noise 0.001 (high SNR)');
    out.textContent = `SYNTHETIC, high SNR. Naive peak-picking: ${naive.length} peak (${naive.map(e => e.distanceM.toFixed(3)).join(', ')} m), merged.\nNLS super-resolution: order ${nls.order}, ${nls.components.map(k => k.distanceM.toFixed(4)).join(' & ')} m (truth 2.0000 & 2.0200).\nFailure cases (tested): forced K=1 -> ${k1.components[0].distanceM.toFixed(4)} m, biased between the two; a near-cancelling coherent pair is flagged ill-conditioned. Note 15–20 cm pairs need no super-resolution: ΔR ≈ ${(rangeResolutionM() * 100).toFixed(1)} cm.`;
  };
  $('labCodes').onclick = () => {
    const sr = 48000, c = speedOfSound(20), ch = chirp({}), a = codedWaveform({ type: 'mseq' }), b = codedWaveform({ type: 'mseq', variant: 'b' }), zc = codedWaveform({ type: 'zc' });
    const scene = (own, other) => { const x = new Float64Array(Math.round(0.16 * sr)), lag = 300;
      const add = (w, d, g) => { const d0 = Math.floor(d), f = d - d0; for (let i = 0; i < w.length; i++) { x[d0 + i] += g * w[i] * (1 - f); x[d0 + i + 1] += g * w[i] * f; } };
      add(own, lag, 1); add(own, lag + 4 / c * sr, 0.3); add(other, lag + 2 / c * sr, 0.5);
      let s = 1; for (let i = 0; i < x.length; i++) x[i] += ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 0.02; return cfarRange(x, own, { directLag: lag }); };
    const r1 = scene(ch, ch), r2 = scene(a, b);
    clear();
    plot(ctx, { x: 0, y: 0, w: cv.width, h: 160 }, [{ pts: r1.view.map(v => [v.distanceM, v.powerDb]), color: COL.warn }, { pts: r1.view.map(v => [v.distanceM, v.thresholdDb]), color: COL.direct, dash: [4, 3] },
      { pts: r1.detections.map(d => [d.distanceM, -8]), dots: true, color: COL.warn, r: 4 }], { xmin: 0, xmax: 4, ymin: -80, ymax: 0, title: 'Plain chirp, second phone also chirping: ghost at 1.00 m + true wall 2.00 m', xlab: 'm' });
    plot(ctx, { x: 0, y: 160, w: cv.width, h: 160 }, [{ pts: r2.view.map(v => [v.distanceM, v.powerDb]), color: COL.ok }, { pts: r2.view.map(v => [v.distanceM, v.thresholdDb]), color: COL.direct, dash: [4, 3] },
      { pts: r2.detections.map(d => [d.distanceM, -8]), dots: true, color: COL.ok, r: 4 }], { xmin: 0, xmax: 4, ymin: -80, ymax: 0, title: 'Own m-sequence vs other phone\'s different m-sequence: ghost rejected', xlab: 'm' });
    tag(ctx, 'interferer 0.5 at 1.00 m, own echo 0.3 at 2.00 m');
    const [p1, p2, p3] = [ch, a, zc].map(peakSidelobeDb);
    out.textContent = `SYNTHETIC. Peak sidelobe (autocorrelation): chirp ${p1.pslDb} dB · m-sequence ${p2.pslDb} dB · Zadoff-Chu ${p3.pslDb} dB. The chirp has the cleanest sidelobes; codes win on rejecting another device.\nChirp detections: ${r1.detections.map(d => d.distanceM.toFixed(2)).join(', ')} m · coded detections: ${r2.detections.map(d => d.distanceM.toFixed(2)).join(', ')} m. All waveforms are audible 4–10 kHz; none are ultrasonic. Live sweep can use any of them (waveform selector).`;
  };
  $('labMaterial').onclick = () => {
    out.textContent = 'Training on seeded synthetic signatures…';
    setTimeout(() => {
      const b = materialBenchmark(chirp({}), { train: 20, test: 20 });
      clear(); const cell = 62, x0 = 170, y0 = 40;
      ctx.font = '600 12px ui-monospace, Menlo, monospace'; ctx.fillStyle = COL.text; ctx.fillText('Confusion matrix, held-out seeds (rows = truth, cols = predicted)', 8, 18);
      MATERIALS.forEach((m, i) => { ctx.fillStyle = COL.dim; ctx.font = '11px ui-monospace, Menlo, monospace'; ctx.fillText(m, 8, y0 + i * cell + cell / 2 + 4); ctx.fillText(m, x0 + i * cell + 4, y0 - 6);
        MATERIALS.forEach((p, j) => { const v = b.confusion[m][p]; ctx.fillStyle = i === j ? `rgba(57,255,136,${0.15 + 0.8 * v / b.n * 4})` : v ? `rgba(248,113,113,${0.3 + v / 10})` : '#030806';
          ctx.fillRect(x0 + j * cell, y0 + i * cell, cell - 3, cell - 3); ctx.fillStyle = COL.text; ctx.font = '600 14px ui-monospace, Menlo, monospace'; ctx.fillText(String(v), x0 + j * cell + 22, y0 + i * cell + 36); }); });
      tag(ctx, 'EXPERIMENTAL · 3 features: band tilt, level, tail');
      out.textContent = `SYNTHETIC, EXPERIMENTAL. Held-out accuracy ${(b.accuracy * 100).toFixed(0)}% on ${b.n} synthetic echoes. These signatures are separable by construction (hard = flat, glass = flat + ringing tail, soft = low-passed, opening = no specular echo).\nLive: UNCALIBRATED. Real materials have not been measured; the page shows a guess with confidence, never a fact.`;
    }, 20);
  };
  $('labRt60').onclick = () => {
    const sr = 48000, ref = chirp({}), n = Math.round(0.6 * sr), rec = new Float64Array(n), rt = 0.4; let s = 3; const r = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5;
    const h = new Float64Array(n - 240 - ref.length); h[0] = 1; for (let i = 1; i < h.length; i++) h[i] = r() * 0.15 * Math.exp(-6.9078 * (i / sr) / rt);
    for (let k = 0; k < h.length; k++) { const g = h[k]; if (Math.abs(g) < 1e-7) continue; for (let i = 0; i < ref.length; i++) rec[240 + k + i] += g * ref[i]; }
    const d = rt60Detail(rec, ref, { sampleRate: sr, directLag: 240 }); drawEdc(d, 'SYNTHETIC', `known RT60 ${rt} s`);
  };
  function drawEdc(d, kind, note) {
    clear();
    if (!d.edc.length) { ctx.fillStyle = COL.warn; ctx.font = '14px ui-monospace, Menlo, monospace'; ctx.fillText('RT60 fit failed: ' + d.status, 20, 40); tag(ctx, note, kind); out.textContent = `${kind}: RT60 fit failure (${d.status}). No volume estimate.`; return; }
    const tmax = d.edc.at(-1)[0];
    const p = plot(ctx, { x: 0, y: 0, w: cv.width, h: 320 }, [{ pts: d.edc, color: COL.accent, width: 2 },
      ...(d.rt60 ? [{ pts: [[d.fitStartSec, -5], [d.fitEndSec, -25]], color: COL.direct, width: 3 }] : [])],
      { xmin: 0, xmax: tmax, ymin: -60, ymax: 0, title: 'Energy decay curve (Schroeder backward integral, dB); yellow = fitted −5…−25 dB interval', xlab: 's' });
    tag(ctx, note, kind);
    const v = sabineVolumeRange(d.rt60);
    out.textContent = d.rt60 ? `${kind} ESTIMATE: RT60 ≈ ${d.rt60.toFixed(2)} s (T20 fit ${(d.fitStartSec * 1000).toFixed(0)}–${(d.fitEndSec * 1000).toFixed(0)} ms). Sabine volume range ${v.minM3.toFixed(0)}–${v.maxM3.toFixed(0)} m³ (${v.assumptions}).` : `${kind}: fit failure (${d.status}). No volume estimate.`;
  }
  $('labMicro').onclick = () => {
    const ref = chirp({}), fr = Array.from({ length: 60 }, (_, k) => simulateRoom({ walls: [{ distanceM: 1.0 + 0.004 * Math.sin(2 * Math.PI * 0.25 * k / 2), reflectivity: 0.5 }], noise: 0.01, seed: 100 + k, directLagSamples: 240 + (k % 3) }).received);
    const st = slowTimePhase(fr, ref, { rangeM: 1.0 }), r = detectPeriodicMotion(st.displacementM);
    const fr0 = Array.from({ length: 60 }, (_, k) => simulateRoom({ walls: [{ distanceM: 1.0, reflectivity: 0.5 }], noise: 0.01, seed: 500 + k, directLagSamples: 240 + (k % 3) }).received);
    const st0 = slowTimePhase(fr0, ref, { rangeM: 1.0 }), r0 = detectPeriodicMotion(st0.displacementM);
    clear();
    plot(ctx, { x: 0, y: 0, w: cv.width, h: 320 }, [
      { pts: st.displacementM.map((d, k) => [k / 2, (d - st.displacementM[0]) * 1000]), color: COL.ok, width: 2, label: 'moving surface' },
      { pts: st.displacementM.map((_, k) => [k / 2, 4 * Math.sin(2 * Math.PI * 0.25 * k / 2)]), color: COL.dim, dash: [4, 3], label: 'truth' },
      { pts: st0.displacementM.map((d, k) => [k / 2, (d - st0.displacementM[0]) * 1000]), color: COL.accent, label: 'static wall' }],
      { xmin: 0, xmax: 30, ymin: -8, ymax: 8, title: 'Slow-time displacement from echo phase at a fixed range bin (mm), 2 chirps/s', xlab: 's' });
    tag(ctx, 'EXPERIMENTAL micro-motion · 4 mm @ 0.25 Hz synthetic');
    out.textContent = `SYNTHETIC, EXPERIMENTAL micro-motion. Moving surface: ${r.detected ? 'periodic micro-motion detected' : 'not detected'} at ${r.freqHz} Hz (${r.cyclesPerMin}/min), amplitude ${r.amplitudeMm} mm, score ${r.score} (truth 0.25 Hz, 4 mm).\nStatic wall (false-detection check): ${r0.detected ? 'DETECTED (false alarm)' : 'no detection'}, score ${r0.score}. Not a health or breathing monitor.`;
  };
  $('labSlam').onclick = () => {
    const r = runSyntheticSlam({ seed: 1 }); clear();
    const poly = r.plan.polygon, sc = 50, ox = 360, oy = 165, P = p => [ox + p.x * sc, oy - p.y * sc];
    ctx.strokeStyle = COL.accent; ctx.lineWidth = 2; ctx.beginPath(); poly.forEach((p, i) => i ? ctx.lineTo(...P(p)) : ctx.moveTo(...P(p))); ctx.closePath(); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = COL.dim; ctx.setLineDash([5, 4]); ctx.beginPath(); r.est.forEach((e, i) => i ? ctx.lineTo(...P({ x: e.truthX, y: e.truthY })) : ctx.moveTo(...P({ x: e.truthX, y: e.truthY }))); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = COL.ok; ctx.beginPath(); r.est.forEach((e, i) => i ? ctx.lineTo(...P(e)) : ctx.moveTo(...P(e))); ctx.stroke(); ctx.lineWidth = 1;
    ctx.fillStyle = COL.text; ctx.font = '600 11px ui-monospace, Menlo, monospace'; ctx.fillText('Map: rectangle from first rotation (blue) · truth path (grey dashed) · particle-filter estimate (green)', 8, 14);
    tag(ctx, 'gyro drift 0.06°/step, 5% clutter, out-and-back path');
    out.textContent = `SYNTHETIC acoustic SLAM-lite. Mean trajectory error ${(r.meanErrorM * 100).toFixed(0)} cm (final ${(r.finalErrorM * 100).toFixed(0)} cm) vs ${(r.deadReckoningMeanErrorM * 100).toFixed(0)} cm with no position estimate. Gyro-bias error ${r.biasErrorDeg.toFixed(1)}°.\nLoop closure on return measured ${r.loopClosure.offsetDeg.toFixed(1)}° of heading drift (truth ≈ ${r.loopClosureTruthDeg.toFixed(1)}°). Live mode: approximate (rectangle-room assumption, non-directional speaker).`;
  };
  $('labBistatic').onclick = () => {
    const c = speedOfSound(20), fs = 48000, D = 1.5, h = 2.0, offset = 0.123, k = 1 + 120e-6, toB = tg => (tg + offset) * fs * k, TA = 0.3, bEmit = 0.9 * fs, TB = bEmit / (fs * k) - offset;
    const w = { aSelf: TA * fs, aOther: (TB + D / c) * fs, bSelf: bEmit, bOther: toB(TA + D / c) };
    const beacon = Array.from({ length: 8 }, (_, n) => toB(TA + n * 0.5 + D / c)), ratio = clockRatio(beacon, 0.5);
    const Draw = twoWayDistance(w), Dfix = twoWayDistance({ ...w, fsB: fs * ratio }), ex = excessPathM(w.bOther, toB(TA + 2 * Math.hypot(D / 2, h) / c), { fs: fs * ratio }), el = bistaticEllipse(Dfix, ex);
    clear(); const sc = 60, ox = 300, oy = 270, P = (x, y) => [ox + x * sc, oy - y * sc];
    ctx.strokeStyle = COL.dim; ctx.beginPath(); ctx.moveTo(...P(-2, h)); ctx.lineTo(...P(4, h)); ctx.stroke(); ctx.fillStyle = COL.dim; ctx.fillText('wall', ...P(3.5, h + 0.1));
    ctx.strokeStyle = COL.ok; ctx.beginPath(); ctx.ellipse(...P(D / 2, 0), el.semiMajorM * sc, el.semiMinorM * sc, 0, Math.PI, 2 * Math.PI); ctx.stroke();
    ctx.strokeStyle = COL.accent; ctx.beginPath(); ctx.moveTo(...P(0, 0)); ctx.lineTo(...P(D / 2, h)); ctx.lineTo(...P(D, 0)); ctx.stroke();
    for (const [x, l] of [[0, 'A (transmit)'], [D, 'B (record)']]) { ctx.fillStyle = COL.direct; ctx.fillRect(P(x, 0)[0] - 5, P(x, 0)[1] - 8, 10, 16); ctx.fillText(l, P(x, 0)[0] - 20, P(x, 0)[1] + 22); }
    ctx.fillStyle = COL.text; ctx.font = '600 11px ui-monospace, Menlo, monospace'; ctx.fillText('Bistatic: echo path A→wall→B lies on an ellipse with foci A, B (green)', 8, 14);
    tag(ctx, 'clock offset 123 ms, 120 ppm sample-rate drift');
    out.textContent = `SYNTHETIC bistatic. Phone-to-phone distance by two-way timing: ${Draw.toFixed(3)} m raw, ${Dfix.toFixed(3)} m after drift correction from the beacon (${((ratio - 1) * 1e6).toFixed(0)} ppm measured; truth 1.500 m). Clock offset (123 ms) cancels exactly.\nExcess path at B (clock-free): ${ex.toFixed(3)} m -> ellipse semi-minor ${el.semiMinorM.toFixed(3)} m = wall distance if the wall is parallel to the baseline (truth 2.000 m).\nLive: one phone opens Lab → "Bistatic transmit", the other "Bistatic receive"; see README for the two-way protocol.`;
  };
  return { drawEdc, drawProof };
}
