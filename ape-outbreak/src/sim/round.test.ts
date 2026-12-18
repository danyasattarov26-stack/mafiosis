import { test, expect } from 'vitest';
import { Round, OVER_S } from './round';
import { BREAK_S } from './zombies';

test('a new round is a break at wave 1, then the wave starts after 8 s', () => {
  const r = new Round();
  r.addPlayer('a');
  expect(r.phase).toBe('break');
  expect(r.wave).toBe(1);
  let ev: any[] = [];
  for (let i = 0; i < BREAK_S * 10 - 1; i++) ev.push(...r.step(0.1, 0, 0));
  expect(r.phase).toBe('break');
  ev.push(...r.step(0.2, 0, 0));
  expect(r.phase).toBe('wave');
  expect(ev).toContainEqual({ k: 'waveStart', wave: 1 });
});

test('clearing every zombie clears the wave, then a break, then wave 2', () => {
  const r = new Round();
  r.addPlayer('a');
  r.step(BREAK_S + 0.1, 0, 0);
  const ev = [...r.step(0.5, 5, 2), ...r.step(1, 0, 0)];
  expect(ev).toContainEqual({ k: 'waveClear', wave: 1 });
  expect(r.phase).toBe('break');
  const ev2 = r.step(BREAK_S + 0.1, 0, 0);
  expect(ev2).toContainEqual({ k: 'waveStart', wave: 2 });
});

test('infecting the only survivor ends the round with the wave and the last survivor', () => {
  const r = new Round();
  r.addPlayer('a');
  r.step(BREAK_S + 0.1, 0, 0);
  expect(r.infect('a')).toEqual({ k: 'infected', id: 'a' });
  expect(r.infect('a')).toBeNull();
  const ev = r.step(0.1, 3, 0);
  expect(ev).toContainEqual({ k: 'over', wave: 1, last: 'a' });
  expect(r.phase).toBe('over');
});

test('after OVER_S everyone is a survivor again at wave 1', () => {
  const r = new Round();
  r.addPlayer('a'); r.addPlayer('b');
  r.step(BREAK_S + 0.1, 0, 0);
  r.step(1.5, 0, 0); // wave 1 cleared
  r.step(BREAK_S + 0.1, 0, 0); // wave 2
  r.infect('a'); r.infect('b');
  r.step(0.1, 1, 0);
  const ev = r.step(OVER_S + 0.1, 0, 0);
  expect(ev).toContainEqual({ k: 'reset' });
  expect(r.wave).toBe(1);
  expect(r.phase).toBe('break');
  expect(r.survivors().sort()).toEqual(['a', 'b']);
});

test('a player who joins mid-wave starts infected', () => {
  const r = new Round();
  r.addPlayer('a');
  r.addPlayer('early');
  expect(r.players.get('early')!.infected).toBe(false);
  r.step(BREAK_S + 0.1, 0, 0);
  r.addPlayer('late');
  expect(r.players.get('late')!.infected).toBe(true);
});

test('removing the last survivor ends the round', () => {
  const r = new Round();
  r.addPlayer('a'); r.addPlayer('b');
  r.step(BREAK_S + 0.1, 0, 0);
  r.infect('a');
  r.removePlayer('b');
  const ev = r.step(0.1, 2, 0);
  expect(ev.some(e => e.k === 'over')).toBe(true);
});

test('Round.from(state()) round-trips', () => {
  const r = new Round();
  r.addPlayer('a'); r.addPlayer('b'); r.addPlayer('c');
  r.step(BREAK_S + 0.1, 0, 0);
  r.step(0.7, 4, 0);
  r.infect('b');
  const s = r.state();
  const r2 = Round.from(s);
  expect(r2.state()).toEqual(s);
  r2.addPlayer('a');
  r2.addPlayer('b');
  expect(r2.players.get('b')!.infected).toBe(true);
  expect(r2.players.get('a')!.infected).toBe(false);
});
