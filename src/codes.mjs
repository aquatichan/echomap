// EchoMap coded waveforms: m-sequence (BPSK, half-sine chips) and Zadoff-Chu
// (phase-coded) on a 7 kHz carrier at 3 kchip/s, so the main lobe stays in the
// same 4-10 kHz band as the chirp (audible; never "ultrasonic"). Different
// codes cross-correlate weakly, so two EchoMaps in one room don't see each
// other's pings as walls; a shared plain chirp does.
import { analyticCorrelation, envelopePower } from './detect.mjs';

const TAPS = { 7: [7, 6], '7b': [7, 3], 8: [8, 6, 5, 4], 9: [9, 5] }; // primitive polynomials
export function mSequence(order = 7, variant = '') {
  const taps = TAPS[String(order) + variant], n = parseInt(order, 10);
  let reg = (1 << n) - 1; const out = [];
  for (let i = 0; i < (1 << n) - 1; i++) {
    out.push(reg & 1 ? 1 : -1);
    let fb = 0; for (const t of taps) fb ^= (reg >> (n - t)) & 1;
    reg = (reg >> 1) | (fb << (n - 1));
  }
  return out;
}
export function zadoffChuPhases(N = 127, root = 1) { // N odd (prime here)
  return Array.from({ length: N }, (_, k) => -Math.PI * root * k * (k + 1) / N);
}
export function codedWaveform({ type = 'mseq', sampleRate = 48000, fc = 7000, chipRate = 3000, order = 7, variant = '', N = 127, root = 1, amplitude = 0.8 } = {}) {
  const phases = type === 'zc' ? zadoffChuPhases(N, root) : null, bits = type === 'zc' ? null : mSequence(order, variant);
  const nChips = phases ? phases.length : bits.length, spc = sampleRate / chipRate, n = Math.round(nChips * spc);
  const out = new Float64Array(n), edge = Math.round(0.003 * sampleRate);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate, k = Math.min(nChips - 1, Math.floor(i / spc)), tau = (i - k * spc) / spc;
    const taper = Math.min(1, i / edge, (n - 1 - i) / edge);
    out[i] = phases
      ? amplitude * taper * Math.cos(2 * Math.PI * fc * t + phases[k])
      : amplitude * taper * bits[k] * Math.sin(Math.PI * tau) * Math.cos(2 * Math.PI * fc * t);
  }
  return out;
}
// Peak sidelobe level of the autocorrelation envelope, dB below the main peak.
export function peakSidelobeDb(w) {
  const pad = new Float64Array(w.length * 3); pad.set(w, w.length);
  const p = envelopePower(analyticCorrelation(pad, w)), k0 = w.length;
  let i = k0; while (i + 1 < p.length && p[i + 1] < p[i]) i++; // walk to first null
  const nullW = i - k0;
  let side = 0;
  for (let j = 0; j < p.length; j++) if (Math.abs(j - k0) > nullW) side = Math.max(side, p[j]);
  return { pslDb: Math.round(10 * Math.log10(side / p[k0]) * 10) / 10, mainlobeSamples: nullW };
}

// Distress ping ("signal responders", EXPERIMENTAL): one Zadoff-Chu coded ping
// every periodSec. Low duty cycle for battery; same code as two-phone mode so a
// receiving phone's matched filter can pick it out of noise.
export function distressPing({ sampleRate = 48000, periodSec = 5 } = {}) {
  const ping = codedWaveform({ type: 'zc', sampleRate });
  const pingSec = ping.length / sampleRate;
  return { ping, periodSec, pingSec, dutyPct: Math.round(pingSec / periodSec * 10000) / 100 };
}
