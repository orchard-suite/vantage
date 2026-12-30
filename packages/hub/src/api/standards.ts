/**
 * The estate's standards over HTTP (VAN-3018): the settings, a scope's
 * built standard as text with its edition, and the steward's publish.
 * Each route goes through the same code the text verbs do.
 */
import { Hono } from 'hono';
import { stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { whoOf } from '../decisions/write.ts';
import { publishEdition } from '../standards/publish.ts';
import { standardSetting } from '../standards/setting.ts';
import { standardRead } from '../standards/text.ts';
import { writeStandardSettings } from '../standards/write.ts';
import { badRequest, notFound } from '../http.ts';
import { placedByRef } from '../decisions/repo.ts';
import { EXCEPTION_STATES, type ExceptionState } from '../standards/exceptions.ts';
import { exceptionsJson } from '../standards/exception-text.ts';
import { readException } from '../standards/exception-write.ts';
import { standardReader } from '../standards/access.ts';

export function standardRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/standards', summary: "The estate's standard settings: binding words, who a line may bind, the steward gate, the withheld words, and the packs each scope adopts", tag: 'standards', auth: 'user', responses: { '200': '{ bindings, binds, steward_gate, withhold, packs: { scope: [{ pack, version, hash, origin, parameters, on }] } }' } });
  app.get('/standards', async (c) => c.json(await standardSetting(ctx.db, principal(c).orgId)));

  reg.add({ method: 'put', path: '/standards', summary: "Replace the estate's standard settings. The lists, the gate, and the withheld words are an admin's; a scope's packs are its steward's. Every scope's standard is built again", tag: 'standards', auth: 'user', body: { bindings: '[must, should, may]', binds: '[people, agents, systems]', steward_gate: 'false', withhold: '[words]', packs: '{ scope: [{ pack, version, hash, origin, parameters, on }] }' }, responses: { '200': '{ status, version, message }' } });
  app.put('/standards', async (c) => {
    const p = principal(c);
    return c.json(await writeStandardSettings(ctx, p, stringify(await c.req.json()), p.surface));
  });

  reg.add({ method: 'get', path: '/standards/:scope', summary: "A scope's built standard, estate for the whole estate, scope@n for edition n: the edition with its manifest, lines, packs, exceptions, pages, and changes, and its text. A reader outside the scope gets its domain lines and the exceptions on them without their detail (VAN-3093)", tag: 'standards', params: ['scope'], auth: 'user', responses: { '200': '{ edition: { scope, version, state, hash, manifest, body, changes, problems, publishedAt } | null, version, text }', '404': 'no such scope or edition' } });
  app.get('/standards/:scope', async (c) => {
    const p = principal(c);
    const { thing, edition } = await standardRead(ctx, p, c.req.param('scope'));
    return c.json({ edition: edition ?? null, version: thing.version, text: thing.text });
  });

  reg.add({ method: 'post', path: '/standards/:scope/publish', summary: "Publish the edition of a scope's standard that waits for its steward; the scope's steward or an admin", tag: 'standards', params: ['scope'], auth: 'user', responses: { '200': '{ message }', '400': 'no edition waits', '403': 'not the steward' } });
  app.post('/standards/:scope/publish', async (c) => {
    const p = principal(c);
    return c.json({ message: await publishEdition(ctx, p, c.req.param('scope'), whoOf(p)) });
  });
  reg.add({ method: 'get', path: '/exceptions', summary: "The estate's exceptions, newest first, for the code that writes a policy engine's exemptions: each with its lasting id, the line it bends with what enforces and checks that line, the rules of checkedBy it bends (none is every rule; staleRules are those checkedBy no longer lists, which it bends nowhere), what it covers, its end, and who granted it. inForce=true keeps those granted and not past their end", tag: 'standards', query: ['state', 'line', 'inForce'], auth: 'user', responses: { '200': '{ exceptions: [{ id, number, state, inForce, line: { ref, text, enforcedBy, checkedBy }, rules, staleRules, covers: { scope, records, things }, reason, safeguard, ends, grantedBy, granted, source }] }' } });
  app.get('/exceptions', async (c) => {
    const p = principal(c);
    const state = c.req.query('state');
    if (state !== undefined && !EXCEPTION_STATES.includes(state as ExceptionState)) throw badRequest(`state is one of ${EXCEPTION_STATES.join(', ')}`);
    const line = c.req.query('line') ? (await placedByRef(ctx.db, p.orgId, c.req.query('line')!))?.id ?? '-' : undefined;
    const all = await exceptionsJson(ctx.db, p.orgId, await standardReader(ctx.db, p), { state: state as ExceptionState | undefined, line });
    return c.json({ exceptions: c.req.query('inForce') === 'true' ? all.filter((e) => e.inForce) : all });
  });

  reg.add({ method: 'get', path: '/exceptions/:number', summary: 'One exception as JSON, and its text', tag: 'standards', params: ['number'], auth: 'user', responses: { '200': '{ exception, text }', '404': 'no such exception' } });
  app.get('/exceptions/:number', async (c) => {
    const p = principal(c);
    const n = Number(c.req.param('number'));
    if (!Number.isInteger(n) || n <= 0) throw notFound('exception');
    const thing = await readException(ctx, p, n);
    const json = (await exceptionsJson(ctx.db, p.orgId, await standardReader(ctx.db, p), {})).find((e) => e.number === n)!;
    return c.json({ exception: json, text: thing.text });
  });
  return app;
}
