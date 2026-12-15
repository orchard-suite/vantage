import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { authenticate } from './authenticate.ts';
import { newSession } from './session.ts';

describe('front door sign-in', () => {
  test('a new group is seen at once, even within the cache window', async () => {
    const { ctx } = await bare();
    const req = (groups: string) => new Request('http://hub.test/', { headers: { 'x-forwarded-user': 'grace@example.com', 'x-forwarded-groups': groups } });
    const first = await authenticate(ctx.db, ctx.config, ctx.log, req('Readers'), 'browser');
    expect(first.principal?.teamIds.length).toBe(1);
    const moved = await authenticate(ctx.db, ctx.config, ctx.log, req('Readers,Authors'), 'browser');
    expect(moved.principal?.userId).toBe(first.principal!.userId);
    expect(moved.principal?.teamIds.length).toBe(2);
  });
});

describe("a pane's session (VAN-5030 point 3)", () => {
  test('signs the person in as their own browser session, and a session that does not open signs in no one, whatever else the request carries', async () => {
    const { ctx } = await bare();
    const front = new Request('http://hub.test/', { headers: { 'x-forwarded-user': 'ada@example.com' } });
    const person = (await authenticate(ctx.db, ctx.config, ctx.log, front, 'browser')).principal!;
    const { sealed, csrf } = await newSession(ctx.config.SESSION_SECRET, person.userId);

    const pane = await authenticate(ctx.db, ctx.config, ctx.log, new Request('http://hub.test/api/v1/sprout', { headers: { authorization: `Session ${sealed}` } }), 'api');
    expect(pane.principal?.userId).toBe(person.userId);
    expect(pane.principal?.via).toBe('session');
    expect(pane.csrf).toBe(csrf);

    const forged = new Request('http://hub.test/api/v1/sprout', { headers: { authorization: 'Session not-a-session', 'x-forwarded-user': 'ada@example.com' } });
    expect((await authenticate(ctx.db, ctx.config, ctx.log, forged, 'api')).principal).toBeUndefined();
  });
});
