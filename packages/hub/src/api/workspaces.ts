/** Workspaces and grants. */
import { spaceTagsAct } from '../space-tags.ts';
import { SpaceTagsSchema } from '../tracking/tags.ts';
import { renameCode } from '../tracking/code-rename.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { SnoozeChoicesSchema } from '../desk/snooze.ts';
import { Hono } from 'hono';
import { z } from 'zod';
import { LanesSchema, StepLevelsSchema } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, Name, principal, Slug, who } from './common.ts';
import { HEALTH_WORDS, STORY_MAX, statusOf } from '../space-status.ts';
import { accessibleWorkspaces, memberWorkspaces, DELETE_RULES, deleteRule, isWorkspaceOwner, requireWorkspace, workspaceLock, readsEstate } from '../authz.ts';
import { mirrorFacts, mirrorRoutes } from './workspace-mirror.ts';
import { areaRoutes } from './areas.ts';
import { audit } from '../audit.ts';
import { createTeamWorkspace } from '../workspace-create.ts';
import { archiveWorkspace } from '../workspace-lifecycle.ts';
import { transferOwner } from '../workspace-owner.ts';
import { leadsOf, LEADS_MAX, setLeads } from '../leads.ts';
import { DESK_MAX, PHONES_MAX, setDesk } from '../service-desk/roster.ts';
import { setStarters, STARTERS_MAX, startersIn } from '../starters-give.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { maybe } from '../db/db.ts';
import { turnsSaved } from '../jobs/fire.ts';
import { bindingOf } from '../standards/inherit.ts';
import { scopeName } from '../standards/model.ts';
import { STANDARD } from '../standards/text.ts';
import { checkLists } from '../catalog/lane-list.ts';
import { listNotifications, NotificationSettingsSchema } from '../notify/notify.ts';
import { listReviews } from '../worker/review.ts';
import { levelOf } from '../scopes/level.ts';
import { alone } from '../areas/area.ts';
import { MemberSchema, setRole } from '../workspace-members.ts';
import { isFilerRole } from '../filers.ts';
import { keptHelp } from '../tracking/help-pages.ts';
import { keptMail } from '../tracking/space-mail.ts';
import { keptLanes, lanesAnswer, spaceLanes } from '../tracking/lanes.ts';
import { SEARCH_DAYS_MAX, SEARCH_MISSES_MAX } from '../searches/rules.ts';
import { queueDetectors } from '../insights/queue.ts';
import { queueTargets } from '../tracking/target-queue.ts';
import { startProject } from '../tracking/projects.ts';
import { PROJECT_STARTERS, type ProjectStarter } from '../tracking/project-starters.ts';

