/**
 * What an admin does with what the Sprout section of Admin shows (VAN-5021
 * point 19): give a version to everyone or go back, act on a problem, keep
 * the questions asked each night, and answer people's notes.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { audit } from '../audit.ts';
import { conflict, notFound } from '../http.ts';
import { requireRoom } from '../roles.ts';
import { hitBy, tellEach } from '../sprout/admin/tell.ts';
import { sproutSettings } from '../sprout/settings.ts';
import { addCheck, askAgain, changeCheck, CheckSchema, dropCheck } from '../sprout/watch/checks.ts';
import { backFrom, sayState, sendToOwner, turnOff } from '../sprout/watch/problem-acts.ts';
import { problemOf } from '../sprout/watch/problems.ts';
import { noteDone } from '../sprout/watch/ratings.ts';
import { giveAgent, giveTrial, goBack, goBackRules, tryAgent, tryTools } from '../sprout/watch/trials-act.ts';
import { quietOnes } from '../web/sprout-console/adoption.ts';
import { undoChange } from '../web/sprout-console/changes.ts';
import { appTitles, people, peopleUse } from '../web/sprout-console/facts.ts';
import { problemName } from '../web/sprout-console/trouble.ts';
import { sproutHref } from '../web/sprout-paths.ts';
import { body, principal } from './common.ts';

const Read = z.object({ version: z.number().int().min(1), mark: z.string().min(1).max(200) });
const TrialBody = Read.extend({ kind: z.enum(['tools', 'agent']), name: z.string().min(1).max(200) }).strict();
const NoteBody = z.object({ to: z.union([z.literal('quiet'), z.string().regex(/^problem:.+$/)]), text: z.string().trim().min(1, 'Write what to tell them.').max(600) }).strict();

export function sproutWatchRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const acts = (c: Parameters<typeof principal>[0]) => requireRoom(principal(c), 'sprout', 'act');
  const doc = (method: 'post' | 'put' | 'delete', path: string, summary: string, o: { readonly params?: string[]; readonly body?: Record<string, string> } = {}): void => reg.add({ method, path: `/admin/sprout${path}`, summary, tag: 'admin', auth: 'admin', ...o });
  const OK = { ok: true } as const;
  const READ = { version: 'the version read', mark: 'its mark, as read' };

  doc('post', '/trials', "Try a waiting version of people's own tools, or of an agent, on the pilot", { body: { kind: 'tools or agent', name: 'its template', ...READ } });
  app.post('/admin/sprout/trials', async (c) => {
    const p = acts(c);
    const { kind, name, version, mark } = await body(c, TrialBody);
    await (kind === 'tools' ? tryTools : tryAgent)(ctx, p, name, { version, mark });
    return c.json(OK);
  });
  doc('post', '/trials/:id/give', 'Give the version on trial to everyone', { params: ['id'] });
  app.post('/admin/sprout/trials/:id/give', async (c) => {
    await giveTrial(ctx, acts(c), c.req.param('id'));
    return c.json(OK);
  });
  doc('post', '/trials/:id/back', 'End a trial, or go back from the last version everyone was given', { params: ['id'] });
  app.post('/admin/sprout/trials/:id/back', async (c) => {
    await goBack(ctx, acts(c), c.req.param('id'));
    return c.json(OK);
  });
  doc('post', '/agents/:name/give', 'Say yes to the waiting version of an agent, for everyone', { params: ['name'], body: READ });
  app.post('/admin/sprout/agents/:name/give', async (c) => {
    const p = acts(c);
    await giveAgent(ctx, p, c.req.param('name'), await body(c, Read.strict()));
    return c.json(OK);
  });
  doc('post', '/rules/back', "Go back to an earlier version of the organization's instructions", { body: { version: 'the version' } });
  app.post('/admin/sprout/rules/back', async (c) => {
    const p = acts(c);
    await goBackRules(ctx, p, (await body(c, z.object({ version: z.number().int().min(1) }).strict())).version);
    return c.json(OK);
  });
  doc('post', '/changes/:id/undo', "Put back what one change to Sprout's settings moved", { params: ['id'] });
  app.post('/admin/sprout/changes/:id/undo', async (c) => {
    await undoChange(ctx, acts(c), c.req.param('id'));
    return c.json(OK);
  });

  doc('post', '/problems/:id/back', 'Go back to the version an app worked with, for everyone', { params: ['id'] });
  app.post('/admin/sprout/problems/:id/back', async (c) => {
    await backFrom(ctx, acts(c), c.req.param('id'));
    return c.json(OK);
  });
  doc('post', '/problems/:id/off', 'Turn the app a problem is in off for everyone, for now', { params: ['id'] });
  app.post('/admin/sprout/problems/:id/off', async (c) => {
    await turnOff(ctx, acts(c), c.req.param('id'));
    return c.json(OK);
  });
  doc('post', '/problems/:id/state', 'Say that someone is on a problem, or that nobody is', { params: ['id'], body: { state: 'fixing or open' } });
  app.post('/admin/sprout/problems/:id/state', async (c) => {
    const p = acts(c);
    await sayState(ctx, p, c.req.param('id'), (await body(c, z.object({ state: z.enum(['open', 'fixing']) }).strict())).state);
    return c.json(OK);
  });
  doc('post', '/problems/:id/owner', "File a problem in a team's list of requests, with its numbers and nobody's name", { params: ['id'], body: { kind: "the list's own prefix" } });
  app.post('/admin/sprout/problems/:id/owner', async (c) => {
    const p = acts(c);
    const id = c.req.param('id');
    const [{ kind }, it, title] = await Promise.all([body(c, z.object({ kind: z.string().min(1).max(40) }).strict()), problemOf(ctx.db, p.orgId, id), appTitles(ctx.db, p.orgId)]);
    if (!it) throw notFound('that problem');
    const name = problemName(it, title);
    const key = await sendToOwner(ctx, p, id, { kind, title: `${name} keeps failing in Sprout`, says: `When people ask Sprout for something that needs ${title(it.app)}, its ${name.toLowerCase()} calls keep failing. An admin sent this from the Failures page.`, link: `${ctx.config.PUBLIC_URL}${sproutHref(`failures/${id}`)}` });
    return c.json({ item: key, message: `Filed as ${key}. This problem now says that someone is on it.` });
  });

  const CHECK = { ask: 'the question', must: 'what a right answer must do' };
  doc('post', '/checks', 'Add a question Sprout is asked each night', { body: CHECK });
  app.post('/admin/sprout/checks', async (c) => {
    const p = acts(c);
    return c.json({ id: await addCheck(ctx.db, p.orgId, p.userId, await body(c, CheckSchema)) }, 201);
  });
  doc('post', '/checks/ask', 'Ask every question again now');
  app.post('/admin/sprout/checks/ask', async (c) => {
    await askAgain(ctx.db, acts(c).orgId);
    return c.json(OK);
  });
  doc('put', '/checks/:id', 'Change a question', { params: ['id'], body: CHECK });
  app.put('/admin/sprout/checks/:id', async (c) => {
    const p = acts(c);
    await changeCheck(ctx.db, p.orgId, c.req.param('id'), p.userId, await body(c, CheckSchema));
    return c.json(OK);
  });
  doc('delete', '/checks/:id', 'Take a question away', { params: ['id'] });
  app.delete('/admin/sprout/checks/:id', async (c) => {
    await dropCheck(ctx.db, acts(c).orgId, c.req.param('id'));
    return c.json(OK);
  });

  doc('post', '/notes', 'Have Sprout tell a group in their own chats: everyone a problem hit, or those who went quiet. Answers how many it reached, never who', { body: { to: 'quiet, or problem:<id>', text: 'what to tell them' } });
  app.post('/admin/sprout/notes', async (c) => {
    const p = acts(c);
    const { to, text } = await body(c, NoteBody);
    const problem = to === 'quiet' ? undefined : await problemOf(ctx.db, p.orgId, to.slice('problem:'.length));
    if (to !== 'quiet' && !problem) throw notFound('that problem');
    const ids = problem ? await hitBy(ctx.db, p.orgId, problem) : quietOnes(await peopleUse(ctx.db, p.orgId, await sproutSettings(ctx.db, p.orgId))).map((u) => u.id);
    if (!ids.length) throw conflict('There is nobody to tell now.');
    const reached = await tellEach(ctx, p.orgId, ids, problem ? 'About something that failed in Sprout' : 'A tip about Sprout', { text });
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.note.send', surface: p.surface, target: 'sprout/note', details: { to, reached } });
    return c.json({ reached, message: `Sprout told ${people(reached)}${reached === ids.length ? '' : ` of ${people(ids.length)}. The rest take no notices from this hub`}.` });
  });
  doc('post', '/notes/:id/done', 'Put away a note a person sent with a thumb down', { params: ['id'] });
  app.post('/admin/sprout/notes/:id/done', async (c) => {
    await noteDone(ctx.db, acts(c).orgId, c.req.param('id'));
    return c.json(OK);
  });
  doc('post', '/notes/:id/check', 'Turn a note into a question Sprout is asked each night', { params: ['id'], body: CHECK });
  app.post('/admin/sprout/notes/:id/check', async (c) => {
    const p = acts(c);
    const check = await body(c, CheckSchema);
    await noteDone(ctx.db, p.orgId, c.req.param('id'));
    return c.json({ id: await addCheck(ctx.db, p.orgId, p.userId, check) }, 201);
  });

  return app;
}
