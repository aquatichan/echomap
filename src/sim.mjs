import { chirp, speedOfSound } from './dsp.mjs';
// Deterministic synthetic room: direct path + wall echoes + noise. Ground truth known.
export function simulateRoom({ walls = [{ distanceM: 1.5, reflectivity: 0.5 }], sampleRate = 48000,
  seconds = 0.12, tempC = 20, noise = 0.01, seed = 1, directLagSamples = 240, directGain = 1 } = {}) {
  const reference = chirp({ sampleRate });
  const n = Math.round(sampleRate * seconds), received = new Float64Array(n);
  let s = seed; const rand = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5;
  const c = speedOfSound(tempC);
  const addEcho = (delaySamples, gain) => {
    const d0 = Math.floor(delaySamples), frac = delaySamples - d0;
    for (let i = 0; i < reference.length; i++) {
      const j = d0 + i; if (j + 1 >= n) break;
      received[j] += gain * reference[i] * (1 - frac);
      received[j+1] += gain * reference[i] * frac;
    }
  };
  addEcho(directLagSamples, directGain);
  for (const w of walls) {
    const delay = directLagSamples + (2 * w.distanceM / c) * sampleRate;
    addEcho(delay, w.reflectivity / (1 + w.distanceM)); // spreading loss
  }
  for (let i = 0; i < n; i++) received[i] += noise * rand();
  return { received, reference, directLagSamples };
}
// Rectangular room ray distance for polar sweep demo. Phone at (x,y) in w x h room.
export function roomRayDistance(angleRad, { w = 5, h = 4, x = 2.5, y = 2 } = {}) {
  const dx = Math.cos(angleRad), dy = Math.sin(angleRad); let t = Infinity;
  if (dx > 1e-9) t = Math.min(t, (w - x) / dx); if (dx < -1e-9) t = Math.min(t, -x / dx);
  if (dy > 1e-9) t = Math.min(t, (h - y) / dy); if (dy < -1e-9) t = Math.min(t, -y / dy);
  return t;
}
