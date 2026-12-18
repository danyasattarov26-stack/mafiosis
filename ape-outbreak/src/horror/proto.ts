import * as THREE from 'three';
import type { Monster, MState } from './monsters';
import type { MonsterKind } from './levels';

const KINDS: MonsterKind[] = ['stretcher', 'still', 'gulper', 'leviathan', 'colossus'];
const STATES: MState[] = ['patrol', 'investigate', 'chase', 'stunned'];
const HEAD = 9, MB = 28;

/** the host's monsters, 10 times a second: meter, blackout, then 28 bytes a monster */
export function encodeMonsters(list: Monster[], meter: number, blackout: number): ArrayBuffer {
  const buf = new ArrayBuffer(HEAD + list.length * MB), d = new DataView(buf);
  d.setFloat32(0, meter); d.setFloat32(4, blackout); d.setUint8(8, list.length);
  list.forEach((m, i) => {
    const o = HEAD + i * MB;
    d.setUint8(o, m.id); d.setUint8(o + 1, KINDS.indexOf(m.kind)); d.setUint8(o + 2, STATES.indexOf(m.state)); d.setUint8(o + 3, m.heard ? 1 : 0);
    d.setFloat32(o + 4, m.pos.x); d.setFloat32(o + 8, m.pos.y); d.setFloat32(o + 12, m.pos.z);
    d.setFloat32(o + 16, m.yaw);
    const h = m.heard || m.pos;
    d.setFloat32(o + 20, h.x - m.pos.x); d.setInt16(o + 24, Math.round((h.y - m.pos.y) * 100)); d.setInt16(o + 26, Math.round(Math.max(-327, Math.min(327, h.z - m.pos.z)) * 100));
  });
  return buf;
}

export function decodeMonsters(b: ArrayBuffer): { meter: number; blackout: number; list: Monster[] } {
  const d = new DataView(b), n = d.getUint8(8), list: Monster[] = [];
  for (let i = 0; i < n; i++) {
    const o = HEAD + i * MB;
    const pos = new THREE.Vector3(d.getFloat32(o + 4), d.getFloat32(o + 8), d.getFloat32(o + 12));
    const heard = d.getUint8(o + 3) ? pos.clone().add(new THREE.Vector3(d.getFloat32(o + 20), d.getInt16(o + 24) / 100, d.getInt16(o + 26) / 100)) : null;
    list.push({ id: d.getUint8(o), kind: KINDS[d.getUint8(o + 1)], state: STATES[d.getUint8(o + 2)], pos, vel: new THREE.Vector3(), yaw: d.getFloat32(o + 16), wp: 0, stunT: 0, hits: [], immuneT: 0, target: '', heard, lostT: 0 });
  }
  return { meter: d.getFloat32(0), blackout: d.getFloat32(4), list };
}
