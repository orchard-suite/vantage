/**
 * A person's day over HTTP (VAN-3157, VAN-5052): the folded day Today
 * draws, from the hub's copy of what the caller's own tools read
 * (VAN-3192), and one meeting's transcript for its reader, read live and
 * kept nowhere; the text space answers the same day at `day`.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { badRequest } from '../http.ts';
import { dayLook, dayModel } from '../day/model.ts';
import { readTranscript, transcriptFile, transcriptName } from '../day/transcript.ts';
import { readSaid } from '../day/said.ts';
import { photoIds, photosOf } from '../day/photos.ts';
import { callCard, callMine } from '../day/calls/card.ts';
import { candidates, findCustomers, nameCaller } from '../day/calls/name.ts';
import { lastSitting } from '../day/last-sitting.ts';
import { findProof } from '../tracking/message-find.ts';

const WhoSchema = z.object({ key: z.string().min(1), customer: z.string().min(1).optional(), contact: z.string().min(1).optional(), none: z.literal(true).optional() }).strict();

export function dayRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/day', summary: "The caller's day folded into chapters (VAN-5052), as their picks for each lane show it (day.lanes): mail and Teams in and out, meetings and calls with their transcripts, and items closed (VAN-3157); the mail and meetings come from the hub's copy of what the caller's own tools read (VAN-3192), and a day with no copy yet is read live as them and kept. day is YYYY-MM-DD, today by default; sources=own answers the hub's own rows at once, before the tools are read", tag: 'day', query: ['day', 'sources'], auth: 'user', responses: { '200': '{ day, label, today, prev, next?, zone, at, own, fold: { chapters, beside, counts, justEnded? }, gaps: [{ source, gap, signIn? }], sees: the activity kinds a connected source fills, lanes: what the caller picked for each lane, slim: the lanes they keep folded to one line (day.slim), hidden: { bots: [{ where, n }], alerts } }', '400': 'a day that does not read' } });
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

  const keyOf = (key: string | undefined): string => {
    if (!key) throw badRequest('key names the call, as the day hands it out');
    return key;
  };

  reg.add({ method: 'get', path: '/day/call', summary: "One call to a queue, for its card: who called, what the catalog knows of them, and who talked with them last, read as the caller when the card opens and kept nowhere. key is the call's, as the day hands it out", tag: 'day', query: ['key'], auth: 'user', responses: { '200': '{ key, title, contact?, number?, noun, href?, customer?, facts: [{ label, icon, bad, text?, at?, n?, href? }], last?: { at, by, minutes? }, before?: { n, at } }', '403': 'a call the caller may not see', '404': 'no such call, or a hub that reads none' } });
  app.get('/day/call', async (c) => c.json(await callCard(ctx, principal(c), keyOf(c.req.query('key'))), 200, { 'cache-control': 'no-store' }));

  reg.add({ method: 'get', path: '/day/call/mine', summary: "What the caller's own mail and calendar say of who rang, read live as them and kept nowhere: a mail of theirs not answered yet and the next meeting with them. A part they cannot read is left out", tag: 'day', query: ['key'], auth: 'user', responses: { '200': '{ wrote?: { at, title, href? }, meets?: { at, title, href? } }', '404': 'no such call, or a hub that reads none' } });
  app.get('/day/call/mine', async (c) => c.json(await callMine(ctx, principal(c), keyOf(c.req.query('key'))), 200, { 'cache-control': 'no-store' }));

  reg.add({ method: 'get', path: '/day/call/who', summary: 'Who an unnamed call may be from: the customers whose people hold its number or that share it, the likeliest first; with q, the customers whose name holds those words', tag: 'day', query: ['key', 'q'], auth: 'user', responses: { '200': '{ noun, candidates: [{ key, title, why?, contact? }] }', '404': 'no such call, or a hub that reads none' } });
  app.get('/day/call/who', async (c) => {
    const key = keyOf(c.req.query('key'));
    const q = c.req.query('q');
    return c.json(q === undefined ? await candidates(ctx, principal(c), key) : { candidates: await findCustomers(ctx, principal(c), q) }, 200, { 'cache-control': 'no-store' });
  });

  reg.add({ method: 'post', path: '/day/call/who', summary: "Say who called: the customer, and the contact of theirs when it is known, or that it was none. Runs the catalog's own action in the caller's name, so the catalog says who may, and the number's other calls take the name too", tag: 'day', auth: 'user', body: { key: "the call's", customer: 'the key of who called', contact: 'the key of their contact, when known', none: 'true: it was none' }, responses: { '200': '{ state, message, link? }', '403': 'the catalog does not let the caller name one', '409': 'the action did not go through' } });
  app.post('/day/call/who', async (c) => c.json(await nameCaller(ctx, principal(c), WhoSchema.parse(await c.req.json()))));

  reg.add({ method: 'get', path: '/day/last', summary: "The last time a repeating meeting met before this one: when, and its transcript when Teams kept one, read live as the caller and kept nowhere. series is the meeting's, as the day hands it out, and before the instant it starts", tag: 'day', query: ['series', 'before'], auth: 'user', responses: { '200': '{ last?: { at, title, href?, transcriptRef? } }', '400': 'no series, or a before that does not read', '403': 'not signed in for your tools' } });
  app.get('/day/last', async (c) => {
    const series = c.req.query('series');
    const before = c.req.query('before');
    if (!series || !before || Number.isNaN(Date.parse(before))) throw badRequest('series and before name the meeting, as the day hands it out');
    return c.json(await lastSitting(ctx, principal(c), series, before), 200, { 'cache-control': 'no-store' });
  });

  reg.add({ method: 'get', path: '/day/proof', summary: "Find proof for an item in the caller's own mail and Teams (VAN-3207): the messages since it was filed, sent and received, ranked by the people and words it names, read live as the caller and kept nowhere. Only the person the item is owed by asks. Name one as proof with a proof link to its target", tag: 'day', query: ['item'], auth: 'user', responses: { '200': '{ candidates: [{ target, at, dir: out or in, title, who, href?, preview }], gap? }', '400': 'no item, or not the person it is owed by' } });
  app.get('/day/proof', async (c) => {
    const item = c.req.query('item');
    if (!item) throw badRequest('item names the item to find proof for');
    return c.json(await findProof(ctx, principal(c), item), 200, { 'cache-control': 'no-store' });
  });

  return app;
}