const Settings = z
  .object({
    retentionVersions: z.number().int().min(1).max(1000).optional(),
    /** Days after which an observed value dims in every picture of this workspace. */
    freshnessDays: z.number().int().min(1).max(365).optional(),
    /** How many times words may find nothing here before the space's steward hears of it; 0 for never (VAN-3127). */
    searchMisses: z.number().int().min(0).max(SEARCH_MISSES_MAX).optional(),
    /** Days the searches made here are kept (VAN-3127). */
    searchDays: z.number().int().min(1).max(SEARCH_DAYS_MAX).optional(),
    guestLinks: z.boolean().optional(),
    /** Who may delete diagrams besides the owner and Platform admins; only they may change it. */
    deleteDiagrams: z.enum(DELETE_RULES).optional(),
    /** A team workspace's journal (VAN-3083): off by default; only its owner and Platform admins turn it on. */
    journal: z.enum(['off', 'on']).optional(),
    /** A personal workspace's journal (VAN-2018): whether background runs, a delegation's or a routine's, may write it. Off by default; only its owner changes it. */
    journalBackgroundWriters: z.enum(['off', 'on']).optional(),
    /** A team journal's writers (VAN-2030): its authors and their agents in a session; off by default; only its owner and Platform admins change it. */
    journalMemberWriters: z.enum(['off', 'on']).optional(),
    /** A team journal's writers (VAN-2030): an automation token made for it alone; off by default; only its owner and Platform admins change it. */
    journalTokenWriters: z.enum(['off', 'on']).optional(),
    /** Where drift, review, and publication failures go; secrets by name. */
    notifications: NotificationSettingsSchema.optional(),
    /** Who does each step of the space's work (VAN-3135): plan agent|person, check proof|agent|person; only its owner and Platform admins change it. */
    steps: StepLevelsSchema.optional(),
    /** The groups of people who ask it for work, highest first, each with who is in it, its gate, and the working hours it promises an answer and a resolve in (VAN-3155); only its owner and Platform admins change them; null brings back the three every space starts with. */
    lanes: LanesSchema.nullable().optional(),
    /** Its help pages (VAN-3155): one document of the space, by its slug, which everyone who may file in the space reads and the request page searches. Only its owner and Platform admins name it; null takes it away. */
    help: z.string().trim().min(1).max(200).nullable().optional(),
    /** The address it takes requests by mail at (VAN-3155), one that reaches the mailbox Dispatch reads. Only its owner and Platform admins name it; null takes it away. */
    mail: z.string().trim().min(3).max(254).nullable().optional(),
    /** The snooze choices its items offer (VAN-3141), replacing the hub's; a picked day is always offered too. Only its owner and Platform admins change it; null brings back the hub's. */
    snooze: SnoozeChoicesSchema.nullable().optional(),
    /** The plain words its items may carry (VAN-3219), each with a hint; its leads set the whole list, and [] clears it. */
    tags: SpaceTagsSchema.optional(),
    /** How the space is going, as its owner says it (VAN-5044): a health word and a short story; null on either brings back the hub's draft. Its owner and Platform admins only. */
    status: z.object({ word: z.enum(HEALTH_WORDS).nullable().optional(), story: z.string().trim().max(STORY_MAX).nullable().optional() }).strict().optional(),
  })
  .strict();

