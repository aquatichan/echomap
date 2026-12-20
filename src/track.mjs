import { estimateDistances } from './dsp.mjs';
import { simulateRoom } from './sim.mjs';
// Doppler-by-ranging: repeated chirps -> range series -> velocity by least squares.
export function estimateVelocity(samples) { // [{t, distanceM}]
  const n = samples.length; if (n < 2) return null;
  const mt = samples.reduce((a,s)=>a+s.t,0)/n, md = samples.reduce((a,s)=>a+s.distanceM,0)/n;
  let num=0, den=0;
  for (const s of samples) { num += (s.t-mt)*(s.distanceM-md); den += (s.t-mt)**2; }
  const v = den ? num/den : 0; // m/s, negative = approaching
  const resid = Math.sqrt(samples.reduce((a,s)=>a+(s.distanceM-(md+v*(s.t-mt)))**2,0)/n);
  return { velocityMps: Math.round(v*1000)/1000, residualM: Math.round(resid*1000)/1000,
    state: v < -0.05 ? 'approaching' : v > 0.05 ? 'receding' : 'stationary' };
}
export function trackMovingTarget({ startM=3, velocityMps=-0.5, seconds=2, chirpsPerSecond=10, seed=1 }={}) {
  const samples=[];
  for (let i=0;i<=seconds*chirpsPerSecond;i++){
    const t=i/chirpsPerSecond, d=startM+velocityMps*t;
    const {received,reference,directLagSamples}=simulateRoom({walls:[{distanceM:d,reflectivity:0.8}],noise:0.02,seed:seed+i});
    const est=estimateDistances(received,reference,{directLag:directLagSamples});
    if (est.length) samples.push({t, distanceM:est[0].distanceM, truthM:d});
  }
  return { samples, ...estimateVelocity(samples) };
}
// Room reconstruction: polar sweep points -> robust axis-aligned room estimate.
export function reconstructRoom(points) { // [{angleRad, distanceM}]
  const xs=points.map(p=>Math.cos(p.angleRad)*p.distanceM).sort((a,b)=>a-b);
  const ys=points.map(p=>Math.sin(p.angleRad)*p.distanceM).sort((a,b)=>a-b);
  const q=(arr,f)=>arr[Math.min(arr.length-1,Math.max(0,Math.floor(f*arr.length)))];
  // walls are extremes; use near-extreme quantiles to reject multipath outliers
  const minX=q(xs,0.01), maxX=q(xs,0.99), minY=q(ys,0.01), maxY=q(ys,0.99);
  return { widthM:Math.round((maxX-minX)*100)/100, depthM:Math.round((maxY-minY)*100)/100,
    centerOffsetM:{x:Math.round((maxX+minX)/2*100)/100, y:Math.round((maxY+minY)/2*100)/100} };
}
// Coherent averaging: average correlation magnitudes across chirps before peak-picking
// suppresses uncorrelated noise ~sqrt(N). Returns averaged magnitude array.
export function averageCorrelations(corrs){
  const n=Math.min(...corrs.map(c=>c.length)), out=new Float64Array(n);
  for(const c of corrs) for(let i=0;i<n;i++) out[i]+=Math.abs(c[i])/corrs.length;
  return out;
}
