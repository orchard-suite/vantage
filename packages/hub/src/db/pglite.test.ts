/** An in-memory Postgres that cannot start says what the process holds, so a run tells a full process from a broken test. */
import { describe, expect, test } from 'bun:test';
import { connectPglite, outOfRoom } from './pglite.ts';

describe('an in-memory Postgres that cannot start', () => {
  test('out of memory names what the process has started, closed, and freed', () => {
    const named = outOfRoom(new RangeError('Out of memory'), { started: 140, closed: 135, freed: 20 });
    expect(named).toBeInstanceOf(Error);
    expect(String(named)).toContain('RangeError: Out of memory');
    expect(String(named)).toContain('started 140 in-memory databases, closed 135, and the collector has freed 20');
    expect(String(outOfRoom(new Error('RuntimeError: Aborted(). Build with -sASSERTIONS for more info.'), { started: 120, closed: 0, freed: 0 }))).toContain('started 120 in-memory databases, closed 0');
    expect((named as Error).cause).toBeInstanceOf(RangeError);
  });

  test('any other error passes through as it was', () => {
    const e = new Error('relation "x" does not exist');
    expect(outOfRoom(e)).toBe(e);
  });

  test('a database counts as started, and as closed when it closes', async () => {
    const db = connectPglite();
    await db.query('select 1');
    await db.close();
    const named = String(outOfRoom(new RangeError('Out of memory')));
    expect(named).toMatch(/started [1-9]\d* in-memory databases, closed [1-9]\d*/);
  });
});
