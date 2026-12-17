import * as THREE from 'three';
import type { Game } from '../game';
import type { Box, BoxKind } from '../sim/boxworld';
import { buildHub, buildLevel, LevelDef, HubDef, AreaId, AREA_X, Area } from './levels';
import type { ObjState } from './state';

/** a canvas texture drawn once */
function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
function grime(g: CanvasRenderingContext2D, w: number, h: number, n: number, a: number) {
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * a})`; g.beginPath(); g.arc(rnd() * w, rnd() * h, 2 + rnd() * 18, 0, 7); g.fill(); }
  for (let i = 0; i < n / 3; i++) { g.fillStyle = `rgba(40,25,10,${rnd() * a})`; g.fillRect(rnd() * w, rnd() * h * 0.6, 1 + rnd() * 2, 10 + rnd() * 50); }
}

/** wall, floor and metal looks per level: [base colour, texture painter] */
const PAINT: Record<string, (g: CanvasRenderingContext2D) => void> = {
  tile: g => { g.fillStyle = '#8d9590'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#5d6662'; for (let i = 0; i <= 128; i += 16) { g.fillRect(i, 0, 1, 128); g.fillRect(0, i, 128, 1); } grime(g, 128, 128, 40, 0.35); },
  concrete: g => { g.fillStyle = '#6a6862'; g.fillRect(0, 0, 128, 128); for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 255 : 0},0.04)`; g.fillRect(rnd() * 128, rnd() * 128, 3, 3); } grime(g, 128, 128, 30, 0.4); },
  hospital: g => { g.fillStyle = '#b9c3b8'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#6f8f86'; g.fillRect(0, 84, 128, 44); g.fillStyle = '#3f5752'; g.fillRect(0, 82, 128, 3); grime(g, 128, 128, 50, 0.3); },
  checker: g => { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.fillStyle = (x + y) % 2 ? '#8a8c86' : '#c8c8bc'; g.fillRect(x * 32, y * 32, 32, 32); } grime(g, 128, 128, 40, 0.3); },
  rust: g => { g.fillStyle = '#4a3a30'; g.fillRect(0, 0, 128, 128); for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${120 + rnd() * 80},${50 + rnd() * 30},20,${rnd() * 0.25})`; g.beginPath(); g.arc(rnd() * 128, rnd() * 128, 1 + rnd() * 6, 0, 7); g.fill(); } g.fillStyle = '#2a201b'; for (let i = 0; i < 128; i += 32) g.fillRect(0, i, 128, 2); },
  rock: g => { g.fillStyle = '#3b3236'; g.fillRect(0, 0, 128, 128); for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(${rnd() > 0.5 ? 90 : 10},${rnd() > 0.5 ? 60 : 10},${rnd() > 0.5 ? 70 : 10},0.25)`; g.beginPath(); g.arc(rnd() * 128, rnd() * 128, 3 + rnd() * 14, 0, 7); g.fill(); } },
  bars: g => { g.clearRect(0, 0, 64, 64); g.fillStyle = '#3d3f44'; for (let x = 2; x < 64; x += 16) g.fillRect(x, 0, 5, 64); g.fillRect(0, 0, 64, 5); g.fillRect(0, 59, 64, 5); },
  metal: g => { g.fillStyle = '#4b4f55'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#3a3d42'; for (let i = 0; i < 128; i += 8) g.fillRect(0, i, 128, 1); grime(g, 128, 128, 25, 0.35); },
};

type Look = { wall: string; floor: string; ceil: string; metal: string; tint: [string, string, string] };
const LOOKS: Record<number, Look> = {
  0: { wall: 'metal', floor: 'concrete', ceil: 'metal', metal: 'metal', tint: ['#9aa2a8', '#6d7075', '#555a60'] }, // hub
  1: { wall: 'tile', floor: 'concrete', ceil: 'concrete', metal: 'metal', tint: ['#a8b0a8', '#7a7670', '#4c4a48'] },
  2: { wall: 'hospital', floor: 'checker', ceil: 'tile', metal: 'metal', tint: ['#d0d4c4', '#b0aca0', '#8a8a80'] },
  3: { wall: 'rust', floor: 'rust', ceil: 'rust', metal: 'rust', tint: ['#a08a78', '#a08a78', '#a08a78'] },
  4: { wall: 'rock', floor: 'rock', ceil: 'rock', metal: 'rust', tint: ['#9a8088', '#6a5860', '#806870'] },
};

