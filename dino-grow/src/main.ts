import { gallery } from './gallery';
import { showcase } from './showcase';
const canvas = document.getElementById('c') as HTMLCanvasElement;
const q = new URLSearchParams(location.search);
if (q.has('gallery')) gallery(canvas);
else if (q.has('jungle')) showcase(canvas, q.get('jungle') || 'giants');
