import { exposure, Lighter, LightJob } from './light';

// three of these run side by side: one paints the shell (a rough picture first, then shadows in full detail), two share the furniture
self.onmessage = (e: MessageEvent<LightJob & { part: string }>) => {
  const j = e.data, L = new Lighter(j), send = (k: string, a: Float32Array, x = 0) => (self as any).postMessage({ k, a, x }, [a.buffer]);
  if (j.part !== 'map') return send('pts', L.points(10, j.part === 'pts1' ? 1 : 0));
  const rough = L.map(4, 4, 8), x = exposure(rough, j.charts, j.size); send('map', rough, x);
  const fine = L.map(1, 14, 0), soft = L.map(3, 0, 20); for (let i = 0; i < fine.length; i++) fine[i] += soft[i]; send('map', fine, x);
};
