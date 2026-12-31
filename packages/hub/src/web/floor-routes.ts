/**
 * The day of runs and its pages (VAN-5017, VAN-5059): the day that
 * Orchestrate's At work now shows, read at /orchestrate/today; every agent
 * as a member at /settings/agents; one agent at /agents/<id>, its
 * delegation editor at /agents/<id>/delegations/<n> (or new); and one run
 * at /runs/<run>. The old addresses (`/floor`, `/agents`, `/runs/~`,
 * `/runs/estate`, `/runs/<scope>`, `/runs/<workspace>`) lead to the same
 * place, with the same narrowing.
 */
import { agentShort } from '../auth/agent-shown.ts';
import { agentsShown } from '../auth/agents-shown.ts';
import { Hono } from 'hono';
import { kindsIn } from '../tracking/kinds.ts';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError, unauthorized } from '../http.ts';
import { accessibleWorkspaces, memberWorkspaces } from '../authz.ts';
import { sendPage } from './app-page.ts';
import { readerScopes } from './shell-data.ts';
import { dayOf, instantOf } from '../day.ts';
import { linksFor } from '../text/links.ts';
import { isRun, runWhole } from '../tracking/runs.ts';
import { sessionOf } from '../tracking/run-parts.ts';
import { lineage, listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { chainOf, policyRows, resolve, type Layer } from '../decisions/policy.ts';
import { type Policy } from '../decisions/policy-schema.ts';
import { FLOOR_MOST, floorDays, floorRuns, startOfToday } from '../floor/read.ts';
import { dayEnd } from './floor-day.ts';
import { nextUp } from '../floor/next.ts';
import { runMarks, runSpans } from '../floor/spans.ts';
import { deskRun, recentRuns } from '../desk/acts.ts';
import { jobRun } from '../widgets/read.ts';
import { agentCards, agentWhole, runOnFloor } from '../floor/agents.ts';
import { DELIVERED_SHOWN, floorView, ownerChoices, type FloorAt, type FloorChoice, type FloorView } from './floor-page.ts';

/** How far back Delivered reads the reader's jobs. */
const JOB_DAYS = 7;
import { agentFacts } from '../floor/agent-list.ts';
import { agentsView, endText, EVERYONE } from './agents-list.ts';
import { agentView } from './agents-page.ts';
import { agentName, buildersHref } from '../floor/words.ts';
import { sendSettings } from './settings-send.ts';
import { NOW } from './orchestrate-page-model.ts';

/** The way back from a run: At work now on Orchestrate, where the day's runs are. */
const BUILDERS_CRUMB = { label: 'Orchestrate', href: buildersHref() };
/** The way back from an agent: the list of agents in Settings. */
const AGENTS_CRUMB = { label: 'Agents', href: '/settings/agents' };
import { jobOnlyView, runView, type RunPlace } from './run-page.ts';
import { pickUpOf } from '../floor/pick-up.ts';
import { replyOf } from '../floor/reply.ts';
import { runAsksOf } from '../floor/run-ask.ts';
import { runCards } from './waiting-card.ts';
import { delegationView, type EditorInput, type Reach } from './delegation-editor.ts';
import { overrides } from '../roles.ts';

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

/** What the day of runs reads: its filters as the address names them, and the Orchestrate page it sits on. */
export interface FloorAsk {
  readonly owner: string;
  readonly scope: string;
  readonly space: string;
  readonly group: string;
  readonly day: string;
  readonly at: FloorAt;
}

/** An Orchestrate address: a person's own, or a space's. */
const ORCHESTRATE_PATH = /^\/(?:w\/([^/?#]+)\/)?orchestrate$/;

/** The day of runs a reader may see (VAN-5017, VAN-3167): every session that claimed, a job apart, with the side panel's earlier stops and delivered jobs. */
export async function floorRead(ctx: AppContext, p: Principal, q: FloorAsk): Promise<FloorView> {
  const { owner, scope, space } = q;
  const ws = space ? (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === space) : undefined;
  if (space && !ws) throw new HttpError(404, `no space ${space} you can open`);
  const person = owner === 'me' ? p.userId : owner || undefined;
  const group = q.group === 'program' ? 'program' : 'none';
  // The day shown: today, or a day that is over, named in the address in the estate's time zone.
  const todayKey = dayOf();
  const asked = q.day;
  if (asked && !/^\d{4}-\d{2}-\d{2}$/.test(asked)) throw new HttpError(400, `day ${asked} is not a YYYY-MM-DD`);
  const dayKey = asked && asked < todayKey ? asked : todayKey;
  const day = dayKey === todayKey ? startOfToday() : instantOf(Date.parse(`${dayKey}T00:00:00Z`));
  // A session is listed where it claimed an item (VAN-3169); a job, where it acted.
  const filter = { person, scope: scope || undefined, workspace: ws?.id };
  const end = dayEnd(day);
  // The day's runs; today also the runs that stopped on a day before, for the side panel.
  const [ofDay, before, active, next] = await Promise.all([
    floorRuns(ctx, p, { ...filter, since: day, before: end, limit: FLOOR_MOST }),
    dayKey === todayKey ? floorRuns(ctx, p, { ...filter, before: day, limit: 200 }) : Promise.resolve([]),
    floorDays(ctx, p, filter),
    dayKey === todayKey ? nextUp(ctx, p, filter, Date.now()) : undefined,
  ]);
  const runs = [...ofDay, ...before.filter((r) => !ofDay.some((o) => o.id === r.id))];
  const ids = runs.map((r) => r.id);
  const [cards, spaces, jobs, spans, marks] = await Promise.all([agentCards(ctx, p), memberWorkspaces(ctx.db, p), recentRuns(ctx, p, JOB_DAYS, DELIVERED_SHOWN * 4), runSpans(ctx, p, ids, day), runMarks(ctx, p, ids, day, end)]);
  const scopes = await readerScopes(ctx, p.orgId, spaces);
  const programs = scopes.filter((s) => s.kind === 'program').sort((a, b) => a.name.localeCompare(b.name));
  // A space's program: the one it serves, else the first program its owner scope sits in.
  const byId = new Map(scopes.map((s) => [s.id, s]));
  const programIn = (id: string | null | undefined): string | null => {
    for (let s = id ? byId.get(id) : undefined, seen = 0; s && seen < 32; s = s.parent ? byId.get(s.parent) : undefined, seen++) if (s.kind === 'program') return s.name;
    return null;
  };
  const under = new Map(spaces.map((w) => [w.slug, programIn(w.program) ?? programIn(w.scope)]));
  const choices: FloorChoice[] = programs.map((s) => ({ label: s.name, value: s.id }));
  return floorView({ runs, spans, marks, ...(ofDay.length >= FLOOR_MOST ? { cut: true } : {}), programOf: (slug) => under.get(slug) ?? null, jobs: jobs.map(jobRun), reader: p.userId, owner, scope, space, group, owners: ownerChoices(cards, runs, p.userId), programs: choices, ...(ws ? { spaceName: ws.name } : {}), day, dayKey, todayKey, active, now: Date.now(), at: q.at, ...(next ? { next } : {}) });
}

export function floorRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  // A run lights Orchestrate on the rail, where its day is; an agent is a member, in Settings.
  const place = { kind: 'map' } as const;
  const account = { kind: 'account' } as const;
  const who = (c: { get: (k: 'principal') => Principal | undefined }): Principal => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    return p;
  };

  // The day of runs is Orchestrate's At work now (VAN-5059 point 4): the page reads it here, for its own address.
  app.get('/orchestrate/today', async (c) => {
    const p = who(c);
    const at = c.req.query('at') ?? '/orchestrate';
    const m = ORCHESTRATE_PATH.exec(at);
    if (!m) throw new HttpError(400, `at ${at} is not an Orchestrate address`);
    const mode = c.req.query('mode') ?? '';
    return c.json(await floorRead(ctx, p, { owner: c.req.query('owner') ?? '', scope: c.req.query('scope') ?? '', space: m[1] ? decodeURIComponent(m[1]) : (c.req.query('space') ?? ''), group: c.req.query('group') ?? '', day: c.req.query('day') ?? '', at: { path: at, keep: mode ? { mode } : {} } }));
  });

  // The Agents page folded into Orchestrate's At work now: an old address opens it there, with the same narrowing.
  app.get('/floor', (c) => {
    const q = new URL(c.req.url).searchParams;
    const space = q.get('space');
    q.delete('space');
    q.set('tab', 'plans');
    q.set('at', NOW);
    return c.redirect(`${space ? `/w/${encodeURIComponent(space)}/orchestrate` : '/orchestrate'}?${q}`, 301);
  });

  // Every agent as a member is a list in Settings (VAN-5059 point 7); the old address opens it there.
  app.get('/settings/agents', async (c) => {
    const p = who(c);
    const cards = await agentCards(ctx, p);
    const owner = c.req.query('owner') ?? '';
    const asked = c.req.query('status') ?? '';
    const status = (['working', 'stopped', 'idle'] as const).find((s) => s === asked) ?? '';
    // The reader's own come first and by default; Everyone adds those they see through shared work.
    const owners = ownerChoices(cards, [], p.userId).map((o) => ({ label: o.label, value: o.value === 'me' ? '' : o.value }));
    const facts = await agentFacts(ctx, p, cards);
    return sendSettings(ctx, c, p, { title: 'Agents', on: { account: 'agents' }, wide: true, view: { kind: 'agents', ...agentsView({ cards, facts, reader: p.userId, admin: overrides(p), owner: owner === p.userId ? '' : owner, status, owners: [owners[0]!, { label: 'Everyone', value: EVERYONE }, ...owners.slice(1)] }) } });
  });
  app.get('/agents', (c) => c.redirect(`/settings/agents${new URL(c.req.url).search}`, 301));

  app.get('/agents/:id', async (c) => {
    const p = who(c);
    const w = await agentWhole(ctx, p, c.req.param('id'));
    const own = w.card.person.id === p.userId || overrides(p);
    return sendPage(ctx, c, { title: agentName(w.card), place: account, crumbs: [AGENTS_CRUMB, { label: agentName(w.card) }], view: { kind: 'agent', ...agentView(w, p.userId, own, own ? endText((await agentFacts(ctx, p, [w.card])).get(w.card.id) ?? { kind: 'app', title: agentName(w.card), signIn: false }, w.card) : undefined) } });
  });

  app.get('/agents/:id/delegations/:n', async (c) => {
    const p = who(c);
    const w = await agentWhole(ctx, p, c.req.param('id'));
    if (!(w.card.person.id === p.userId || overrides(p)) && c.req.param('n') === 'new') throw new HttpError(403, "only the agent's person or an admin lets it work alone here");
    const rule = await agentsRule(ctx, p.orgId);
    const n = c.req.param('n');
    let input: EditorInput;
    if (n === 'new') {
      const tree = await listScopes(ctx.dbRead, p.orgId, (await scopeSetting(ctx.dbRead, p.orgId)).source);
      const depth = new Map<string, number>();
      for (const s of tree) depth.set(s.id, s.parent && depth.has(s.parent) ? depth.get(s.parent)! + 1 : 0);
      const scopes: Reach[] = await Promise.all(tree.map(async (s) => ({ value: s.id, name: s.name, note: `${s.kind}${s.steward ? `, lead ${s.steward}` : ''}`, depth: depth.get(s.id) ?? 0, ruleLocked: rule(await scopeChain(ctx, p.orgId, s.id)) !== null })));
      const authored = (await accessibleWorkspaces(ctx.db, p)).filter((x) => x.role === 'author');
      const kindRows = authored.length ? (await kindsIn(ctx.dbRead, p.orgId, authored.map((x) => x.id))).filter((k) => (k.definition.root ?? k.definition.base) !== 'order').slice(0, 40) : [];
      const kinds: Reach[] = await Promise.all(kindRows.map(async (k) => ({ value: k.address, name: `${k.name} (${k.address})`, note: authored.find((x) => x.id === k.workspace_id)?.name ?? '', depth: 0, ruleLocked: rule(await chainOf(ctx.dbRead, p.orgId, k.workspace_id)) !== null })));
      input = { agent: w.card, scopes, kinds, today: dayOf() };
    } else {
      const d = w.delegations.find((x) => String(x.number) === n);
      if (!d) throw new HttpError(404, `this agent has no permission ${n}`);
      const ws = d.over.kind === 'kind' ? await maybe<{ workspace_id: string }>(ctx.dbRead, 'select workspace_id from item_kinds where org_id = $1 and address = $2', [p.orgId, d.over.address]) : undefined;
      const chain = d.over.kind === 'scope' ? await scopeChain(ctx, p.orgId, d.over.id) : ws ? await chainOf(ctx.dbRead, p.orgId, ws.workspace_id) : ['estate' as Layer];
      input = { agent: w.card, existing: d, scopes: [], kinds: [], ruleLock: rule(chain), today: dayOf() };
    }
    return sendPage(ctx, c, { title: `What ${agentName(w.card)} may do alone`, place: account, crumbs: [AGENTS_CRUMB, { label: agentName(w.card), href: `/agents/${encodeURIComponent(w.card.id)}` }, { label: 'Working alone' }], view: { kind: 'delegation', ...delegationView(input) } });
  });

  // A run's page; the old Runs addresses lead to the Floor with the same narrowing.
  app.get('/runs/:id', async (c) => {
    const p = who(c);
    const id = c.req.param('id');
    const run = c.req.query('run');
    // A piece's own address opens its session (VAN-3167).
    const session = await sessionOf(ctx.dbRead, p.orgId, id);
    if (session) return c.redirect(`/runs/${encodeURIComponent(session)}`, 301);
    // A job's run is the fire's own: it has its page from the moment it fires, whether or not its agent reached the hub.
    const job = await deskRun(ctx, p, id).catch((e: unknown) => {
      if (e instanceof HttpError && e.status === 404) return undefined;
      throw e;
    });
    if (!(await isRun(ctx, p, id))) {
      if (job) return sendPage(ctx, c, { title: `Run of ${job.template}`, place, view: { kind: 'run', ...jobOnlyView(job, p.userId) }, crumbs: [BUILDERS_CRUMB, { label: job.template }, { label: 'Run' }], actions: [{ label: 'Copy link', icon: 'link', copy: `${ctx.config.PUBLIC_URL}/runs/${encodeURIComponent(id)}` }] });
      if (run) return c.redirect(`/runs/${encodeURIComponent(run)}`, 301);
      if (id === '~' || id === 'estate') return c.redirect(buildersHref(), 301);
      const ws = (await accessibleWorkspaces(ctx.db, p)).find((x) => x.slug === id);
      if (ws) return c.redirect(buildersHref(ws.slug), 301);
      if (await maybe(ctx.dbRead, 'select 1 as x from scopes where org_id = $1 and id = $2', [p.orgId, id])) return c.redirect(`${buildersHref()}&scope=${encodeURIComponent(id)}`, 301);
      throw new HttpError(404, `nothing is at work ${id}`);
    }
    const after = c.req.query('after');
    const whole = await runWhole(ctx, p, id, c.req.query('steps') === 'last' ? { tail: true } : after && /^\d+$/.test(after) ? { after: Number(after) } : {});
    const [floor, row] = await Promise.all([runOnFloor(ctx, p, id), maybe<{ agent_id: string | null; facts: RunPlace | null }>(ctx.dbRead, 'select agent_id, facts from runs where org_id = $1 and id = $2', [p.orgId, id])]);
    const links = await linksFor(ctx, p, [...whole.items.map((i) => i.key), ...whole.filed.map((x) => x.key), ...whole.events.map((e) => e.key), ...(whole.handout?.items ?? []), ...(floor?.left.map((l) => l.key) ?? []), ...(floor?.item ? [floor.item.key] : [])]);
    const ref = { run: id, agent: row?.agent_id };
    const shown = (await agentsShown(ctx.dbRead, p.orgId, [ref]))(ref);
    const name = agentShort(shown);
    const [pickUp, asks, reply, inApp] = floor ? await Promise.all([pickUpOf(ctx.dbRead, p, floor), runCards(ctx, p, floor), replyOf(ctx.dbRead, p, floor), runAsksOf(ctx.dbRead, p, floor)]) : [null, [], null, null];
    const view = runView({ whole, floor, agentId: row?.agent_id ?? null, shown, links, place: row?.facts ?? null, reader: p.userId, pickUp, asks, reply, inApp, ...(job ? { job } : {}), ...(whole.next !== undefined ? { more: `/runs/${encodeURIComponent(id)}?after=${whole.next}` } : {}) });
    return sendPage(ctx, c, { title: `Run ${whole.name}`, place, view: { kind: 'run', ...view }, crumbs: [BUILDERS_CRUMB, row?.agent_id ? { label: name, href: `/agents/${encodeURIComponent(row.agent_id)}` } : { label: name }, { label: 'Run' }], actions: [{ label: 'Copy link', icon: 'link', copy: `${ctx.config.PUBLIC_URL}/runs/${encodeURIComponent(id)}` }] });
  });

  return app;
}
