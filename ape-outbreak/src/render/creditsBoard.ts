import * as THREE from 'three';

export const CREDIT_LINES = [
  'CREDITS',
  '',
  'Game, gorillas, zombies, city & synth sounds:',
  '  made for Ape Outbreak',
  '',
  'Cars: "Car sedan", "Car hatchback", "Car taxi",',
  '  "Car police" by Kay Lousberg (KayKit) — CC0',
  '',
  'Sounds (Freesound, CC0):',
  '  "Deep Growl" by mburgess1',
  '  "Monster Guttural Growl, Dry" by DeqstersLab',
  '  "raptorshreak" by Nerdwizard78',
];

/** a small board by the stall listing every asset the game uses */
export function creditsBoard(at: THREE.Vector3, faceTo: THREE.Vector3): THREE.Group {
  const c = document.createElement('canvas'); c.width = 768; c.height = 640;
  const g = c.getContext('2d')!;
  g.fillStyle = '#17131a'; g.fillRect(0, 0, 768, 640);
  g.strokeStyle = '#ffd84a'; g.lineWidth = 6; g.strokeRect(6, 6, 756, 628);
  g.fillStyle = '#f1e4d0'; g.textBaseline = 'top';
  CREDIT_LINES.forEach((l, i) => { g.font = i === 0 ? 'bold 46px system-ui' : '26px system-ui'; g.fillText(l, 30, 24 + i * 48 + (i ? 20 : 0)); });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const grp = new THREE.Group();
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.25), new THREE.MeshBasicMaterial({ map: tex }));
  board.position.y = 1.2;
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.6, 0.08), new THREE.MeshLambertMaterial({ color: '#2a2526' }));
  post.position.y = 0.3;
  grp.add(board, post);
  grp.position.copy(at);
  grp.lookAt(faceTo.x, at.y, faceTo.z);
  return grp;
}
