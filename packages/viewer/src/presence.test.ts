import { expect, test } from 'bun:test';
import { MIN_GAP_MS, PEER_TTL_MS, Presence, Roster, newSession, type InBeat, type OutBeat } from './presence.ts';
import type { Seat } from './seat.ts';

const beat = (session: string, extra: Partial<InBeat> = {}): InBeat => ({ session, event: 'beat', name: session.toUpperCase(), guest: false, ...extra });

test('the roster hears joins, moves, and leaves, never itself, drops the silent, and counts who follows this tab', () => {
  let t = 0;
  const r = new Roster('me', () => t);
  expect(r.hear(beat('me'))).toBe('self');
  expect(r.hear(beat('ana', { event: 'join', view: 'orders' }))).toBe('joined');
  expect(r.hear(beat('ana', { view: 'billing' }))).toBe('moved');
  expect(r.get('ana')?.seat).toEqual({ view: 'billing' });
  t = 10_000;
  r.hear(beat('bo', { presenting: true, following: 'me' }));
  // Presenters first, then by name.
  expect(r.list().map((p) => p.session)).toEqual(['bo', 'ana']);
  expect(r.followers()).toBe(1);
  r.hear(beat('bo', { event: 'unfollow', following: 'me' }));
  expect(r.followers()).toBe(0);
  t = PEER_TTL_MS + 1;
  expect(r.sweep()).toEqual(['ana']);
  expect(r.hear(beat('bo', { event: 'leave' }))).toBe('left');
  expect(r.list()).toEqual([]);
  expect(newSession()).toMatch(/^[A-Za-z0-9_-]{8,40}$/);
});

test('a new place goes out at once, a camera alone waits unless someone follows, and leaving posts one final beat', () => {
  let t = 1_000;
  const seat = { current: { view: 'orders', cam: { x: 0, y: 0, w: 100, h: 100 } } as Seat };
  const sent: OutBeat[] = [];
  const p = new Presence('me', { seat: () => seat.current, post: (b) => sent.push(b), changed: () => undefined }, () => t);
  p.start();
  p.stop();
  expect(sent.map((b) => b.event)).toEqual(['join']);
  t += MIN_GAP_MS;
  seat.current = { ...seat.current, cam: { x: 5, y: 0, w: 100, h: 100 } };
  p.moved();
  expect(sent).toHaveLength(1);
  seat.current = { ...seat.current, view: 'billing' };
  p.moved();
  expect(sent.at(-1)).toMatchObject({ event: 'beat', view: 'billing' });
  // A follower arrives: it gets a beat now, and then every camera move goes out.
  p.hear(beat('ana', { following: 'me' }));
  expect(sent).toHaveLength(3);
  t += MIN_GAP_MS;
  seat.current = { ...seat.current, cam: { x: 9, y: 0, w: 100, h: 100 } };
  p.moved();
  expect(sent.at(-1)?.cam).toEqual({ x: 9, y: 0, w: 100, h: 100 });
  p.follow('ana');
  expect([sent.at(-1), p.leader]).toMatchObject([{ event: 'follow', following: 'ana' }, 'ana']);
  p.follow(undefined);
  expect(sent.at(-1)).toMatchObject({ event: 'unfollow', following: 'ana' });
  p.leave();
  p.leave();
  expect(sent.filter((b) => b.event === 'leave')).toHaveLength(1);
});