export function workspaceRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/workspaces', summary: 'Spaces the caller owns or was shared, with the role held; Platform admins and org readers pass ?all=true for every space in the org', tag: 'workspaces', query: ['all'], auth: 'user' });
  app.get('/workspaces', async (c) => {
    const p = principal(c);
    const rows = c.req.query('all') === 'true' && readsEstate(p) ? await accessibleWorkspaces(ctx.db, p) : await memberWorkspaces(ctx.db, p);
    return c.json({ workspaces: rows.map((w) => ({ id: w.id, slug: w.slug, name: w.name, kind: w.kind, role: w.role, settings: w.settings, disabledAt: w.disabled_at, ...(workspaceLock(w) ? { lock: workspaceLock(w) } : {}), ...(w.sister_id ? { sister: rows.find((x) => x.id === w.sister_id)?.slug ?? w.sister_id } : {}) })) });
  });

  reg.add({ method: 'post', path: '/workspaces', summary: 'Create a team space; the creator becomes an author. With TEAM_WORKSPACES=granted, admins and people an admin lets only', tag: 'workspaces', body: { name: 'display name', slug: 'optional url slug' }, responses: { '201': 'created', '403': 'not allowed to make team spaces' } });
  app.post('/workspaces', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ name: Name, slug: Slug.optional() }));
    const made = await createTeamWorkspace(ctx, p, who(p), input);
    return c.json({ ...made, kind: 'team', role: 'author' }, 201);
  });

  reg.add({ method: 'post', path: '/projects', summary: 'Start a project in one act (VAN-0007): its name and a starter (tasks, a task list; plan, epics with tasks under them and unknowns), in a space the caller writes or, with no space, in a new team space named for it. The hub writes the kinds behind it', tag: 'workspaces', body: { name: 'the project', starter: 'tasks | plan', space: 'optional space slug' }, responses: { '201': 'started: the space and the kinds made, the one to open first leading', '403': 'not allowed to write the space or to make a team space' } });
  app.post('/projects', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ name: Name, starter: z.enum(PROJECT_STARTERS.map((s) => s.id) as [ProjectStarter, ...ProjectStarter[]]), space: Slug.optional() }));
    return c.json(await startProject(ctx, p, who(p), input), 201);
  });

  reg.add({ method: 'get', path: '/workspaces/:workspace', summary: "One space (`~` is the caller's own personal one), with its owner's email, its leads (VAN-3179: the people who change its kinds and boards, its owner first), its starters (the people and teams who may start builders in it, its owner first), the address of the standard that binds it (standard/<scope>, VAN-5007), its level and work kind (VAN-2015); authors also see its grants, each set by hand or kept by the scope tree", tag: 'workspaces', params: ['workspace'], auth: 'viewer' });
  app.get('/workspaces/:workspace', async (c) => {
    const ws = await workspaceAt(ctx, principal(c), c.req.param('workspace'), 'viewer');
    const grants = ws.granted === 'author' ? await ctx.db.query("select id, role, subject_kind, subject_id, origin, via, starts, created_at from grants where workspace_id = $1 union all select id, role, subject_kind, subject_id, 'hand', null, false, created_at from filers where workspace_id = $1 order by created_at", [ws.id]) : undefined;
    const standard = `${STANDARD}/${scopeName(await bindingOf(ctx.db, principal(c).orgId, ws.id))}`;
    const owner = ws.owner_user_id ? await maybe<{ email: string | null }>(ctx.db, 'select email from users where id = $1', [ws.owner_user_id]) : undefined;
    return c.json({ id: ws.id, slug: ws.slug, name: ws.name, kind: ws.kind, role: ws.role, owner: owner?.email ?? null, leads: (await leadsOf(ctx.db, ws)).map((l) => l.email).filter((e): e is string => !!e), starters: await startersIn(ctx.db, ws.id), settings: ws.settings, level: levelOf(ws.level), workKind: ws.work_kind, disabledAt: ws.disabled_at, purgeAfter: ws.purge_after, standard, ...(await mirrorFacts(ctx, ws)), ...(grants ? { grants } : {}) });
  });

  reg.add({ method: 'patch', path: '/workspaces/:workspace', summary: 'Rename a space or change its settings (retention, freshness threshold, its searches, guest links, notifications, who may delete diagrams, the team journal, who does each step of its work, its lanes, its help pages, the address it takes requests by mail at). Only the space owner and Platform admins change deleteDiagrams, journal, steps, lanes, help, and mail', tag: 'workspaces', params: ['workspace'], body: { name: 'display name', settings: 'steps: { plan: agent|person, check: proof|agent|person } (who approves the plan and who checks built work, VAN-3135; proof and agent are the defaults, and a kind may turn one up), lanes: [{ name, holders: [email | team:<slug> | writers | managers | stakeholders | filers | org], gate: { weigh: true|false, plan: agent|person, check: proof|agent|person }, targets: { answer: hours, resolve: hours } }] (in place of holders, catalog: { kind, filter: [{ field, op: eq|neq|contains|exists, value }], contacts, address, add } names a list in the estate\'s catalog whose contacts are in the lane, VAN-3163: a mail from one is a request of theirs about that thing, and add is the catalog\'s action that adds a contact; never the last lane. targets: how fast the team promises a first answer and a resolve, in working hours) the whole list of the space\'s groups of askers, highest first (VAN-3155), or null for the three every space starts with, help: the slug of one of its documents that has pages, or null, mail: the address it takes requests by mail at, one that reaches the mailbox Dispatch reads, or null, retentionVersions, freshnessDays, searchMisses: 0 to 1000 (how many times words may find nothing here before the steward hears of it, 5 when unset, 0 for never), searchDays: 1 to 365 (how long searches made here are kept, the hub\'s history days when unset), guestLinks, deleteDiagrams: authors|makers|owner, journal: off|on (a team space), journalMemberWriters and journalTokenWriters: off|on (who writes a team journal, VAN-2030; its owner and Platform admins only), journalBackgroundWriters: off|on (a personal space, its owner only), snooze: [{label, hours | days | weekday}] the snooze choices its items offer (VAN-3141), or null for the hub defaults, its owner and Platform admins only, tags: [{name, hint}] the whole list of tags its items may carry (VAN-3219), its leads only, status: { word: on track|watch|at risk, story } how it is going, shown atop its Overview (VAN-5044), null on either for the drafted one, its owner and Platform admins only, notifications: { to: [{ person: email } | { group: slug } | { chain: slug }], kinds }' }, auth: 'author', responses: { '200': 'changed', '403': 'deleteDiagrams changed by someone other than the owner or a Platform admin', '409': 'another space, or another product of Dispatch, takes mail at that address' } });
  app.patch('/workspaces/:workspace', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author');
    const input = await body(c, z.object({ name: Name.optional(), settings: Settings.optional() }));
    if (input.settings?.deleteDiagrams !== undefined && input.settings.deleteDiagrams !== deleteRule(ws) && !isWorkspaceOwner(p, ws)) throw forbidden('only the space owner and Platform admins decide who may delete diagrams');
    if (input.settings?.journal !== undefined && !isWorkspaceOwner(p, ws)) throw forbidden('only the space owner and Platform admins turn its journal on or off');
    if (input.settings?.steps !== undefined && !isWorkspaceOwner(p, ws)) throw forbidden('only the space owner and Platform admins set who does each step of its work');
    if (input.settings?.lanes !== undefined && !isWorkspaceOwner(p, ws)) throw forbidden('only the space owner and Platform admins set its lanes');
    if (input.settings?.lanes !== undefined && ws.kind === 'personal') throw badRequest("a person's own space has one lane, held by the person's manager, and its settings do not change it (VAN-3155)");
    if (input.settings?.help !== undefined && !isWorkspaceOwner(p, ws)) throw forbidden('only the space owner and Platform admins name its help pages');
    if (input.settings?.help && ws.kind === 'personal') throw badRequest("a person's own space names no help pages: the person's manager reads what they asked there, and nothing else of it (VAN-3155)");
    if (input.settings?.mail !== undefined && !isWorkspaceOwner(p, ws)) throw forbidden('only the space owner and Platform admins name the address it takes mail at');
    if (input.settings?.mail && ws.kind !== 'team') throw badRequest('only a team space takes requests by mail (VAN-3155)');
    if (input.settings?.snooze !== undefined && !isWorkspaceOwner(p, ws)) throw forbidden('only the space owner and Platform admins set its snooze choices');
    if (input.settings?.status !== undefined && !isWorkspaceOwner(p, ws)) throw forbidden('only the space owner and Platform admins say how it is going');
    if (input.settings?.journal !== undefined && ws.kind !== 'team') throw badRequest('a personal space and its restricted area always keep their journal');
    const teamWriters = input.settings?.journalMemberWriters ?? input.settings?.journalTokenWriters;
    if (teamWriters !== undefined && ws.kind !== 'team') throw badRequest("member and token writers are a team journal's settings; a personal journal is written by its owner");
    if (teamWriters !== undefined && !isWorkspaceOwner(p, ws)) throw forbidden('only the space owner and Platform admins decide who writes its journal');
    if (input.settings?.journalBackgroundWriters !== undefined && ws.kind !== 'personal') throw badRequest("background writers is a personal space's setting; a team journal's writers are journalMemberWriters and journalTokenWriters");
    if (input.settings?.journalBackgroundWriters !== undefined && ws.owner_user_id !== p.userId) throw forbidden('only the owner of a personal space lets background runs write its journal');
    const { snooze, status, tags, lanes, help, mail, ...rest } = input.settings ?? {};
    if (tags !== undefined) await spaceTagsAct(ctx, p, who(p), ws.slug, tags);
    const settings: Record<string, unknown> = { ...ws.settings, ...rest, ...(tags?.length ? { tags } : {}) };
    if (tags && !tags.length) delete settings['tags'];
    // The Boards line went with VAN-5073: the board a space once pinned is dropped the next time it changes.
    delete settings['board'];
    if (status !== undefined) {
      // Each part the caller leaves out stays as it was; null or empty clears it.
      const was = statusOf(ws.settings);
      const word = status.word === undefined ? was?.word : (status.word ?? undefined);
      const story = status.story === undefined ? was?.story : status.story || undefined;
      if (word || story) settings['status'] = { ...(word ? { word } : {}), ...(story ? { story } : {}), by: p.userId, on: new Date().toISOString() };
      else delete settings['status'];
    }
    if (lanes === null) delete settings['lanes'];
    else if (lanes !== undefined) {
      await checkLists(ctx, p, lanes, spaceLanes(ws));
      settings['lanes'] = await keptLanes(ctx.db, p.orgId, lanes);
    }
    if (help === null) delete settings['help'];
    else if (help !== undefined) settings['help'] = await keptHelp(ctx.db, ws, help);
    if (mail !== undefined) {
      const address = await keptMail(ctx, ws, mail);
      if (address) settings['mail'] = address;
      else delete settings['mail'];
    }
    if (snooze === null) delete settings['snooze'];
    else if (snooze !== undefined) settings['snooze'] = snooze;
    await ctx.db.query('update workspaces set name = $2, settings = $3 where id = $1', [ws.id, input.name ?? ws.name, JSON.stringify(settings)]);
    // Its areas carry its name, which a person who sees only the area knows it by.
    if (input.name && input.name !== ws.name) await ctx.db.query("update workspaces set name = $2 || ' (' || area_name || ')' where area_of = $1 and owner_user_id is null", [ws.id, input.name]);
    // A new line for misses is held to the ones there already.
    if (input.settings?.searchMisses !== undefined) await queueDetectors(ctx, p.orgId);
    // A promise that moved moves when each open request runs out of time.
    if (lanes !== undefined) await queueTargets(ctx.db, p.orgId, ws.id);
    // Let write, the journal job takes up the turns that waited while its writes would have been refused.
    if (input.settings?.journalBackgroundWriters === 'on' && ws.settings['journalBackgroundWriters'] !== 'on') await turnsSaved(ctx, p.orgId, p.userId);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'workspace.update', surface: p.surface, target: `workspace:${ws.id}`, details: { name: input.name ?? null, settings: input.settings ?? null } });
    return c.json({ id: ws.id, slug: ws.slug, name: input.name ?? ws.name, settings });
  });

  reg.add({ method: 'get', path: '/workspaces/:workspace/lanes', summary: "A space's lanes, highest first: its groups of askers, each with who is in it, its gate, and the working hours it promises an answer and a resolve in (VAN-3155). With person, the lane that person enters there now and that lane's gate, which a product reads before it asks for them. A person reads the lanes of a space they read, and their own lane where they may ask; a module's app reads both for its own space and each space a kind of its lives in", tag: 'workspaces', params: ['workspace'], query: ['person'], auth: 'user', responses: { '200': '{ lanes } or, with person, { person, lane, gate: { weigh, plan, check }, targets: { answer, resolve } }', '400': 'a person who has not signed in', '404': 'no such space, or not one the caller may ask about' } });
  app.get('/workspaces/:workspace/lanes', async (c) => c.json(await lanesAnswer(ctx, principal(c), c.req.param('workspace'), c.req.query('person'))));

  reg.add({ method: 'post', path: '/workspaces/:workspace/archive', summary: 'Archive a team space: kept whole and read-only, out of every list, search, and answer for everyone until a Platform admin restores it (VAN-3077). Its owner and Platform admins only', tag: 'workspaces', params: ['workspace'], auth: 'author', responses: { '200': 'archived', '403': 'not the owner or a Platform admin' } });
  app.post('/workspaces/:workspace/archive', async (c) => {
    const p = principal(c);
    return c.json(await archiveWorkspace(ctx, p, who(p), c.req.param('workspace')));
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/owner', summary: "Hand a team space to a new owner, by email: its owner and Platform admins only. The new owner must have signed in and not be disabled; the old owner keeps it as an author", tag: 'workspaces', params: ['workspace'], body: { owner: 'the new owner\'s email' }, auth: 'user', responses: { '200': '{ slug, owner, from, changed }', '400': 'a personal space, or a person who has not signed in or is disabled', '403': 'not the owner or a Platform admin' } });
  app.put('/workspaces/:workspace/owner', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ owner: z.string().trim().min(1).max(254) }).strict());
    return c.json(await transferOwner(ctx, p, who(p), c.req.param('workspace'), input.owner));
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/leads', summary: "Name or remove a space's leads, by email (VAN-3179): only leads change its kinds, the rules they hold, and its boards' shared views, and every other author proposes a change to them. Its owner leads while they own it. Its owner and Platform admins only; a lead must have signed in and not be disabled", tag: 'workspaces', params: ['workspace'], body: { add: 'emails to name as leads', remove: 'emails to take off' }, auth: 'user', responses: { '200': '{ slug, leads, added, removed }', '400': 'nobody named, a person who has not signed in, or the owner taken off', '403': 'not the owner or a Platform admin' } });
  app.put('/workspaces/:workspace/leads', async (c) => {
    const p = principal(c);
    const Emails = z.array(z.string().trim().min(1).max(254)).max(LEADS_MAX).optional();
    const input = await body(c, z.object({ add: Emails, remove: Emails }).strict());
    return c.json(await setLeads(ctx, p, who(p), c.req.param('workspace'), input));
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/starters', summary: "Give a person or a team the right to start builders in a space, or take it back. Only an author by name holds it, and it ends when they stop being one. Its owner always has it. An author without it asks, and the start waits for a yes. Taking it back holds what they started that no builder is on yet. The space's owner and Platform admins only", tag: 'workspaces', params: ['workspace'], body: { add: 'emails or team:<slug> to give it to', remove: 'emails or team:<slug> to take it from' }, auth: 'user', responses: { '200': '{ slug, starters, added, removed }', '400': 'nobody named, someone who is not an author by name, or the owner taken off', '403': 'not the owner or a Platform admin' } });
  app.put('/workspaces/:workspace/starters', async (c) => {
    const p = principal(c);
    const Subjects = z.array(z.string().trim().min(1).max(254)).max(STARTERS_MAX).optional();
    const input = await body(c, z.object({ add: Subjects, remove: Subjects }).strict());
    return c.json(await setStarters(ctx, p, who(p), c.req.param('workspace'), input));
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/desk', summary: "Say who works a space's service desk (VAN-5108): its agents work the queue, its managers run the desk, and its readers read its numbers. Someone named again moves to the new standing. A space keeps a desk once it names an agent or a manager. An agent and a manager open and answer the space's requests; no standing opens anything else in it. phones is every phone queue whose missed calls are the desk's. The space's owner and Platform admins only", tag: 'workspaces', params: ['workspace'], body: { agents: 'emails or team:<slug> who work the queue', managers: 'emails or team:<slug> who run the desk', readers: 'emails or team:<slug> who read its numbers', remove: 'emails or team:<slug> to take off the desk', phones: "the phone queues' keys in the estate's catalog, the whole list" }, auth: 'user', responses: { '200': '{ slug, people }', '400': 'nobody named, someone named twice, or a space that takes no requests', '403': 'not the owner or a Platform admin' } });
  app.put('/workspaces/:workspace/desk', async (c) => {
    const p = principal(c);
    const People = z.array(z.string().trim().min(1).max(254)).max(DESK_MAX).optional();
    const input = await body(c, z.object({ agents: People, managers: People, readers: People, remove: People, phones: z.array(z.string().trim().min(1).max(200)).max(PHONES_MAX).optional() }).strict());
    return c.json(await setDesk(ctx, p, who(p), c.req.param('workspace'), input));
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/code', summary: "Rename a team space's key code (VAN-3144): every key in it follows, and each key an item held still finds it. Its owner and Platform admins only. 409 for a code other work or a registry holds. A retired code that never named an item is free; one that did answers 409 with details.ends, the old keys taking it would end, until release is true. A personal space and a space that mirrors a tracker keep theirs", tag: 'workspaces', params: ['workspace'], body: { code: '2 to 12 letters and digits, starting with a letter', release: 'true to take a retired code that named items, ending its old keys' }, auth: 'author', responses: { '200': 'slug, code, from, changed, and ended when old keys ended' } });
  app.put('/workspaces/:workspace/code', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ code: z.string().trim().min(1).max(40), release: z.boolean().optional() }).strict());
    return c.json(await renameCode(ctx, p, who(p), c.req.param('workspace'), input.code, input.release === true));
  });

  reg.add({ method: 'get', path: '/workspaces/:workspace/notifications', summary: 'Notifications sent for this space, newest first, with delivery results', tag: 'workspaces', params: ['workspace'], query: ['limit'], auth: 'viewer' });
  app.get('/workspaces/:workspace/notifications', async (c) => {
    const ws = await requireWorkspace(ctx.db, c.get('principal'), c.req.param('workspace'), 'viewer');
    const rows = await listNotifications(ctx, ws.id, Number(c.req.query('limit') ?? 50));
    return c.json({ notifications: rows.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, delivered: n.delivered, createdAt: n.created_at })) });
  });

  reg.add({ method: 'get', path: '/workspaces/:workspace/reviews', summary: 'Nightly reviews of this space, newest first, with per-document scores and drift', tag: 'workspaces', params: ['workspace'], query: ['limit'], auth: 'viewer' });
  app.get('/workspaces/:workspace/reviews', async (c) => {
    const ws = await requireWorkspace(ctx.db, c.get('principal'), c.req.param('workspace'), 'viewer');
    const rows = await listReviews(ctx, ws.id, Number(c.req.query('limit') ?? 30));
    return c.json({ reviews: rows.map((r) => ({ id: r.id, startedAt: r.started_at, finishedAt: r.finished_at, documents: r.documents, errors: r.errors, scoreDelta: r.score_delta, driftDelta: r.drift_delta, changed: r.summary.changed, summary: r.summary.documents })) });
  });

  reg.add({ method: 'post', path: '/workspaces/:workspace/grants', summary: 'Grant filer, stakeholder, viewer, or author to a user, a team, or the org; the grant is hand-set, and the scope tree never takes it back (VAN-2015). A filer files requests into the space and opens nothing else in it (VAN-2027); a stakeholder also reads its open requests and its roadmap in the public view (VAN-3155)', tag: 'workspaces', params: ['workspace'], body: { role: 'filer|stakeholder|viewer|author', subjectKind: 'user|team|org', subjectId: 'user id, team id, or org id' }, auth: 'author', responses: { '201': 'created' } });
  app.post('/workspaces/:workspace/grants', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author', { over: 'membership' });
    alone(ws);
    const input = await body(c, z.object({ role: MemberSchema.shape.role, subjectKind: z.enum(['user', 'team', 'org']), subjectId: z.string().min(1) }));
    const exists = input.subjectKind === 'org' ? input.subjectId === p.orgId : await maybe(ctx.db, `select id from ${input.subjectKind === 'user' ? 'users' : 'teams'} where id = $1 and org_id = $2`, [input.subjectId, p.orgId]);
    if (!exists) throw badRequest(`${input.subjectKind} ${input.subjectId} not found`);
    await ctx.db.transaction((tx) => setRole(tx, ws, input.subjectKind, input.subjectId, input.role));
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'grant.set', surface: p.surface, target: `workspace:${ws.id}`, details: { ...input } });
    const row = await maybe<{ id: string }>(ctx.db, `select id from ${isFilerRole(input.role) ? 'filers' : 'grants'} where workspace_id = $1 and subject_kind = $2 and subject_id = $3`, [ws.id, input.subjectKind, input.subjectId]);
    return c.json({ id: row!.id, ...input }, 201);
  });

  reg.add({ method: 'delete', path: '/workspaces/:workspace/grants/:grant', summary: 'Remove a grant or a filer', tag: 'workspaces', params: ['workspace', 'grant'], auth: 'author', responses: { '204': 'removed' } });
  app.delete('/workspaces/:workspace/grants/:grant', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author', { over: 'membership' });
    // A filer's row is removed by its id here too (VAN-2027).
    const rows = await ctx.db.query('with g as (delete from grants where workspace_id = $1 and id = $2 returning id), f as (delete from filers where workspace_id = $1 and id = $2 returning id) select id from g union all select id from f', [ws.id, c.req.param('grant')]);
    if (!rows.length) throw notFound('grant');
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'grant.remove', surface: p.surface, target: `workspace:${ws.id}`, details: { grantId: c.req.param('grant') } });
    return c.body(null, 204);
  });

  app.route('/', mirrorRoutes(ctx, reg));
  app.route('/', areaRoutes(ctx, reg));
  return app;
}
