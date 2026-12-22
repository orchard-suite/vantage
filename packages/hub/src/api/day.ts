/**
 * A person's day over HTTP (VAN-3157, VAN-5052): the folded day Today
 * draws, from the hub's copy of what the caller's own tools read
 * (VAN-3192), and one meeting's transcript for its reader, read live and
 * kept nowhere; the text space answers the same day at `day`.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { badRequest } from '../http.ts';
import { dayLook, dayModel } from '../day/model.ts';
import { readTranscript, transcriptFile, transcriptName } from '../day/transcript.ts';
import { readSaid } from '../day/said.ts';
import { photoIds, photosOf } from '../day/photos.ts';
import { findProof } from '../tracking/message-find.ts';

export function dayRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/day', summary: "The caller's day folded into chapters (VAN-5052), as their picks for each lane show it (day.lanes): mail and Teams in and out, meetings and calls with their transcripts, and items closed (VAN-3157); the mail and meetings come from the hub's copy of what the caller's own tools read (VAN-3192), and a day with no copy yet is read live as them and kept. day is YYYY-MM-DD, today by default; sources=own answers the hub's own rows at once, before the tools are read", tag: 'day', query: ['day', 'sources'], auth: 'user', responses: { '200': '{ day, label, today, prev, next?, zone, at, own, fold: { chapters, beside, counts, justEnded? }, gaps: [{ source, gap, signIn? }], sees: the activity kinds a connected source fills, lanes: what the caller picked for each lane, hidden: { bots: [{ where, n }], alerts } }', '400': 'a day that does not read' } });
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

  reg.add({ method: 'get', path: '/day/said', summary: "One Teams chat's words for its card, read live as the caller and kept nowhere (VAN-3157 point 2): conv is the conversation the day hands out, from and to the instants of its first and last message; bots=1 keeps the messages no person wrote", tag: 'day', query: ['conv', 'from', 'to', 'bots'], auth: 'user', responses: { '200': '{ lines: [{ at, who, me, bot, text }] }', '400': 'no conversation, or from or to that do not read', '403': 'not signed in for your tools', '404': 'gone from Teams', '409': 'no tools of yours read Teams' } });
  app.get('/day/said', async (c) => {
    const conv = c.req.query('conv');
    const from = c.req.query('from');
    const to = c.req.query('to');
    if (!conv || !from || !to) throw badRequest('conv, from, and to name the chat, as the day hands it out');
    return c.json(await readSaid(ctx, principal(c), conv, from, to, c.req.query('bots') === '1'), 200, { 'cache-control': 'no-store' });
  });

  reg.add({ method: 'get', path: '/day/photos', summary: "Colleagues' photos for the day's mail, from the hub's copy of the caller's day, any it lacks read live as the caller and kept (VAN-3192): ids are the photo ids the day hands out, comma separated, at most 40", tag: 'day', query: ['ids'], auth: 'user', responses: { '200': '{ photos: { <id>: data URL or null } }', '400': 'no ids, too many, or one the day does not hand out', '403': 'not signed in for your tools', '409': 'no tools of yours read the directory' } });
  app.get('/day/photos', async (c) => {
    const photos = await photosOf(ctx, principal(c), photoIds(c.req.query('ids')));
    return c.json({ photos }, 200, { 'cache-control': 'private, max-age=86400' });
  });

  reg.add({ method: 'get', path: '/day/proof', summary: "Find proof for an item in the caller's own mail and Teams (VAN-3207): the messages since it was filed, sent and received, ranked by the people and words it names, read live as the caller and kept nowhere. Only the person the item is owed by asks. Name one as proof with a proof link to its target", tag: 'day', query: ['item'], auth: 'user', responses: { '200': '{ candidates: [{ target, at, dir: out or in, title, who, href?, preview }], gap? }', '400': 'no item, or not the person it is owed by' } });
  app.get('/day/proof', async (c) => {
    const item = c.req.query('item');
    if (!item) throw badRequest('item names the item to find proof for');
    return c.json(await findProof(ctx, principal(c), item), 200, { 'cache-control': 'no-store' });
  });

  return app;
}
