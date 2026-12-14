/**
 * A person's day over HTTP (VAN-3157, VAN-5052): the folded day Today
 * draws, and one meeting's transcript for its reader. Both read live as
 * the caller through their own tools at the gate, and keep nothing; the
 * text space answers the same day at `day`.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { badRequest } from '../http.ts';
import { dayLook, dayModel } from '../day/model.ts';
import { readTranscript, transcriptFile, transcriptName } from '../day/transcript.ts';

export function dayRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/day', summary: "The caller's day folded into chapters (VAN-5052): mail in and out, meetings and calls with their transcripts, and items closed, read live as them (VAN-3157). day is YYYY-MM-DD, today by default; sources=own answers the hub's own rows at once, before the tools are read", tag: 'day', query: ['day', 'sources'], auth: 'user', responses: { '200': '{ day, label, today, prev, next?, zone, at, own, fold: { chapters, counts, justEnded? }, gaps: [{ source, gap, signIn? }], sees: the activity kinds a connected source fills }', '400': 'a day that does not read' } });
  app.get('/day', async (c) => {
    const sources = c.req.query('sources');
    if (sources && sources !== 'own' && sources !== 'all') throw badRequest('sources is own or all');
    return c.json(await dayModel(ctx, principal(c), c.req.query('day') || undefined, sources === 'own'));
  });

  reg.add({ method: 'post', path: '/day/look', summary: 'Today is open: the page tells it each minute. Answers since, when the caller was last away from Today (half an hour untold), or null on their first look; it keeps only those two instants', tag: 'day', auth: 'user', responses: { '200': '{ since: ISO instant or null }' } });
  app.post('/day/look', async (c) => c.json(await dayLook(ctx, principal(c))));

  reg.add({ method: 'get', path: '/day/transcript', summary: "One meeting's transcript, read live as the caller (VAN-3157 point 8): ref is the transcriptRef the day hands out. Nothing of it is kept", tag: 'day', query: ['ref'], auth: 'user', responses: { '200': '{ lines: [{ at, who, text }], cut }', '403': 'not signed in for your tools', '404': 'gone from Teams', '409': 'no tools of yours read meetings' } });
  app.get('/day/transcript', async (c) => {
    const ref = c.req.query('ref');
    if (!ref) throw badRequest('ref names the transcript, as the day hands it out');
    return c.json(await readTranscript(ctx, principal(c), ref));
  });

  reg.add({ method: 'get', path: '/day/transcript/download', summary: "One meeting's transcript as a text file to keep (VAN-5056 point 4): read live as the caller, like the reader's, and kept nowhere by the hub. name is the meeting's title, for the file's name and its first line", tag: 'day', query: ['ref', 'name'], auth: 'user', responses: { '200': 'text/plain, as an attachment', '403': 'not signed in for your tools', '404': 'gone from Teams', '409': 'no tools of yours read meetings' } });
  app.get('/day/transcript/download', async (c) => {
    const ref = c.req.query('ref');
    if (!ref) throw badRequest('ref names the transcript, as the day hands it out');
    const title = c.req.query('name')?.trim() || 'Meeting';
    const file = transcriptName(title);
    return c.body(transcriptFile(await readTranscript(ctx, principal(c), ref), title), 200, {
      'content-type': 'text/plain; charset=utf-8',
      'content-disposition': `attachment; filename="${file.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, "'")}"; filename*=UTF-8''${encodeURIComponent(file)}`,
      'cache-control': 'no-store',
    });
  });

  return app;
}
