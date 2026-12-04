/**
 * The Floor's pages (VAN-5017): the Floor at /floor, every agent at
 * /agents, one agent at /agents/<id>, its delegation editor at
 * /agents/<id>/delegations/<n> (or new), and one run at /runs/<run>. The
 * Runs pages they replace (`/runs/~`, `/runs/estate`, `/runs/<scope>`,
 * `/runs/<workspace>`) lead to the Floor with the same narrowing.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AgentSetup } from '../agents.ts';
import type { HomeUser } from './home.ts';
import { maybe } from '../db/db.ts';
import { HttpError, unauthorized } from '../http.ts';
import { accessibleWorkspaces, memberWorkspaces } from '../authz.ts';
import { appPage, type Crumb, type PageAction } from './frame.ts';
import { frameWorkspaces } from './home.ts';
import { homeDocuments } from './home-data.ts';
import { readerScopes } from './shell-data.ts';
import { dayOf } from '../day.ts';
import { linksFor } from '../text/links.ts';
import { isRun, runWhole } from '../tracking/runs.ts';
import { lineage, listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { chainOf, policyRows, resolve, type Layer } from '../decisions/policy.ts';
import { type Policy } from '../decisions/policy-schema.ts';
import { floorRuns } from '../floor/read.ts';
import { agentCards, agentWhole, runOnFloor } from '../floor/agents.ts';
import { floorBody, ownerChoices, type FloorChoice } from './floor-page.ts';
import { agentBody, agentsBody, AGENT_SCRIPT, type AgentStatus } from './agents-page.ts';
import { agentName } from './floor-card.ts';
import { runBody, type RunPlace } from './run-page.ts';
import { editorBody, EDITOR_SCRIPT, type Reach } from './delegation-editor.ts';

/** The ruling policies, and whether agents may rule where a chain of layers ends. */
async function agentsRule(ctx: AppContext, orgId: string): Promise<(chain: readonly Layer[]) => string | null> {
  const policies = new Map<string, Policy>((await policyRows(ctx.dbRead, orgId)).map((r) => [r.layer, r.policy]));
  return (chain) => {
    const e = resolve(chain, policies);
    return e.agents ? null : (e.lockedBy ? `locked by ${e.lockedBy}` : e.from.agents ? `set on ${e.from.agents}` : 'by default');
  };
}

/** A scope's chain of ruling layers: itself and each scope above, its kind's layer, then the estate. */
async function scopeChain(ctx: AppContext, orgId: string, scope: string): Promise<Layer[]> {
  const above = await lineage(ctx.dbRead, orgId, scope);
  return [...above.map((s): Layer => `scope:${s.id}`), ...(above[0] ? [`kind:${above[0].kind}` as Layer] : []), 'estate'];
}

