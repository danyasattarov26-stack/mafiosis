import { test, expect } from 'vitest';
import { roomName, pickHost, pickPublic, MAX_PLAYERS } from './room';

test('pickHost chooses the oldest since, ties by id, then the next oldest', () => {
  const peers = [{ id: 'c', since: 30 }, { id: 'b', since: 10 }, { id: 'a', since: 10 }, { id: 'd', since: 5 }];
  expect(pickHost(peers)).toBe('d');
  const rest = peers.filter(p => p.id !== 'd');
  expect(pickHost(rest)).toBe('a');
});

test('pickPublic skips full rooms and opens a new one when all are full', () => {
  expect(pickPublic(new Map())).toBe(1);
  expect(pickPublic(new Map([[1, MAX_PLAYERS], [2, 4]]))).toBe(2);
  expect(pickPublic(new Map([[1, 10], [2, 10]]))).toBe(3);
  expect(pickPublic(new Map([[1, 10], [3, 2]]))).toBe(3);
});

test('room names: public and private codes', () => {
  expect(roomName('public', 3)).toBe('ape-pub-3');
  expect(roomName('private', 'ab12')).toBe('ape-priv-AB12');
  expect(() => roomName('private', 'ABCDEFGHI')).toThrow();
  expect(() => roomName('private', 'AB-1')).toThrow();
  expect(() => roomName('private', '')).toThrow();
});
