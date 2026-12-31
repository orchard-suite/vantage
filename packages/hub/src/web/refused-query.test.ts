/** A refused request logs what it asked for, so a failed read names its address; a value that may open something never reaches the log. */
import { describe, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { createLogger } from '../log.ts';
import { badRequest } from '../http.ts';
import { errorHandler, refusedQuery } from './middleware.ts';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';

describe('a refused request', () => {
  test('logs its path and query, with secrets redacted', async () => {
    const lines: Record<string, unknown>[] = [];
    const ctx = { log: createLogger('info', { write: (l) => void lines.push(JSON.parse(l) as Record<string, unknown>) }) } as Pick<AppContext, 'log'> as AppContext;
    const app = new Hono<HubEnv>();
    app.onError(errorHandler(ctx));
    app.get('/api/v1/text/read', () => {
      throw badRequest('bob/notes/x is not an address');
    });
    const r = await app.request('/api/v1/text/read?address=bob%2Fnotes%2Fx&token=abc123', { headers: { accept: 'application/json' } });
    expect(r.status).toBe(400);
    expect(lines[0]).toMatchObject({ msg: 'request.error', status: 400, path: '/api/v1/text/read', query: { address: 'bob/notes/x', token: '[redacted]' } });
    expect(JSON.stringify(lines)).not.toContain('abc123');
  });

  test('a request with no query logs none', () => {
    expect(refusedQuery('http://hub.example/api/v1/feed')).toBeUndefined();
    expect(refusedQuery('http://hub.example/x?seal=s&code=c&kind=FUP&keys=VAN-12&api_token=t&q=pay+rise')).toEqual({ q: '[redacted]', seal: '[redacted]', code: '[redacted]', kind: 'FUP', keys: 'VAN-12', api_token: '[redacted]' });
  });
});