export function floorRoutes(ctx: AppContext, frameUser: (p: Principal) => Promise<HomeUser>, agents: AgentSetup): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  /** The page in the frame, lighting the Floor on the rail. */
  const framed = async (c: Context<HubEnv>, p: Principal, o: { title: string; body: string; crumbs?: Crumb[]; actions?: PageAction[]; script?: string }) => {
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: o.title, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'runs' }, agents, body: o.body, ...(o.crumbs ? { crumbs: o.crumbs } : {}), ...(o.actions ? { actions: o.actions } : {}) }, o.script ?? ''));
  };
  const who = (c: { get: (k: 'principal') => Principal | undefined }): Principal => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    return p;
  };

  app.get('/floor', async (c) => {
    const p = who(c);
    const owner = c.req.query('owner') ?? '';
    const scope = c.req.query('scope') ?? '';
    const space = c.req.query('space') ?? '';
    const ws = space ? (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === space) : undefined;
    if (space && !ws) throw new HttpError(404, `no space ${space} you can open`);
    const person = owner === 'me' ? p.userId : owner || undefined;
    const runs = await floorRuns(ctx, p, { person, scope: scope || undefined, workspace: ws?.id });
    const [cards, scopes] = await Promise.all([agentCards(ctx, p), memberWorkspaces(ctx.db, p).then((w) => readerScopes(ctx, p.orgId, w))]);
    // The programs the reader's own spaces sit under or serve, the same tree the Spaces panel draws.
    const choices: FloorChoice[] = scopes.filter((s) => s.kind === 'program').sort((a, b) => a.name.localeCompare(b.name)).map((s) => ({ label: s.name, value: s.id }));
    const body = floorBody({ runs, reader: p.userId, owner, scope, space, owners: ownerChoices(cards, runs, p.userId), programs: choices, ...(ws ? { spaceName: ws.name } : {}) });
    return framed(c, p, { title: 'Floor', body, crumbs: [{ label: 'Floor' }], actions: [{ label: 'All agents', icon: 'users', href: '/agents' }] });
  });

  app.get('/agents', async (c) => {
    const p = who(c);
    const cards = await agentCards(ctx, p);
    const owner = c.req.query('owner') ?? '';
    const asked = c.req.query('status') ?? '';
    const status = (['working', 'stopped', 'idle'] as const).find((s) => s === asked) ?? '';
    const owners = ownerChoices(cards, [], p.userId).map((o) => ({ label: o.label, value: o.value === 'me' ? p.userId : o.value }));
    return framed(c, p, { title: 'Agents', body: agentsBody({ cards, owner, status: status as '' | AgentStatus, owners }), crumbs: [{ label: 'Floor', href: '/floor' }, { label: 'Agents' }] });
  });

  app.get('/agents/:id', async (c) => {
    const p = who(c);
    const w = await agentWhole(ctx, p, c.req.param('id'));
    const own = w.card.person.id === p.userId || p.admin;
    return framed(c, p, { title: agentName(w.card), body: agentBody(w, p.userId, own), crumbs: [{ label: 'Floor', href: '/floor' }, { label: 'Agents', href: '/agents' }, { label: agentName(w.card) }], script: AGENT_SCRIPT });
  });

  app.get('/agents/:id/delegations/:n', async (c) => {
    const p = who(c);
    const w = await agentWhole(ctx, p, c.req.param('id'));
    if (!(w.card.person.id === p.userId || p.admin) && c.req.param('n') === 'new') throw new HttpError(403, "only the agent's person or an admin gives it a delegation here");
    const rule = await agentsRule(ctx, p.orgId);
    const n = c.req.param('n');
    let body: string;
    if (n === 'new') {
      const tree = await listScopes(ctx.dbRead, p.orgId, (await scopeSetting(ctx.dbRead, p.orgId)).source);
      const depth = new Map<string, number>();
      for (const s of tree) depth.set(s.id, s.parent && depth.has(s.parent) ? depth.get(s.parent)! + 1 : 0);
      const scopes: Reach[] = await Promise.all(tree.map(async (s) => ({ value: s.id, name: s.name, note: `${s.kind}${s.steward ? `, lead ${s.steward}` : ''}`, depth: depth.get(s.id) ?? 0, ruleLocked: rule(await scopeChain(ctx, p.orgId, s.id)) !== null })));
      const authored = (await accessibleWorkspaces(ctx.db, p)).filter((x) => x.role === 'author');
      const kindRows = authored.length ? await ctx.dbRead.query<{ prefix: string; name: string; workspace_id: string }>('select prefix, name, workspace_id from item_kinds where org_id = $1 and workspace_id = any($2::text[]) order by prefix limit 40', [p.orgId, authored.map((x) => x.id)]) : [];
      const kinds: Reach[] = await Promise.all(kindRows.map(async (k) => ({ value: k.prefix, name: `${k.prefix} ${k.name}`, note: authored.find((x) => x.id === k.workspace_id)?.name ?? '', depth: 0, ruleLocked: rule(await chainOf(ctx.dbRead, p.orgId, k.workspace_id)) !== null })));
      body = editorBody({ agent: w.card, scopes, kinds, today: dayOf() });
    } else {
      const d = w.delegations.find((x) => String(x.number) === n);
      if (!d) throw new HttpError(404, `no delegation ${n} for this agent`);
      const ws = d.over.kind === 'kind' ? await maybe<{ workspace_id: string }>(ctx.dbRead, 'select workspace_id from item_kinds where org_id = $1 and prefix = $2', [p.orgId, d.over.prefix]) : undefined;
      const chain = d.over.kind === 'scope' ? await scopeChain(ctx, p.orgId, d.over.id) : ws ? await chainOf(ctx.dbRead, p.orgId, ws.workspace_id) : ['estate' as Layer];
      body = editorBody({ agent: w.card, existing: d, scopes: [], kinds: [], ruleLock: rule(chain), today: dayOf() });
    }
    return framed(c, p, { title: `Delegation for ${agentName(w.card)}`, body, crumbs: [{ label: 'Floor', href: '/floor' }, { label: agentName(w.card), href: `/agents/${encodeURIComponent(w.card.id)}` }, { label: 'Delegation' }], script: EDITOR_SCRIPT });
  });

  // A run's page; the old Runs addresses lead to the Floor with the same narrowing.
  app.get('/runs/:id', async (c) => {
    const p = who(c);
    const id = c.req.param('id');
    const run = c.req.query('run');
    if (!(await isRun(ctx, p, id))) {
      if (run) return c.redirect(`/runs/${encodeURIComponent(run)}`, 301);
      if (id === '~' || id === 'estate') return c.redirect('/floor', 301);
      const ws = (await accessibleWorkspaces(ctx.db, p)).find((x) => x.slug === id);
      if (ws) return c.redirect(`/floor?space=${encodeURIComponent(ws.slug)}`, 301);
      if (await maybe(ctx.dbRead, 'select 1 as x from scopes where org_id = $1 and id = $2', [p.orgId, id])) return c.redirect(`/floor?scope=${encodeURIComponent(id)}`, 301);
      throw new HttpError(404, `no run ${id}`);
    }
    const after = c.req.query('after');
    const whole = await runWhole(ctx, p, id, after && /^\d+$/.test(after) ? { after: Number(after) } : {});
    const [floor, row] = await Promise.all([runOnFloor(ctx, p, id), maybe<{ agent_id: string | null; facts: RunPlace | null }>(ctx.dbRead, 'select agent_id, facts from runs where org_id = $1 and id = $2', [p.orgId, id])]);
    const links = await linksFor(ctx, p, [...whole.items.map((i) => i.key), ...whole.filed.map((x) => x.key), ...whole.events.map((e) => e.key), ...(whole.handout?.items ?? [])]);
    const name = agentName({ name: whole.agent ?? 'an agent', host: whole.machine });
    const body = runBody({ whole, floor, agentId: row?.agent_id ?? null, links, place: row?.facts ?? null, reader: p.userId, ...(whole.next !== undefined ? { more: `/runs/${encodeURIComponent(id)}?after=${whole.next}` } : {}) });
    return framed(c, p, { title: `Run ${whole.name}`, body, crumbs: [{ label: 'Floor', href: '/floor' }, row?.agent_id ? { label: name, href: `/agents/${encodeURIComponent(row.agent_id)}` } : { label: name }, { label: 'Run' }], actions: [{ label: 'Copy link', icon: 'link', copy: `${ctx.config.PUBLIC_URL}/runs/${encodeURIComponent(id)}` }] });
  });

  return app;
}
