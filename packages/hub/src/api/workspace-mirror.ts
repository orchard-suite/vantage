/**
 * A workspace's mirror, its read-only switch, its sister, and its members
 * in bulk (VAN-3076). A lock never stops these: they set the lock and who
 * reads behind it.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { requireWorkspace, workspaceLock, type AccessibleWorkspace } from '../authz.ts';
import { maybe } from '../db/db.ts';
import { cutMirror, cutoverPlan, foldingOf, mirrorsOf, setReadOnly, setSister, startMirror } from '../workspace-mirror.ts';
import { MEMBERS_MAX, MemberSchema, setMembers } from '../workspace-members.ts';
import { foldText } from '../sources/fold-plan.ts';
import { moveReportOf } from '../sources/move-report.ts';
import { mirrorOfWorkspace, type MirrorRow } from '../sources/mirror.ts';
import { wikiFacts } from '../sources/wiki-mirror.ts';
import { owedFill } from '../sources/mirror-fill.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** A mirror as the API answers it; `withMapping` adds its mapping file, which only the mirror's own answer carries (VAN-3090). */
export async function mirrorJson(ctx: AppContext, m: MirrorRow, withMapping = false): Promise<Record<string, unknown>> {
  const filling = await owedFill(ctx, m);
  const folding = await foldingOf(ctx, m);
  return { tracker: m.tracker, site: m.site, project: m.project, live: m.live, ...(folding ? { folding } : {}), ...(m.once ? { once: m.once } : {}), ...(m.read_all ? { readAll: true } : {}), ...(filling.length ? { filling } : {}), startedAt: m.started_at, ...(m.cut_at ? { cutAt: m.cut_at } : {}), ...(withMapping ? { mapping: m.mapping } : {}), unmapped: m.unmapped, ...(m.uses_total ? { carried: { across: m.uses_across ?? 0, total: m.uses_total } } : {}), ...(m.setup?.read ? { setup: { read: m.setup.read, notCarried: m.setup.lines ?? [] } } : {}) };
}

/** What a workspace's answer says of its lock, its mirror, its sister, and the mirrors under it. */
export async function mirrorFacts(ctx: AppContext, ws: AccessibleWorkspace): Promise<Record<string, unknown>> {
  const m = await mirrorOfWorkspace(ctx.db, ws.id);
  const sister = ws.sister_id ? await workspaceById(ctx.db, ws.sister_id) : undefined;
  const mirrors = await mirrorsOf(ctx, ws.id);
  const lock = workspaceLock(ws);
  return { readOnly: ws.read_only, ...(lock ? { lock } : {}), ...(m ? { mirror: { ...(await mirrorJson(ctx, m)), ...(m.tracker === 'confluence' ? { wiki: await wikiFacts(ctx.db, ws.id) } : {}) } } : {}), ...(sister ? { sister: sister.slug } : {}), ...(mirrors.length ? { mirrors } : {}) };
}

