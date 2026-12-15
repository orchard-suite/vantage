import { expect, test } from 'bun:test';
import type { FetchLike } from '../../connector.ts';
import { runConnector } from '../../run.ts';
import { fixtureContext } from '../../testing.ts';
import { youtrackConnector, YoutrackConfigSchema } from './youtrack.ts';

const recorded = (await Bun.file(`${import.meta.dir}/fixtures/tickets.json`).json()) as Record<string, unknown>;

function instance() {
  const calls: { url: string; authorization: string | undefined }[] = [];
  const fetch: FetchLike = async (input, init) => {
    const u = new URL(String(input));
    calls.push({ url: u.toString(), authorization: (init?.headers as Record<string, string>)['authorization'] });
    const hit = recorded[decodeURIComponent(u.pathname.split('/').pop()!)];
    return hit ? Response.json(hit) : Response.json({ error: 'Not Found' }, { status: 404 });
  };
  return { fetch, calls };
}

test('the YouTrack connector reads only the tickets the hub names, one it cannot see as unreadable, never closed', async () => {
  // reads only the tickets the hub names, reports each one still open with the fact ticket, and one it cannot see as unreadable, never closed
  {
    const yt = instance();
    const config = youtrackConnector.readTickets!(YoutrackConfigSchema.parse({ url: 'https://tracker.example.com/', token: 'YT_TOKEN' }), ['CMT-7', 'CMT-9', 'CMT-404']);
    const ctx = fixtureContext(config, yt.fetch, { YT_TOKEN: 'test-token' });
    const { batch } = await runConnector(youtrackConnector, ctx, 'youtrack');
    expect(yt.calls.map((c) => new URL(c.url).pathname)).toEqual(['/api/issues/CMT-7', '/api/issues/CMT-9', '/api/issues/CMT-404']);
    expect(yt.calls.every((c) => c.authorization === 'Bearer test-token')).toBe(true);
    expect(batch.partial).toBeUndefined();
    expect(batch.items).toEqual([
      { id: 'CMT-7', kind: 'issue', title: 'CMT-7 Card vault keys', url: 'https://tracker.example.com/issue/CMT-7', status: 'In Progress', updated: '2026-02-01T00:00:00.000Z', target: { fact: 'ticket', value: 'CMT-7' } },
      { id: 'CMT-404', kind: 'issue', title: 'CMT-404 cannot be read', url: 'https://tracker.example.com/issue/CMT-404', status: 'unreadable: 404', target: { fact: 'ticket-unreadable', value: 'CMT-404' } },
    ]);
    expect(ctx.log.records.find((r) => r.message === 'youtrack cannot read ticket')?.fields).toEqual({ ticket: 'CMT-404', status: 404 });
    expect(ctx.log.records.find((r) => r.message === 'youtrack tickets read')?.fields).toEqual({ tickets: 3, open: 1, closed: 1, unreadable: 1 });
  }
  // with no ticket named it reads nothing
  {
    const yt = instance();
    const { batch } = await runConnector(youtrackConnector, fixtureContext(YoutrackConfigSchema.parse({ url: 'https://tracker.example.com', token: 'YT_TOKEN' }), yt.fetch, { YT_TOKEN: 't' }), 'youtrack');
    expect(yt.calls).toEqual([]);
    expect(batch.items ?? []).toEqual([]);
  }
});

