import { describe, it, test, expect } from 'vitest';
import { Terminal, KEYS, keysFor } from './terminal';

const typeAll = (t: Terminal, keys: string[]) => keys.map(k => t.press(k)).filter(Boolean).pop() || null;
const status = { room: 'PUBLIC 1', players: ['ME', 'KONG', 'BOB'], muted: new Set(['KONG']), signedIn: null };

describe('terminal', () => {
  it('has every key', () => {
    for (const k of ['A', 'Z', '0', '9', 'DEL', 'ENTER', 'ROOM', 'NAME', 'MIC', 'COMFORT', 'LEAVE', 'SIGN IN']) expect(KEYS).toContain(k);
  });
  it('joins a room code', () => {
    const t = new Terminal();
    expect(typeAll(t, ['ROOM', 'A', 'B', '1', '2', 'ENTER'])).toEqual({ k: 'join', code: 'AB12' });
  });
  it('caps codes at 8 and deletes', () => {
    const t = new Terminal();
    typeAll(t, ['ROOM', ...'ABCDEFGHI'.split('')]);
    expect(t.text).toBe('ABCDEFGH');
    t.press('DEL');
    expect(t.text).toBe('ABCDEFG');
  });
  it('ignores ENTER with no text', () => {
    const t = new Terminal();
    t.press('ROOM');
    expect(t.press('ENTER')).toBeNull();
  });
  it('leaves', () => { expect(new Terminal().press('LEAVE')).toEqual({ k: 'leave' }); });
  it('sets a name of at most 12', () => {
    const t = new Terminal();
    expect(typeAll(t, ['NAME', ...'ABCDEFGHIJKLMNOP'.split(''), 'ENTER'])).toEqual({ k: 'name', name: 'ABCDEFGHIJKL' });
  });
  it('cycles the mic', () => {
    const t = new Terminal();
    expect(t.press('MIC')).toEqual({ k: 'mic', mode: 'off' });
    expect(t.press('MIC')).toEqual({ k: 'mic', mode: 'ptt' });
    expect(t.press('MIC')).toEqual({ k: 'mic', mode: 'on' });
  });
  it('toggles comfort', () => {
    const t = new Terminal();
    expect(t.press('COMFORT')).toEqual({ k: 'comfort', on: false });
    expect(t.press('COMFORT')).toEqual({ k: 'comfort', on: true });
  });
  it('signs in with a hidden password', () => {
    const t = new Terminal();
    t.press('SIGN IN');
    typeAll(t, ['K', 'O', 'N', 'G']);
    expect(t.press('ENTER')).toBeNull();
    typeAll(t, ['P', 'W', '1']);
    expect(t.screen(status).join('\n')).toContain('•••');
    expect(t.screen(status).join('\n')).not.toContain('PW1');
    expect(t.press('ENTER')).toEqual({ k: 'signin', name: 'KONG', password: 'PW1' });
  });
  it('shows the room, players and muted marks', () => {
    const s = new Terminal().screen(status);
    expect(s.length).toBeLessThanOrEqual(12);
    const all = s.join('\n');
    expect(all).toContain('PUBLIC 1');
    expect(all).toContain('BOB');
    expect(s.find(l => l.includes('KONG'))).toMatch(/MUTED/);
  });
});

test('the city computer has a HORROR key that asks to go to Lights Out', () => {
  const t = new Terminal();
  expect(keysFor('city')).toContain('HORROR');
  expect(t.press('HORROR')).toEqual({ k: 'horror' });
});

test('the hub computer picks unlocked levels only, and START, CITY and SCARY act', () => {
  const t = new Terminal('hub');
  for (const k of ['ROOM', 'MIC', 'SCARY', 'CITY', 'START', 'L1', 'L2', 'L3', 'L4']) expect(keysFor('hub')).toContain(k);
  expect(keysFor('hub')).not.toContain('HORROR');
  t.cleared = [];
  expect(t.press('L2')).toBeNull();
  expect(t.note).toMatch(/LOCKED/);
  expect(t.level).toBe(1);
  t.cleared = [1];
  expect(t.press('L2')).toEqual({ k: 'level', n: 2 });
  expect(t.level).toBe(2);
  expect(t.press('START')).toEqual({ k: 'start' });
  expect(t.press('CITY')).toEqual({ k: 'city' });
  expect(t.press('SCARY')).toEqual({ k: 'scary', less: true });
  expect(t.press('SCARY')).toEqual({ k: 'scary', less: false });
  for (const c of 'AB1') t.press(c);
  expect(t.press('ENTER')).toEqual({ k: 'join', code: 'AB1' });
});

test('city-only keys do nothing on the hub computer', () => {
  const t = new Terminal('hub');
  expect(t.press('COMFORT')).toBeNull();
  expect(t.press('HORROR')).toBeNull();
});
