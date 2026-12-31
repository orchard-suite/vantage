/**
 * One person's page of the Control room, and one source of instructions
 * (VAN-5048): what the page reads past the pane's model, and what an
 * administrator changes there. Every one of them is held to the roles
 * table here, so the page, this API, and the text say the same thing to
 * the same reader. A person's own words leave by one door alone, a POST a
 * System or Platform admin makes in their own name, and it is a line of
 * the log each time (VAN-2038).
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { HubEnv } from '../web/env.ts';
import type { AppContext } from '../context.ts';
import { requireRoom } from '../roles.ts';
import { askToTrim, reread, setDepartment, setPersona } from '../web/admin-pane/person-acts.ts';
import { openWords, personReads } from '../web/admin-pane/person-reads.ts';
import { personPage } from '../web/admin-pane/person.ts';
import { sourcePage, writeSource } from '../web/admin-pane/source.ts';
import { body, principal } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

const Persona = z.object({ persona: z.string().trim().max(100) }).strict();
const Department = z.object({ scope: z.string().trim().min(1).max(200) }).strict();
const Words = z.object({ text: z.string().trim().min(1).max(20_000), version: z.number().int().min(0) }).strict();

export function adminPersonRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const at = '/admin/pane/people/:user';
  const of = { tag: 'admin', params: ['user'], auth: 'admin' } as const;

  reg.add({ ...of, method: 'get', path: at, summary: "One person's page of the Control room: how their agent is set up, what it signs in to, what acts in their name, and where they can go" });
  app.get(at, async (c) => c.json(await personPage(ctx, requireRoom(principal(c), 'people', 'read'), c.req.param('user'))));

  reg.add({ ...of, method: 'get', path: `${at}/reads`, summary: "What one agent of theirs starts with, part by part: agent is chief or builder:<name>, a chat where none is said, and at a space by its slug. Their own words are a length alone" });
  app.get(`${at}/reads`, async (c) => c.json(await personReads(ctx, requireRoom(principal(c), 'people', 'read'), c.req.param('user'), { agent: c.req.query('agent'), at: c.req.query('at') })));

  reg.add({ ...of, method: 'post', path: `${at}/words`, summary: "Opens a person's own instructions, for a System or Platform admin; each opening is a line of Changes with the reader's name" });
  app.post(`${at}/words`, async (c) => {
    c.header('cache-control', 'no-store');
    return c.json(await openWords(ctx, principal(c), c.req.param('user')));
  });

  reg.add({ ...of, method: 'put', path: `${at}/persona`, summary: 'Sets how their agent speaks, by the name of a persona open to them; empty is as everyone starts. A Platform admin only, and they are told', body: { persona: 'a name, or empty' } });
  app.put(`${at}/persona`, async (c) => {
    await setPersona(ctx, principal(c), c.req.param('user'), (await body(c, Persona)).persona);
    return c.json({ ok: true });
  });

  reg.add({ ...of, method: 'put', path: `${at}/department`, summary: 'Places somebody the directory names no department for, until it does; a System or Platform admin', body: { scope: 'the department, by its id in the tree of areas' } });
  app.put(`${at}/department`, async (c) => {
    await setDepartment(ctx, principal(c), c.req.param('user'), (await body(c, Department)).scope);
    return c.json({ ok: true });
  });

  reg.add({ ...of, method: 'post', path: `${at}/trim`, summary: 'Asks them to cut their own instructions, with how long they are; a System or Platform admin' });
  app.post(`${at}/trim`, async (c) => c.json(await askToTrim(ctx, principal(c), c.req.param('user'))));

  reg.add({ ...of, method: 'post', path: `${at}/reread`, summary: 'Asks the open sessions on their computers to read their instructions again; a System or Platform admin' });
  app.post(`${at}/reread`, async (c) => c.json(await reread(ctx, principal(c), c.req.param('user'))));

  const source = '/admin/pane/source/:source';
  reg.add({ method: 'get', path: source, summary: "One source of instructions, whole: org, personas, spaces, or from:<entry of the shed>. A space's words are there for a reader who may open it, and nobody's own words ever are", tag: 'admin', params: ['source'], auth: 'admin' });
  app.get(source, async (c) => c.json(await sourcePage(ctx, principal(c), c.req.param('source'))));
  reg.add({ method: 'put', path: source, summary: "Saves the words an entry of the shed hands out, over the version that was read; a Platform admin only", tag: 'admin', params: ['source'], body: { text: 'the words, whole', version: 'the version they were written over' }, auth: 'admin' });
  app.put(source, async (c) => {
    const b = await body(c, Words);
    return c.json(await writeSource(ctx, principal(c), c.req.param('source'), b.version, b.text));
  });
  return app;
}
