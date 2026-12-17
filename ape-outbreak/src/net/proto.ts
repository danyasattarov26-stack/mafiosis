import * as THREE from 'three';
import { ZLIST, Zombie, ZType } from '../sim/zombies';

export type V3 = [number, number, number];
export interface PlayerMsg { head: V3; q: [number, number, number, number]; l: V3; r: V3; inf: boolean }

const cm = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v * 100)));
const qn = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v * 32767)));

/** the x origins of the city and the horror areas; centimetres only reach ±327 m, so x is sent from the nearest one */
export const ORIGINS = [0, 1000, 1400, 1800, 2400, 3200];
const origin = (x: number) => ORIGINS.reduce((b, o, i) => (Math.abs(x - o) < Math.abs(x - ORIGINS[b]) ? i : b), 0);

/** 28 bytes: head, rotation, hands in centimetres (x from an area origin); flags: infected, origin */
export function encodePlayer(m: PlayerMsg): ArrayBuffer {
  const a = new Int16Array(14);
  const oi = origin(m.head[0]), ox = ORIGINS[oi];
  const rel = (v: V3) => [cm(v[0] - ox), cm(v[1]), cm(v[2])];
  a.set(rel(m.head), 0);
  a.set(m.q.map(qn), 3);
  a.set(rel(m.l), 7);
  a.set(rel(m.r), 10);
  a[13] = (m.inf ? 1 : 0) | (oi << 1);
  return a.buffer;
}

export function decodePlayer(b: ArrayBuffer): PlayerMsg {
  const a = new Int16Array(b);
  const ox = ORIGINS[(a[13] >> 1) & 7] || 0;
  const v = (i: number): V3 => [a[i] / 100 + ox, a[i + 1] / 100, a[i + 2] / 100];
  return { head: v(0), q: [a[3] / 32767, a[4] / 32767, a[5] / 32767, a[6] / 32767], l: v(7), r: v(10), inf: (a[13] & 1) === 1 };
}

const ZB = 20;
/** header (zombie count, pending count), 20 bytes a zombie, then one byte per pending type */
export function encodeZombies(z: Zombie[], pending: ZType[] = []): ArrayBuffer {
  const np = Math.min(pending.length, 65535);
  const buf = new ArrayBuffer(4 + z.length * ZB + np);
  const d = new DataView(buf);
  d.setUint16(0, z.length); d.setUint16(2, np);
  z.forEach((q, i) => {
    const o = 4 + i * ZB;
    d.setUint32(o, q.id);
    d.setUint8(o + 4, ZLIST.indexOf(q.type));
    d.setUint8(o + 5, Math.max(0, Math.min(255, q.hp)));
    d.setInt16(o + 6, cm(q.pos.x)); d.setInt16(o + 8, cm(q.pos.y)); d.setInt16(o + 10, cm(q.pos.z));
    d.setInt16(o + 12, cm(q.vel.x)); d.setInt16(o + 14, cm(q.vel.y)); d.setInt16(o + 16, cm(q.vel.z));
    d.setInt16(o + 18, Math.round((Math.atan2(Math.sin(q.yaw), Math.cos(q.yaw)) / Math.PI) * 32767));
  });
  for (let i = 0; i < np; i++) d.setUint8(4 + z.length * ZB + i, ZLIST.indexOf(pending[i]));
  return buf;
}

export function decodeZombies(b: ArrayBuffer): Zombie[] {
  const d = new DataView(b);
  const n = d.getUint16(0);
  const out: Zombie[] = [];
  for (let i = 0; i < n; i++) {
    const o = 4 + i * ZB;
    out.push({
      id: d.getUint32(o), type: ZLIST[d.getUint8(o + 4)] || 'shambler', hp: d.getUint8(o + 5),
      pos: new THREE.Vector3(d.getInt16(o + 6) / 100, d.getInt16(o + 8) / 100, d.getInt16(o + 10) / 100),
      vel: new THREE.Vector3(d.getInt16(o + 12) / 100, d.getInt16(o + 14) / 100, d.getInt16(o + 16) / 100),
      yaw: (d.getInt16(o + 18) / 32767) * Math.PI,
    });
  }
  return out;
}

export function decodePending(b: ArrayBuffer): ZType[] {
  const d = new DataView(b);
  const n = d.getUint16(0), np = d.getUint16(2);
  const out: ZType[] = [];
  for (let i = 0; i < np; i++) out.push(ZLIST[d.getUint8(4 + n * ZB + i)] || 'shambler');
  return out;
}