export function mirrorRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const path = '/workspaces/:workspace/mirror';

  reg.add({ method: 'get', path, summary: "The space's mirror (VAN-3076): its tracker, project (for Confluence, its space, with wiki: its pages, the restricted ones not carried, and the pages whose secrets were masked, VAN-3202), whether it is live, the fields its items are still being filled with (filling), its mapping, what the mapping could not place since it last changed (VAN-3090), and when it last read the tracker's setup, its workflow and boards, with what of it did not come across (setup, VAN-3052); and, for a project, the move report (uses, VAN-3175): what the team uses in the tracker by part, each thing with its answer and what Vantage does in its place, how many of them come across of how many in use, the people the hub cannot name and the open items they hold, and what the sign-in could not read with the reach that opens it", tag: 'workspaces', params: ['workspace'], auth: 'viewer', responses: { '200': 'its mirror', '404': 'it mirrors nothing' } });
  app.get(path, async (c) => {
    const ws = await requireWorkspace(ctx.db, c.get('principal'), c.req.param('workspace'), 'viewer');
    const m = await mirrorOfWorkspace(ctx.db, ws.id);
    const uses = m ? await moveReportOf(ctx.db, ws.id) : undefined;
    return m ? c.json({ ...(await mirrorJson(ctx, m, true)), ...(uses ? { uses } : {}), ...(m.tracker === 'confluence' ? { wiki: await wikiFacts(ctx.db, ws.id) } : {}) }) : c.json({ error: `${ws.slug} mirrors nothing` }, 404);
  });

  reg.add({ method: 'put', path, summary: "Make the space a live mirror of the project its jira-mirror or youtrack-mirror connector reads (VAN-3076), or of the Confluence space its confluence-mirror connector reads (VAN-3202): from then on only that connector writes it. A Confluence mapping is rules (items, each a match by title or by the page it sits under, and an import mapping) that make template pages items; with no rules it needs no kind. A cut-over space is armed again when nothing but its mirror's connector ever wrote an item there (VAN-3078): it owes a full read, so its next run reads every ticket, meets the items it wrote by ticket key, and sends every file still owed. Put again with another mapping or kind, a live mirror owes the same full read, which gives the items already mirrored what the mapping now says. Each label the mapping fills that a kind it places tickets into lacks is declared on that kind first (declared, in the answer): a number for a time field, a choice for values mapped to choices, a date for a date, else text, a field with several values joined by a comma. Owner or Platform admin", tag: 'workspaces', params: ['workspace'], body: { connector: 'the slug of a jira-mirror, youtrack-mirror, or confluence-mirror connector in the space', kind: "the space's kind its tickets become, by its address; optional for a Confluence mirror whose mapping makes no item", mapping: "the import's mapping file, as YAML", sister: 'optional: the native space it sits under', once: 'optional: cut or archive, a copy run once (VAN-3078): once every ticket is pushed and written and no file is owed the hub cuts it over, and with archive archives it' }, auth: 'user', responses: { '200': 'live', '409': 'it was cut over and someone else wrote an item there; the answer names the first such write' } });
  app.put(path, async (c) => {
    const input = await body(c, z.object({ connector: z.string().min(1), kind: z.string().min(1).optional(), mapping: z.string().min(1).max(200_000), sister: z.string().min(1).optional(), once: z.enum(['cut', 'archive']).optional() }).strict());
    const { mirror, declared } = await startMirror(ctx, principal(c), c.req.param('workspace'), input);
    return c.json({ ...(await mirrorJson(ctx, mirror)), ...(declared.length ? { declared } : {}) });
  });

  reg.add({ method: 'get', path: `${path}/cutover`, summary: "What cutting the mirror over would do, with nothing written (VAN-3209): for a project's mirror under a native space, everything in it moves into that space, and the plan says each item with the key it takes, each type, document, and dashboard with where it goes, the types that join one the space has, what stays, who reads the mirror and cannot open that space, and blocks, what stands in the way; text is the same as an agent reads it. No plan when it would stay a space of its own. Owner or Platform admin, who is an author of that space", tag: 'workspaces', params: ['workspace'], auth: 'user', responses: { '200': 'plan and text, or neither' } });
  app.get(`${path}/cutover`, async (c) => {
    const { plan } = await cutoverPlan(ctx, principal(c), c.req.param('workspace'));
    return c.json(plan ? { plan, text: foldText(plan) } : {});
  });

  reg.add({ method: 'delete', path, summary: "Cut the mirror over (VAN-3076): its connector stops, and every item keeps its ticket and link back. A project's mirror under a native space moves whole into it (VAN-3209), also one cut over before: a job does it, folding says how far it is, and at its end the empty mirror is archived and its old addresses lead there. Any other takes writes at once. Owner or Platform admin", tag: 'workspaces', params: ['workspace'], auth: 'user', responses: { '200': 'cut over', '202': 'its work is moving into the space it sits under', '409': 'something stands in the way; details.plan.blocks says what' } });
  app.delete(path, async (c) => {
    const { mirror, items, folding } = await cutMirror(ctx, principal(c), c.req.param('workspace'));
    return c.json({ ...(await mirrorJson(ctx, mirror)), items, ...(folding ? { into: folding.into.slug } : {}) }, folding ? 202 : 200);
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/read-only', summary: 'Make the space read-only, or take it back (VAN-3076): no one changes its content while it is. Refused on a live mirror. Owner or Platform admin', tag: 'workspaces', params: ['workspace'], body: { on: 'true or false' }, auth: 'user', responses: { '204': 'set', '409': 'a live mirror' } });
  app.put('/workspaces/:workspace/read-only', async (c) => {
    const { on } = await body(c, z.object({ on: z.boolean() }).strict());
    await setReadOnly(ctx, principal(c), c.req.param('workspace'), on);
    return c.body(null, 204);
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/sister', summary: 'Name the native space a mirror sits under, or null for none (VAN-3076). Owner or Platform admin', tag: 'workspaces', params: ['workspace'], body: { sister: 'a space slug, or null' }, auth: 'user', responses: { '204': 'set' } });
  app.put('/workspaces/:workspace/sister', async (c) => {
    const { sister } = await body(c, z.object({ sister: z.string().min(1).nullable() }).strict());
    await setSister(ctx, principal(c), c.req.param('workspace'), sister);
    return c.body(null, 204);
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/members', summary: "Set the space's members in bulk (VAN-3076): each person by email, a team as team:<slug>, or a sign-in group as group:<name> (its name exactly as the groups claim carries it), given exactly the role named, up or down, and set by hand so the scope tree never changes it; an address that has not signed in is invited, and a group nobody in it has signed in with gets its team now, which their sign-in joins (only a Platform admin makes a group's team). replace: true also removes every other person and team grant and waiting invite", tag: 'workspaces', params: ['workspace'], body: { members: '[{ who, role: filer|viewer|author }] (a filer files requests and opens nothing else, VAN-2027)', replace: 'optional: true sets the whole roster' }, auth: 'author', responses: { '200': 'counts: granted, invited, removed, and each entry refused with why' } });
  app.put('/workspaces/:workspace/members', async (c) => {
    const input = await body(c, z.object({ members: z.array(MemberSchema).max(MEMBERS_MAX), replace: z.boolean().optional() }).strict());
    return c.json(await setMembers(ctx, principal(c), c.req.param('workspace'), input.members, input.replace ?? false));
  });

  return app;
}