/** one box as geometry, uvs in metres (1 repeat per 2 m) */
function boxGeo(b: Box): THREE.BufferGeometry {
  const sx = b.max.x - b.min.x, sy = b.max.y - b.min.y, sz = b.max.z - b.min.z;
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k, u = uv.getX(i), v = uv.getY(i);
    const [w, h] = f < 2 ? [sz, sy] : f < 4 ? [sx, sz] : [sx, sy];
    uv.setXY(i, (u * w) / 2, (v * h) / 2);
  }
  return g;
}

function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // BufferGeometryUtils-free merge: all box geometries share the same attributes
  let n = 0, ni = 0;
  for (const g of geos) { n += g.getAttribute('position').count; ni += g.index!.count; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = new Uint32Array(ni);
  let o = 0, oi = 0;
  for (const g of geos) {
    pos.set(g.getAttribute('position').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    uv.set(g.getAttribute('uv').array as Float32Array, o * 2);
    const gi = g.index!.array;
    for (let i = 0; i < gi.length; i++) idx[oi + i] = gi[i] + o;
    o += g.getAttribute('position').count; oi += gi.length;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

const texCache = new Map<string, THREE.CanvasTexture>();
const paint = (k: string) => { if (!texCache.has(k)) texCache.set(k, tex(k === 'bars' ? 64 : 128, k === 'bars' ? 64 : 128, PAINT[k])); return texCache.get(k)!; };

/** a sign: text on a dark plate */
export function sign(text: string, color: string, w = 1.6, h = 0.4, bg = '#0a0a0a'): THREE.Mesh {
  const t = tex(512, Math.round(512 * h / w), g => {
    g.fillStyle = bg; g.fillRect(0, 0, 512, 512);
    g.fillStyle = color; g.font = `900 ${Math.round(300 * h / w)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = color; g.shadowBlur = 18;
    g.fillText(text, 256, 256 * h / w);
  }, false);
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }));
}

interface ObjVisual { group: THREE.Group; light: THREE.Mesh; base: THREE.Vector3; carry?: THREE.Object3D }

/** everything you see in the horror areas: level geometry, decor, objectives, exits, cages, lights */
export class HorrorView {
  groups = new Map<AreaId, THREE.Group>();
  private objs = new Map<number, ObjVisual[]>();
  private exits = new Map<number, THREE.Mesh[]>();
  private lamps: { light: THREE.PointLight; base: number; t: number; area: AreaId }[] = [];
  private water: THREE.Mesh | null = null;
  private motes: THREE.Points | null = null;
  flashlight: THREE.SpotLight;
  /** 0..1, how dark the lights go (the hospital's blackouts) */
  blackout = 0;
  levels: LevelDef[];
  hub: HubDef;

  constructor(private game: Game) {
    this.hub = buildHub();
    this.levels = [1, 2, 3, 4].map(n => buildLevel(n as 1 | 2 | 3 | 4));
    this.groups.set('hub', this.buildArea(0, this.hub.boxes, this.hub.area));
    this.hubDecor();
    for (const l of this.levels) {
      const g = this.buildArea(l.n, l.boxes, l.n <= 2 ? l.area : undefined);
      this.groups.set(l.area.id, g);
      this.levelDecor(l, g);
    }
    for (const g of this.groups.values()) { g.visible = false; game.scene.add(g); }
    // the wrist flashlight: one real light for the local player
    this.flashlight = new THREE.SpotLight('#fff1d6', 0, 26, 0.5, 0.45, 1.3);
    this.flashlight.visible = false;
    game.scene.add(this.flashlight, this.flashlight.target);
    game.on('area', () => this.atmosphere());
    game.onFrame(dt => this.update(dt));
  }

  private buildArea(look: number, boxes: Box[], ground?: Area): THREE.Group {
    const L = LOOKS[look], group = new THREE.Group();
    if (ground) {
      // the world's ground plane belongs to the city view, which is hidden here
      const w = ground.max.x - ground.min.x, d = ground.max.z - ground.min.z;
      const t = paint(L.floor).clone(); t.repeat.set(w / 2, d / 2); t.needsUpdate = true;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ map: t, color: L.tint[1] }));
      m.rotation.x = -Math.PI / 2;
      m.position.set((ground.min.x + ground.max.x) / 2, 0.001, (ground.min.z + ground.max.z) / 2);
      group.add(m);
    }
    const by: Partial<Record<BoxKind, Box[]>> = {};
    for (const b of boxes) (by[b.kind] ||= []).push(b);
    const mat = (key: string, tint: string, extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ map: paint(key), color: tint, ...extra });
    const add = (kinds: BoxKind[], m: THREE.Material) => {
      const list = kinds.flatMap(k => by[k] || []);
      if (list.length) group.add(new THREE.Mesh(merge(list.map(boxGeo)), m));
    };
    add(['wall', 'building', 'ledge', 'tower'], mat(L.wall, L.tint[0]));
    add(['floor', 'prop'], mat(L.floor, L.tint[1]));
    add(['ceil'], mat(L.ceil, L.tint[2]));
    add(['metal'], mat(L.metal, '#9a9aa0'));
    add(['cage'], new THREE.MeshLambertMaterial({ map: paint('bars'), color: '#8a8c92', alphaTest: 0.5, side: THREE.DoubleSide }));
    add(['glass'], new THREE.MeshLambertMaterial({ color: '#6a8a96', transparent: true, opacity: 0.25, depthWrite: false }));
    return group;
  }

  private hubDecor() {
    const g = this.groups.get('hub')!, ox = AREA_X.hub;
    const s = sign('LIGHTS OUT', '#ff3a2a', 6, 1.2);
    s.position.set(ox, 3.1, -7.55); g.add(s);
    ['LINE 9', 'ST. HOLLOW', 'THE DEEP', 'THE PIT'].forEach((t, i) => {
      const x = [-5, -1.7, 1.7, 5][i];
      const m = sign(t, '#ffd27a', 2, 0.32); m.position.set(ox + x, 2.6, -7.58); g.add(m);
    });
    // a cold work light over the computer
    const l = new THREE.PointLight('#9ec4ff', 6, 14, 1.6); l.position.set(ox, 3.6, -2);
    g.add(l); this.lamps.push({ light: l, base: 6, t: 0, area: 'hub' });
  }

  private levelDecor(l: LevelDef, g: THREE.Group) {
    const id = l.area.id;
    for (const p of l.lights) {
      const light = new THREE.PointLight(l.n === 2 ? '#d8f0ff' : l.n === 3 ? '#5ad0ff' : l.n === 4 ? '#ff5a3a' : '#ffcf8a', l.n === 4 ? 30 : 9, l.n === 4 ? 45 : 16, 1.6);
      light.position.copy(p);
      g.add(light);
      this.lamps.push({ light, base: light.intensity, t: rnd() * 10, area: id });
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.08, 0.2), new THREE.MeshBasicMaterial({ color: light.color, toneMapped: false }));
      bulb.position.copy(p).y += 0.25; g.add(bulb);
    }
    // cage, revive button, exit door
    const reviveBtn = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.1, 20), new THREE.MeshLambertMaterial({ color: '#202a40' }));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#3a8cff', toneMapped: false }));
    dome.position.y = 0.05;
    reviveBtn.add(plate, dome);
    reviveBtn.position.copy(l.revive);
    const rs = sign('REVIVE', '#6ab0ff', 0.9, 0.22); rs.position.set(0, 0.5, 0); rs.rotation.y = Math.PI / 2;
    reviveBtn.add(rs);
    g.add(reviveBtn);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.6), new THREE.MeshBasicMaterial({ color: '#ff2a2a', transparent: true, opacity: 0.35, side: THREE.DoubleSide, toneMapped: false }));
    door.position.copy(l.exit).y += 1.3;
    if (l.n === 1 || l.n === 2) door.rotation.y = Math.PI / 2;
    const es = sign('EXIT', '#ff3a2a', 1, 0.3); es.position.copy(door.position).y += 1.55; es.rotation.copy(door.rotation);
    g.add(door, es);
    this.exits.set(l.n, [door, es]);
    // objectives
    const vis: ObjVisual[] = [];
    for (const o of l.objectives) {
      const og = new THREE.Group();
      let light: THREE.Mesh;
      if (o.kind === 'button') {
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.08), new THREE.MeshLambertMaterial({ color: '#33302c' }));
        light = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.08, 18), new THREE.MeshBasicMaterial({ color: '#ff3020', toneMapped: false }));
        light.rotation.x = Math.PI / 2; light.position.z = 0.06;
        og.add(back, light);
      } else if (o.kind === 'hold') {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.2, 8), new THREE.MeshLambertMaterial({ color: '#2b2622' }));
        post.position.y = 0.6;
        light = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), new THREE.MeshBasicMaterial({ color: '#40382c', toneMapped: false }));
        light.position.y = 1.35;
        const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.5, 8, 1, true), new THREE.MeshLambertMaterial({ map: paint('bars'), alphaTest: 0.5, side: THREE.DoubleSide }));
        cage.position.y = 1.35;
        og.add(post, light, cage);
      } else {
        light = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 12), new THREE.MeshBasicMaterial({ color: '#ffd23a', toneMapped: false }));
        light.position.y = 0.15;
        og.add(light);
        const socket = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.2), new THREE.MeshLambertMaterial({ color: '#2a2a2e', emissive: '#301000' }));
        socket.position.copy((o as { socket: THREE.Vector3 }).socket);
        g.add(socket);
      }
      og.position.copy(o.at);
      // face the button's plate away from the nearest wall: buttons sit on walls facing the room
      if (o.kind === 'button') og.lookAt(l.start.x, o.at.y, l.start.z);
      g.add(og);
      vis.push({ group: og, light, base: o.at.clone() });
    }
    this.objs.set(l.n, vis);
    if (l.n === 1) this.subwayDecor(l, g);
    if (l.n === 2) this.hospitalDecor(l, g);
    if (l.n === 3) this.deepDecor(l, g);
    if (l.n === 4) this.pitDecor(l, g);
  }

  private subwayDecor(l: LevelDef, g: THREE.Group) {
    const ox = AREA_X.l1;
    // black water in the tunnels, rails, a yellow platform edge, signs
    const water = new THREE.Mesh(new THREE.PlaneGeometry(120, 26), new THREE.MeshPhongMaterial({ color: '#0a1416', specular: '#3a5a60', shininess: 90, transparent: true, opacity: 0.85 }));
    water.rotation.x = -Math.PI / 2; water.position.set(ox, 0.35, 0);
    g.add(water); this.water = water;
    const rails: THREE.BufferGeometry[] = [];
    for (const z of [-10, -8, 8, 10]) { const r = new THREE.BoxGeometry(120, 0.12, 0.1); r.translate(ox, 0.06, z); rails.push(r); }
    for (let x = -58; x < 60; x += 1.2) for (const z of [-9, 9]) { const t = new THREE.BoxGeometry(0.25, 0.06, 3); t.translate(ox + x, 0.03, z); rails.push(t); }
    g.add(new THREE.Mesh(merge(rails), new THREE.MeshLambertMaterial({ color: '#3a3530' })));
    const edge: THREE.BufferGeometry[] = [];
    for (const z of [-5.85, 5.85]) { const e = new THREE.BoxGeometry(80, 0.02, 0.3); e.translate(ox, 1.01, z); edge.push(e); }
    g.add(new THREE.Mesh(merge(edge), new THREE.MeshLambertMaterial({ color: '#c8a020' })));
    for (const x of [-20, 20]) for (const z of [-12.8, 12.8]) {
      const s = sign('LINE 9', '#e8e8e8', 2.4, 0.6, '#1a3a8a'); s.position.set(ox + x, 3, z + (z < 0 ? 0.2 : -0.2)); if (z > 0) s.rotation.y = Math.PI; g.add(s);
    }
    const out = sign('WAY OUT →', '#e8e8e8', 2, 0.4, '#1a5a2a'); out.position.set(ox - 30, 3.2, -5.6); g.add(out);
  }

  private hospitalDecor(_l: LevelDef, g: THREE.Group) {
    const ox = AREA_X.l2;
    const signs: [string, number, number, number][] = [['WARD A', -30, 4.2, 0], ['WARD B', 0, 4.2, 0], ['WARD C', 30, 4.2, 0], ['THEATRE', 0, -4.2, Math.PI], ['GENERATOR', 30, -4.2, Math.PI], ['NURSES', -30, -4.2, Math.PI]];
    for (const [t, x, z, ry] of signs) { const s = sign(t, '#1a1a1a', 1.6, 0.35, '#d8d0b8'); s.position.set(ox + x, 2.7, z + (ry ? 0.17 : -0.17)); s.rotation.y = ry; g.add(s); }
    // curtains between beds
    const cur = new THREE.MeshLambertMaterial({ color: '#7a9a92', side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
    for (const [x, z] of [[-34, 11.5], [-34, 17.5], [-7, 14], [7, 14]]) { const c = new THREE.Mesh(new THREE.PlaneGeometry(3, 2.2), cur); c.position.set(ox + x, 1.4, z); g.add(c); }
    // a red cross on the generator room door wall
    const x = sign('+', '#e02020', 0.6, 0.6, '#f0f0f0'); x.position.set(ox - 36, 2.2, 3.82); x.rotation.y = Math.PI; g.add(x);
  }

  private deepDecor(l: LevelDef, g: THREE.Group) {
    const ox = AREA_X.l3;
    // the sea floor far below, drifting motes, cables hanging into the dark
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(420, 160), new THREE.MeshLambertMaterial({ color: '#0d1a1c' }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(ox, 0.02, 0); g.add(floor);
    const n = 1400, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([ox - 200 + rnd() * 400, rnd() * 80, -60 + rnd() * 120], i * 3);
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.motes = new THREE.Points(pg, new THREE.PointsMaterial({ color: '#6adfff', size: 0.18, transparent: true, opacity: 0.7, depthWrite: false }));
    g.add(this.motes);
    const cables: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 40; i++) { const c = new THREE.CylinderGeometry(0.04, 0.04, 40, 4); c.translate(ox - 190 + rnd() * 380, 30 + rnd() * 20, -50 + rnd() * 100); cables.push(c); }
    g.add(new THREE.Mesh(merge(cables), new THREE.MeshLambertMaterial({ color: '#1a1e22' })));
    void l;
  }

  private pitDecor(_l: LevelDef, g: THREE.Group) {
    const ox = AREA_X.l4;
    // a bloody-orange glow above the pit's rim, a scorched floor
    const sky = new THREE.Mesh(new THREE.CircleGeometry(70, 32), new THREE.MeshBasicMaterial({ color: '#4a1208', fog: false, side: THREE.DoubleSide }));
    sky.rotation.x = Math.PI / 2; sky.position.set(ox, 60, 0); g.add(sky);
    const rock = paint('rock').clone(); rock.repeat.set(33, 33); rock.needsUpdate = true;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(66, 40), new THREE.MeshLambertMaterial({ map: rock, color: '#5a4a48' }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(ox, 0.02, 0); g.add(floor);
  }

  /** objectives: lit when done, fuses follow their carrier or rest where they were dropped */
  setObjectives(n: number, objs: ObjState[], exitOpen: boolean, handOf: (id: string) => THREE.Vector3 | null) {
    const vis = this.objs.get(n);
    if (!vis) return;
    const def = this.levels[n - 1].objectives;
    objs.forEach((o, i) => {
      const v = vis[i], d = def[i];
      const m = v.light.material as THREE.MeshBasicMaterial;
      if (d.kind === 'button') m.color.set(o.done ? '#30ff60' : '#ff3020');
      else if (d.kind === 'hold') m.color.set(o.done ? '#ffe7a0' : new THREE.Color('#40382c').lerp(new THREE.Color('#ffe7a0'), o.progress / 3));
      else {
        const hand = o.carrier ? handOf(o.carrier) : null;
        if (o.done) v.group.position.copy((d as { socket: THREE.Vector3 }).socket);
        else if (hand) v.group.position.copy(hand).y -= 0.1;
        else v.group.position.copy(o.pos);
      }
    });
    const [door, es] = this.exits.get(n)!;
    (door.material as THREE.MeshBasicMaterial).color.set(exitOpen ? '#30ff70' : '#ff2a2a');
    (door.material as THREE.MeshBasicMaterial).opacity = exitOpen ? 0.5 : 0.35;
    es.visible = true;
  }

  /** fog, background and lights for the area you are in */
  atmosphere() {
    const g = this.game, a = g.areas.get(g.area)!;
    for (const [id, grp] of this.groups) grp.visible = id === g.area;
    g.cityView.group.visible = g.area === 'city';
    const d = g.scene.userData.dusk;
    if (d) { d.sky.visible = !a.dark; d.hemi.intensity = a.dark ? 0.12 : 1.6; d.sun.intensity = a.dark ? 0 : 1.4; }
    g.scene.fog = new THREE.Fog(a.fog[0], a.fog[1], a.fog[2]);
    g.scene.background = new THREE.Color(a.fog[0]);
    this.flashlight.visible = a.dark;
    this.flashlight.intensity = a.dark ? 40 : 0;
  }

  private update(dt: number) {
    const g = this.game;
    if (g.area === 'city') return;
    for (const l of this.lamps) {
      if (l.area !== g.area) continue;
      l.t += dt;
      const flick = Math.sin(l.t * 17) > 0.93 || Math.sin(l.t * 5.1) > 0.98 ? 0.15 : 1;
      l.light.intensity = l.base * flick * (1 - this.blackout);
    }
    // the flashlight rides the right wrist (VR) or the head (flat), pointing where you aim
    const from = g.vr ? g.hands[1] : g.head;
    this.flashlight.position.copy(from);
    this.flashlight.target.position.copy(from).addScaledVector(g.aimDir[1], 5);
    this.flashlight.target.updateMatrixWorld();
    if (this.water) (this.water.material as THREE.MeshPhongMaterial).opacity = 0.8 + Math.sin(g.t * 1.3) * 0.05;
    if (this.motes) this.motes.position.y = Math.sin(g.t * 0.2) * 1.5;
  }
}
