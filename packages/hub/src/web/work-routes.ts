/**
 * The work pages' data: the Work tab's model and the page of one item at
 * /w/:workspace/work/:key. Both read through the tracking verbs, so a
 * person named on an item sees the same item an agent or a module would,
 * and a person who may not see it is answered as if it did not exist.
 */
import { namedIn, namedList } from '../identity/linked.ts';
import { ownersOf, sharersOf } from '../scopes/owning.ts';
import { requestForm } from './request-model.ts';
import { askedAbout } from './thing-page.ts';
import { spaceTags } from '../tracking/tags.ts';
import { askedGot } from '../review/asked.ts';
import { itemHref } from './item-href.ts';
import { startOffer } from '../sprout/item-start.ts';
import { runsWait } from '../sprout/run-waits.ts';
import { buildsFor, startAhead, startsWork } from '../tracking/start.ts';
import { startingOf } from '../tracking/starting.ts';
import { stepJob } from '../tracking/plan-ready.ts';
import { alignmentOn } from '../tracking/align.ts';
import { isWorked } from '../tracking/worked.ts';
import { maySendNotes } from '../tracking/note-mail.ts';
import { owedBy } from '../tracking/messages.ts';
import { shownDocument } from '../access/narrowing.ts';
import { snoozedFor } from '../desk/snooze.ts';
import { programPartText, programThing } from '../program/thing.ts';
import { programModel, statusModel } from './text-page.ts';
import { analyticsHref, analyticsModel, analyticsView } from './analytics-page.ts';
import { sendPage } from './app-page.ts';
import { timeModel } from './time-model.ts';
import { timesheetThing } from '../time/text.ts';
import { timeSetting } from '../time/settings.ts';
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces, requireWorkspace } from '../authz.ts';
import { placeHref } from './goals-place-model.ts';
import { MINE_CUT, SPACE_CUT } from '../tracking/goals-place.ts';

import { maybe } from '../db/db.ts';
import { HttpError, unauthorized } from '../http.ts';
import { spaceName } from './library.ts';
import { documentHome } from '../shared/facts.ts';
import { stateRead } from '../tracking/state-read.ts';
import { turnsAhead } from '../tracking/turn-reads.ts';
import { findItem, findReadable, notesAsAsker, type Found } from '../tracking/access.ts';
import { claimHolds } from '../tracking/liveness.ts';
import { scoreOf } from '../friction/read.ts';
import { findersOf } from '../friction/finders.ts';
import { frictionModel } from './friction-page.ts';
import { pagePoints } from '../friction/point-text.ts';
import { lastWord } from '../tracking/built-on.ts';
import { showcasePath } from '../tracking/showcase-rules.ts';
import { asksNote, membersOf, openMoves } from '../tracking/gate.ts';
import { isInbox } from '../tracking/triage-states.ts';
import { barredApprovals, evidenceRows } from './work-evidence.ts';
import { outcomeOf } from '../desk/other-end.ts';
import { shippedState } from '../desk/panel.ts';
import { isOwner } from '../tracking/owner.ts';
import { readinessOf } from '../tracking/item-facts.ts';
import { flowHref } from './flow-page.ts';
import { bodyOf, cardOf, find, people } from '../tracking/read.ts';
import { removableFiles } from '../tracking/detach.ts';
import { relatedOf } from '../tracking/related.ts';
import { CHART_NOTE, partsModel } from './item-tree.ts';
import { planPageOf } from './plan-page.ts';
import { isPlan } from '../tracking/plans.ts';
import { classOf, kindNamed, kindSlug, kindsIn, rootOf, type KindRow, linesUp } from '../tracking/kinds.ts';
import { KEY_SHAPE } from '../tracking/keys.ts';
import { taskKindIn } from '../tracking/projects.ts';
import { startersOf } from '../tracking/stamp.ts';
import { isRequest } from '../tracking/risk.ts';
import { placesToAsk, requestDoor } from '../tracking/request-door.ts';
import { draftFor } from '../tracking/request-drafts.ts';
import { publicItem, requestSide } from './public-item.ts';
import { itemUrl } from './work-page.ts';
import { draftPlanOf, goLeadOf } from './item-go.ts';
import { heldAt } from '../tracking/held-up.ts';
import type { ItemPageModel } from './item-page.ts';
import { restsOf } from './rests.ts';
import { itemLock } from './item-lock.ts';
import { goSteps, ITEM_PAGE_PARTS, parentTurn } from './item-parent.ts';
import { featureRows, oneWork } from './item-crossing.ts';
import { startView } from './item-start.ts';
import { itemModel } from './item-model.ts';
import { epicRoute } from './epic-route.ts';
import { commentShown } from '../page-comments/work.ts';
import { itemAgents } from './item-runs-data.ts';
import { pressRules } from '../tracking/rule-pass.ts';
import { timelineOf } from './item-timeline.ts';
import { itemTalk } from './item-notes.ts';
import { lastVisit } from './recent.ts';
import { READINGS_MAX, historyOf, isGoal, readingsOf } from '../tracking/goal.ts';
import { sightOf } from '../tracking/goal-sight.ts';
import { attestRefusal } from '../tracking/attest.ts';
import { goalsView } from '../tracking/goals-view.ts';
import { goalsModel } from './goal-view.ts';
import { packModel } from './goal-pack-view.ts';
import { packOf } from '../tracking/goal-pack.ts';
import { roundYear } from '../tracking/goal-checkpoint.ts';
import { dayOf } from '../day.ts';
import { approvalModel, sourceName } from './approval-model.ts';
import { whyAsked } from './approval-work.ts';
import { keptApproval } from '../catalog/waits.ts';
import { keysIn, type RoadmapLook } from '@vantage/model';
import { linksFor } from '../text/links.ts';
import { keysOf } from './decisions-page.ts';
import { runQuery } from '../tracking/query-read.ts';
import { savedQuery } from '../tracking/saved-query.ts';
import { parseQuery } from '../tracking/query.ts';
import { queryPage } from './query-page.ts';
import { workTabModel } from './work-model.ts';
import type { QuestionKind } from './item-tree.ts';
import { deskOf } from './item-desk.ts';
import { frontierOf } from '../tracking/frontier.ts';
import { stepsOf } from '../forecast/steps.ts';
import { itemPlan } from '../tracking/schedule.ts';
import { runSheet, shownSheet } from './item-run.ts';
import { footingChanges } from '../tracking/footing-changes.ts';
import { approvalOn, approvalSays } from '../tracking/approval-read.ts';
import { askedOutside } from '../tracking/align-read.ts';
import { levelOf, shownStates } from '../tracking/steps.ts';
import type { KindSetup } from './space-settings-parts.ts';
import { statusOutline, statusThing } from '../status/write.ts';
import { insightView } from './insight-view.ts';
import { isInsight } from '../insights/insight.ts';
import { scopeNamed, scopeText } from '../scopes/repo.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { desksOf, works } from '../service-desk/roster.ts';
import { ticketPage } from './ticket-page.ts';
import { nameOf } from './people.ts';
import { DESK_PAGE } from './service-desk-page.ts';

/** An item's scope as a person says it, from the tree; undefined for none, or one the tree does not hold. */
/** The space's task list as the item page offers it for a question: its address, and the move from its first state to done. */
const questionOffer = (k: KindRow | undefined): QuestionKind | undefined => {
  if (!k) return undefined;
  const answer = k.definition.moves.find((m) => m.from === k.definition.states[0]?.id && classOf(k.definition, m.to) === 'done');
  return { address: k.address, ...(answer ? { answer: { from: answer.from, to: answer.to } } : {}) };
};

const scopeWords = async (ctx: AppContext, orgId: string, id: string | null): Promise<string | undefined> => {
  const s = id ? await scopeNamed(ctx.db, orgId, id) : undefined;
  return s && scopeText(s);
};

/** Each kind the workspace defines, as its Settings tab lists it: its flow, the file that keeps it, and its count. */
export async function kindSetup(ctx: AppContext, p: Principal, workspace: string, kinds: readonly KindRow[]): Promise<KindSetup[]> {
  const docs = await ctx.dbRead.query<{ id: string; slug: string }>('select id, slug from documents where id = any($1::text[])', [kinds.map((k) => k.document_id).filter((x): x is string => !!x)]);
  const slugOf = new Map(docs.map((d) => [d.id, d.slug]));
  const counts = (await find(ctx, p, { kinds: kinds.map((k) => k.address), countBy: 'kind' })).counts ?? {};
  return kinds.map((k) => {
    const doc = k.document_id ? slugOf.get(k.document_id) : undefined;
    return { address: k.address, name: k.name, flow: flowHref(workspace, k.address), ...(doc ? { document: `/w/${encodeURIComponent(workspace)}/${encodeURIComponent(doc)}` } : {}), items: counts[k.address] ?? 0, ...(isRequest(k.definition) ? { door: true as const } : {}), ...(isGoal(k.definition) ? { goal: true as const } : {}) };
  });
}

/** Whom the reader names to stop the agent run that claims an item: themselves, or, as an author, the person it works for (VAN-3080). */
async function stopsFor(ctx: AppContext, p: Principal, f: Found): Promise<string | undefined> {
  const c = f.item.claim;
  if (!c?.agentId || !(await claimHolds(ctx.dbRead, p.orgId, c))) return undefined;
  if (c.userId === p.userId) return 'me';
  if (f.caller.role !== 'author') return undefined;
  return (await maybe<{ email: string | null }>(ctx.dbRead, 'select email from users where id = $1', [c.userId]))?.email ?? undefined;
}

export function workRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  // One approval that waits on the reader in another system (VAN-5013), as last read.
  app.get('/approval', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const key = c.req.query('key') ?? '';
    const found = key ? await keptApproval(ctx, p, key) : undefined;
    return sendPage(ctx, c, { title: found?.title ?? 'Approval', place: { kind: 'inbox' }, crumbs: [{ label: 'Inbox', href: '/inbox' }, { label: found ? sourceName(found.source) : 'Approval' }], view: { kind: 'approval', approval: approvalModel(found, found && (await whyAsked(ctx, p, found))) } });
  });

  // A saved query opened by its link (VAN-3042): its items as the person who opens it may see them, drawn as the Work list.
  app.get('/queries/:slug', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const slug = c.req.param('slug');
    const q = await savedQuery(ctx, p, slug);
    // A link made before named a look: the roadmap was the timeline.
    const { look, ...asked } = c.req.query();
    const legacy = look === 'roadmap' ? 'timeline' : look === 'flow' || look === 'list' ? look : undefined;
    const m = await workTabModel(ctx, p, [], { ...asked, ...(legacy && !asked['view'] ? { view: legacy } : {}) }, { saved: q });
    const spaces = await accessibleWorkspaces(ctx.db, p);
    const shared = q.space ? spaces.find((w) => w.slug === q.space) : undefined;
    // A query of one kind opens on that kind's Work tab too.
    const named = parseQuery(q.text).clauses.filter((x) => x.field === 'kind' && !x.not).flatMap((x) => x.value.split(','));
    const kind = named.length === 1 ? await kindNamed(ctx.db, p.orgId, named[0]!.toUpperCase()) : undefined;
    const home = kind ? spaces.find((w) => w.id === kind.workspace_id) : undefined;
    const board = kind && home ? `/w/${encodeURIComponent(home.slug)}?tab=work&query=${encodeURIComponent(`kind: ${kind.address} saved: ${slug}`)}` : undefined;
    const page = queryPage(q, m, { ...(shared ? { space: { name: spaceName(shared, p.userId), href: `/w/${encodeURIComponent(shared.slug)}` } } : {}), ...(board ? { board } : {}) });
    return sendPage(ctx, c, { title: q.name, place: { kind: 'work' }, crumbs: [{ label: q.name }], view: { kind: 'query', ...page } });
  });

  // A space's front door (VAN-3029, VAN-3103): its members and filers file a request at /request/<space>, the space's one
  // request kind; /request/<PREFIX> names the kind itself. Prefixes and workspace slugs share one namespace, so neither shadows the other.
  app.get('/request/:at', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const door = await requestDoor(ctx, p, c.req.param('at'));
    // A draft the reader kept fills the form (VAN-3155 point 14); one already sent opens the request it became.
    const kept = c.req.query('draft');
    const draft = kept ? await draftFor(ctx, p, kept) : undefined;
    if (draft && 'key' in draft) return c.redirect(itemHref(draft.workspace, draft.key));
    return sendPage(ctx, c, { title: door.kind.name, place: { kind: 'work' }, crumbs: [{ label: door.kind.name }], view: { kind: 'request', form: await requestForm(ctx, p, door), ...(draft && draft.kind === door.kind.address ? { draft } : {}), ...(await askedAbout(ctx, p, draft ? draft.about : c.req.queries('about'))) } });
  });

  // The door that names no space (VAN-3155 point 6): the words say where a request belongs, and the asker may pick another.
  app.get('/request', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    return sendPage(ctx, c, { title: 'New request', place: { kind: 'work' }, crumbs: [{ label: 'New request' }], view: { kind: 'request', places: await placesToAsk(ctx, p), ...(await askedAbout(ctx, p, c.req.queries('about'))) } });
  });

  // A scope's status update (VAN-3031), as the text space answers it.
  app.get('/status/:scope', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = c.req.param('scope');
    const thing = await statusThing(ctx, p, at);
    const editions = (await statusOutline(ctx, p, at)).split('\n').slice(1).map((l) => l.trim());
    return sendPage(ctx, c, { title: thing.address, place: { kind: 'work' }, crumbs: [{ label: thing.address }], view: { kind: 'text', ...statusModel(thing.address, thing.text, editions, await linksFor(ctx, p, keysOf(thing.text))) } });
  });

  // A style's builder (VAN-3034): its stewards edit and publish it; anyone who reads its workspace sees it read only.
  app.get('/styles/:workspace/:doc', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    const d = await shownDocument(ctx.db, p, ws.id, c.req.param('doc'));
    if (!d) throw new HttpError(404, 'document not found');
    return sendPage(ctx, c, { title: `${d.name}: style`, place: { kind: 'workspace', slug: ws.slug }, node: 'docs', crumbs: [{ label: spaceName(ws, p.userId), href: `/w/${encodeURIComponent(ws.slug)}` }, { label: d.name }, { label: 'Style' }], view: { kind: 'style', address: `${ws.slug}/${d.slug}`, title: d.name } });
  });

  // A program's card (VAN-0003), as the text space answers it, and one part whole with ?part=.
  app.get('/program/:scope', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const id = c.req.param('scope');
    const part = c.req.query('part') || undefined;
    const text = part ? await programPartText(ctx, p, id, part) : (await programThing(ctx, p, id)).text;
    return sendPage(ctx, c, { title: `program/${id}`, place: { kind: 'work' }, actions: [{ label: 'Pin to dashboard', icon: 'pin', act: `pin:program:${encodeURIComponent(id)}` }], crumbs: part ? [{ label: `program/${id}`, href: `/program/${encodeURIComponent(id)}` }, { label: part }] : [{ label: `program/${id}` }], view: { kind: 'text', ...programModel(id, text, part, await linksFor(ctx, p, keysOf(text))) } });
  });

  // Analytics (VAN-3081): a week of counted facts at any zoom, as analytics/<zoom> answers it.
  app.get('/analytics/:id', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const id = c.req.param('id');
    const v = await analyticsView(ctx, p, id, c.req.query('p') || undefined);
    const title = `Analytics: ${v.answer.zoom.name}`;
    return sendPage(ctx, c, { title: `analytics/${id}`, place: { kind: 'analytics' }, crumbs: [{ label: title }], view: { kind: 'analytics', title, analytics: analyticsModel(v, analyticsHref()) } });
  });

  // A person's friction score (VAN-3196), as friction answers it, drawn.
  app.get('/friction', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const s = await scoreOf(ctx.dbRead, p.orgId, p.userId);
    const friction = frictionModel(s, await findersOf(ctx, p), await pagePoints(ctx, p.orgId, s.days, false));
    return sendPage(ctx, c, { title: 'friction', place: { kind: 'analytics' }, crumbs: [{ label: 'Friction' }], view: { kind: 'friction', friction } });
  });

  // A timesheet (VAN-3095): the week or month timesheet/<period> answers, drawn; ?person= reads another person's, for whoever may.
  app.get('/time/:period?', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const person = c.req.query('person') || undefined;
    const t = await timesheetThing(ctx, p, c.req.param('period') || undefined, person);
    const setting = await timeSetting(ctx.dbRead, p.orgId);
    const categories = setting.categories.map((x) => ({ id: x.id, name: x.name }));
    const view = timeModel({ t, own: t.sheet.userId === p.userId, submitOn: setting.submit.on && !!setting.submit.endpoint, ...(person ? { person } : {}), today: dayOf(), categories });
    return sendPage(ctx, c, { title: 'Timesheet', place: { kind: 'other' }, crumbs: [{ label: 'Timesheet' }], view: { kind: 'time', ...view } });
  });

  app.get('/w/:workspace/work/:key', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    // A list's address, as an agent reads it, opens the list.
    if (!KEY_SHAPE.test(c.req.param('key')) && (await kindNamed(ctx.db, p.orgId, c.req.param('key'), c.req.param('workspace')))) return c.redirect(`/w/${encodeURIComponent(c.req.param('workspace'))}?tab=work&kind=${encodeURIComponent(c.req.param('key'))}`);
    const f = await findReadable(ctx, p, c.req.param('key'));
    const ws = await workspaceById(ctx.db, f.item.workspaceId);
    // An item is read from the workspace that holds its kind, under the key it has now; an old or hand-made link is sent there (VAN-3144).
    if (ws && (ws.slug !== c.req.param('workspace') || f.item.key !== c.req.param('key'))) return c.redirect(`${itemUrl(ws.slug, f.item.key)}${new URL(c.req.url).search}`);
    // Who reads an item in public alone reads its public view (VAN-3155), a page of its own that asks nothing else of the item. A stakeholder's crumbs lead back to the space's queue.
    if (f.publicly) {
      const ask = await publicItem(ctx, p, f);
      const staked = f.caller.stakes && ws ? { label: f.caller.stakes, href: `/w/${encodeURIComponent(ws.slug)}` } : undefined;
      return sendPage(ctx, c, { title: `${ask.key} ${ask.title}`, place: staked ? { kind: 'workspace', slug: ws!.slug } : { kind: 'other' }, crumbs: [...(staked ? [staked] : []), { label: f.kind.name }, { label: ask.key }], view: { kind: 'asked', ask } });
    }
    // Who works its desk opens a ticket on its talk (VAN-5108); the item's own page is `?all=1`.
    const ticket = ws && c.req.query('all') === undefined ? await ticketPage(ctx, p, f, ws) : undefined;
    if (ticket) return sendPage(ctx, c, { title: ticket.title, place: { kind: 'service-desk' }, crumbs: [{ label: 'Desk', href: DESK_PAGE }, { label: nameOf(ticket.row.who ?? ticket.key) }], view: { kind: 'ticket', ...ticket } });
    // A plan opens on its work (VAN-3211); its item page, with its history and its fields, is `?as=item`.
    if (isPlan(f.kind.definition) && c.req.query('as') !== 'item') {
      const workspace = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === f.item.workspaceId);
      if (!workspace) throw new HttpError(404, `no item ${f.item.key} that you may see`);
      const name = spaceName(workspace, p.userId);
      const view = await planPageOf(ctx, p, f, { slug: workspace.slug, name });
      const crumbs = [
        { label: name, href: `/w/${encodeURIComponent(workspace.slug)}` },
        { label: f.kind.name === 'Plan' ? 'Plans' : f.kind.name, href: `/w/${encodeURIComponent(workspace.slug)}?tab=work&kind=${encodeURIComponent(kindSlug(f.kind))}` },
        { label: f.item.title },
      ];
      return sendPage(ctx, c, { title: f.item.title, place: { kind: 'workspace', slug: workspace.slug }, node: `work:${f.kind.address}`, crumbs, view: { kind: 'plan', ...view } });
    }
    // The page folds the item's turn and its parent's, so what both ask is read ahead, together.
    const parentId = f.item.links.find((l) => l.rel === 'part-of')?.target;
    const above = parentId ? await stateRead(ctx.db, parentId) : undefined;
    if (above) await turnsAhead(ctx, [f.item, above]);
    // The page lists every part the reader may see, up to the most one page draws.
    // Its alignment is the one the card read, so asked after the card it costs no read of its own.
    const card = await cardOf(ctx, p, f, ITEM_PAGE_PARTS);
    const alignment = await alignmentOn(ctx.dbRead, f.item);
    // Shape this is for its owner, on an open item whose kind takes parts; once handed off to be charted, the page says it waits (VAN-0007).
    const chartable = !!f.kind.definition.parts.length && !card.goal && f.item.class !== 'done' && f.item.class !== 'parked' && f.item.owner?.kind === 'user' && f.item.owner.id === p.userId && !f.locked;
    const charting = chartable && f.item.delegate !== null && (await lastWord(ctx.db, f.item.id)).next === CHART_NOTE;
    const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
    const builds = buildsFor(p, f);
    // An open item with open parts: its own schedule, which its page groups them by.
    const split = card.related.partsDone < card.related.partsTotal && !card.goal && card.class !== 'done' && card.class !== 'parked';
    // An epic says where it fits in the plan: what comes before it, and what comes after.
    const splits = !parentId && card.related.partsTotal > 0 && !card.goal && card.class !== 'parked';
    const [route, tl, files, body, working, locked, ahead, plan, from, waits, since, named, rests, features] = await Promise.all([splits ? epicRoute(ctx, p, f) : undefined, timelineOf(ctx, f), removableFiles(ctx, p, f), bodyOf(ctx, f.item), itemAgents(ctx, p, f, f.caller.role === 'author'), itemLock(ctx, p, f), builds ? startAhead(ctx, p, f) : undefined, split ? itemPlan(ctx, p, f) : undefined, commentShown(ctx, p, f.item.id), runsWait(ctx.dbRead, p, [f.item.id]), lastVisit(ctx, p.userId, 'item', f.item.id), namedIn(ctx, p, p.orgId, f.item.id).then((n) => namedList(ctx, p, n.sources, f.item.workspaceId)), restsOf(ctx, p, f.item), oneWork(card, isInsight(f.kind.definition)) ? featureRows(ctx, p, card) : undefined]);
    const talk = await itemTalk(ctx, p, f, tl);
    // The lifecycle is drawn in the kind's own file, or in the file of the kind it builds on. One laid from changes has no view to open; its flow page draws it.
    const drawn = f.kind.definition.drawnIn;
    const drawer = drawn.kind ? await kindNamed(ctx.db, p.orgId, drawn.kind, f.kind.address.slice(0, f.kind.address.indexOf('/'))) : undefined;
    const lifecycleDoc = await documentHome(ctx.db, p.orgId, drawer?.document_id ?? f.kind.document_id);
    const workspace = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === f.item.workspaceId);
    const lifecycleUrl = drawn.shipped || drawn.changed || drawer?.definition.drawnIn.changed || !lifecycleDoc ? undefined : `/w/${encodeURIComponent(lifecycleDoc.ws)}/${encodeURIComponent(lifecycleDoc.slug)}#${encodeURIComponent(drawn.view)}`;
    const moves = openMoves(f.kind.definition, f.item, f.caller, members);
    const insight = isInsight(f.kind.definition) ? await insightView(ctx, f, ws?.slug ?? c.req.param('workspace'), body, moves.some((o) => o.to === 'dismissed')) : undefined;
    const ends = working.runs.rounds.flatMap((r) => (r.end ? [r.end] : []));
    const keys = await linksFor(ctx, p, [...keysOf(body, alignment?.brief ?? '', alignment?.line?.ref ?? '', ...ends.flatMap((e) => (e.summary ? [e.summary] : [])), working.runs.question?.text ?? ''), ...talk.keys, ...keysIn(...ends.flatMap((e) => (e.evidence ?? []).flatMap((x) => x.proof)), card.parent ?? '', ...Object.values(card.labels).map(String), ...(card.outlook?.waits.map((w) => w.key) ?? []), ...(card.proposal?.evidence ?? [])), ...(card.proposal ? keysOf(card.proposal.reason ?? '', ...card.proposal.cards.flatMap((x) => [x.lead ?? '', x.rest ?? ''])) : [])]);
    const def = f.kind.definition;
    const author = f.caller.role === 'author';
    const open = f.item.class !== 'done' && f.item.class !== 'parked';
    const shown = new Set(shownStates(def, levelOf('check', def.steps, f.caller.steps)).map((x) => x.id));
    const up = card.related.chain[card.related.chain.length - 1];
    const parent = up && parentId ? await parentTurn(ctx, p, parentId) : undefined;
    // Only an item in its kind's inbox can be a request that waits on an answer, so no other page pays for the read.
    const incoming = isInbox(def, f.item.state) && (await readinessOf(ctx.dbRead, f.item.id)) === 'incoming';
    // An open item says whether it can start and what stops it; a goal measures and has none. Work not yet started
    // says so every time, as its card's headline. Work under way with no parts, no parent, no wait, and no line
    // limit has nothing before it, so the page reads nothing for it.
    const [blockers, heldUp] = await Promise.all([
      !card.goal && (f.item.class === 'not-started' || (f.item.class === 'in-progress' && (card.related.partsTotal || linesUp(f.kind.definition) || f.item.links.some((l) => l.rel === 'part-of' || l.rel === 'waits-on'))))
        ? startView(ctx, p, f)
        : undefined,
      f.item.class === 'not-started' ? heldAt(ctx, p, f.item.key) : undefined,
    ]);
    const desk = open && isRequest(def) ? await deskOf(ctx, p, f, { edits: author && !card.mirrored && !f.locked, clock: !!card.targets?.some((t) => t.state === 'waiting') }) : undefined;
    const page: ItemPageModel = {
      card,
      route,
      desk,
      changed: card.stale ? await footingChanges(ctx, p, f.item) : undefined,
      parent,
      features,
      blockers,
      keys,
      body,
      moves,
      // A state the space's check hides (In review at proof, VAN-3154) is left off the path, unless the item stands in it.
      lifecycle: { states: def.states.filter((s) => shown.has(s.id) || s.id === f.item.state).map((s) => ({ id: s.id, text: s.text ?? s.id, class: s.class, ...(s.rest || s.aside ? { side: true as const } : {}), ...(isInbox(def, s.id) ? { inbox: true as const } : {}) })), at: f.item.state },
      incoming: incoming || undefined,
      approval: approvalSays(await approvalOn(ctx.dbRead, f.item)),
      weighs: (incoming && (await askedOutside(ctx.dbRead, f.item.id))) || undefined,
      mover: card.moving?.kind === 'person' && card.moving.who !== p.userId ? { name: (await people(ctx, [card.moving.who])).get(card.moving.who) ?? 'Someone else', checks: def.moves.some((x) => x.from === f.item.state && x.step === 'check') } : undefined,
      talk,
      since,
      write: author || notesAsAsker(f) ? { as: isRequest(def) ? (notesAsAsker(f) ? 'own' : 'asks') : 'note', ...(desk?.who ? { ask: true as const } : {}), ...(author && open ? { reach: (await outcomeOf(ctx, f, { type: 'noted' }, 'note')).before } : {}), ...(author && !isRequest(def) && working.runs.rounds.length ? { to: 'run' as const } : {}), ...(maySendNotes(ctx, f) ? { mails: true as const } : {}) } : undefined,
      files,
      showcaseFile: f.item.showcase?.verdict === 'made' ? f.item.showcase.fileId : undefined,
      showcaseAsk: card.goal || card.proposal || f.item.class === 'parked' || !(f.caller.role === 'author' || f.item.showcase?.ask) ? undefined : { ...(f.item.showcase?.ask ? { asked: f.item.showcase.ask.audience ? { audience: f.item.showcase.ask.audience } : {} } : {}), may: f.caller.role === 'author' && !card.mirrored },
      author: f.caller.role === 'author',
      got: await askedGot(ctx, p, f),
      held: f.item.holders.includes(p.userId),
      watching: f.item.watchers.includes(p.userId),
      snoozed: (await snoozedFor(ctx.dbRead, p, [f.item.key])).get(f.item.key),
      lifecycleUrl,
      shipped: f.kind.definition.drawnIn.shipped,
      // The owner of a proposal accepts the changes they check: a move open to them to its done state.
      accepts: openMoves(f.kind.definition, f.item, f.caller, members).some((o) => classOf(f.kind.definition, o.to) === 'done'),
      evidence: evidenceRows(f.item.links),
      barred: barredApprovals(f.kind.definition, f.item, f.caller, members),
      flowUrl: ws ? flowHref(ws.slug, f.kind.address) : undefined,
      // A goal takes a goal of any kind as a part (VAN-3085); its own kind is the one to offer.
      placed: def.labels.some((l) => l.name === 'feature') ? { edit: f.caller.role === 'author' && !card.mirrored } : undefined,
      choices: f.caller.role === 'author' && !card.mirrored ? def.labels.flatMap((l) => (l.type === 'choice' && l.choices?.length ? [{ name: l.name, title: l.title ?? l.name, choices: l.choices, ...(l.several ? { several: true } : {}), ...(l.hints ? { hints: l.hints } : {}) }] : [])) : undefined,
      sharers: f.caller.role === 'author' && !card.mirrored && !f.locked && !card.goal && (card.related.partsTotal || Object.keys(card.shares).length) ? sharersOf(await ownersOf(ctx.dbRead, p.orgId)) : undefined,
      tags: await spaceTags(ctx.db, f.item.workspaceId),
      partKinds: card.goal ? [f.kind.address, ...f.kind.definition.parts] : f.kind.definition.parts,
      // An outcome being charted waits on its unknowns before it has parts; its frontier starts with them.
      frontier: (card.related.partsTotal || f.item.links.some((l) => l.rel === 'waits-on')) && !card.goal ? await frontierOf(ctx, p, f) : undefined,
      chart: chartable && !charting ? f.item.events : undefined,
      charting: charting || undefined,
      findsProof: isWorked(def) && owedBy(f.item) === p.userId && f.item.class !== 'parked' && f.item.grade !== 'proven' ? true : undefined,
      stamp: card.related.partsTotal && !card.goal && f.caller.role === 'author' && !f.locked ? { starter: startersOf(ws?.settings ?? {}).includes(f.item.id) } : undefined,
      presses: f.caller.role === 'author' && !f.locked ? await pressRules(ctx.dbRead, p.orgId, f.kind) : undefined,
      steps: card.related.partsTotal && !card.goal ? await stepsOf(ctx, p, f) : undefined,
      ...(plan ? { plan, run: await shownSheet(ctx.dbRead, p.orgId, runSheet(plan.schedule, f.item.key, card.holders[0])) } : {}),
      go: f.item.class === 'done' || f.item.class === 'parked' ? undefined : await goLeadOf(ctx, p, f),
      // Read where writes land: the page reads this right after its own start. An item with no go of its own costs no read.
      starting: f.item.go && !f.item.holders.length ? (await startingOf(ctx, ctx.db, p.orgId, [f.item.id])).get(f.item.id)?.starting : undefined,
      draftPlan: f.item.class === 'not-started' ? await draftPlanOf(ctx, p, f) : undefined,
      heldUp,
      questionKind: f.caller.role === 'author' && !isRequest(def) ? questionOffer(taskKindIn(await kindsIn(ctx.db, p.orgId, [f.item.workspaceId]))) : undefined,
      fenced: f.caller.fenced ? { approves: !!card.plan?.ready && openMoves(f.kind.definition, f.item, { ...f.caller, fenced: undefined }, members).some((o) => o.to === card.plan?.to) } : undefined,
      stops: await stopsFor(ctx, p, f),
      scopeText: await scopeWords(ctx, p.orgId, f.item.scope),
      insight,
      agents: working,
      waits: waits.get(f.item.id),
      start: await startOffer(ctx, p, f),
      builds: builds || undefined,
      ahead,
      locked,
      ...(startsWork(f) ? { code: true as const } : {}),
      step: f.caller.role === 'author' && !f.locked ? stepJob(f.kind.definition, f.item.state) : undefined,
      alignment,
      reader: p.userId,
      me: (await people(ctx, [p.userId])).get(p.userId),
      feedback: !f.locked && isOwner(f.item.owner, f.caller) && shippedState(f.kind.definition, f.item.state) ? true : undefined,
      task: rootOf(f.kind.definition) === 'task' || undefined,
      root: rootOf(f.kind.definition) ?? undefined,
      yourSteps: await goSteps(ctx, p, f),
      from,
      doneTo: moves.find((o) => classOf(f.kind.definition, o.to) === 'done' && !asksNote(o.needs))?.to,
      ...(card.goal
        ? {
            goalPage: {
              history: await historyOf(ctx.dbRead, f.item),
              attestations: (await readingsOf(ctx.dbRead, f.item.id, { limit: READINGS_MAX })).rows.filter((r) => r.part === 'attested').map((r) => ({ at: r.at, points: r.value, ...(r.note ? { note: r.note } : {}) })),
              attests: f.caller.role === 'author' && !f.locked && attestRefusal(p, f.item) === undefined,
              sight: await sightOf(ctx, p, f.item),
            },
          }
        : {}),
    };
    const side = await requestSide(ctx, p, f, moves, card.jobs ?? []);
    // Someone who works this desk and is no member of its space came from the Desk, and goes back there.
    const onDesk = !workspace && (await desksOf(ctx.dbRead, p)).some((d) => d.id === f.item.workspaceId && works(d));
    const crumbs = workspace ? [{ label: spaceName(workspace, p.userId), href: `/w/${encodeURIComponent(workspace.slug)}` }, { label: f.kind.name, href: `/w/${encodeURIComponent(workspace.slug)}?tab=work&kind=${encodeURIComponent(kindSlug(f.kind))}` }, { label: card.key }] : [...(onDesk ? [{ label: 'Desk', href: DESK_PAGE }] : []), { label: card.key }];
    return sendPage(ctx, c, { title: `${card.key} ${card.title}`, place: workspace ? { kind: 'workspace', slug: workspace.slug } : { kind: onDesk ? 'service-desk' : 'home' }, node: `work:${f.kind.address}`, crumbs, ...(workspace ? { recent: { kind: 'item' as const, id: f.item.id, label: card.key, title: card.title, href: itemHref(workspace.slug, card.key), space: workspace.slug, at: new Date().toISOString() } } : {}), ...(f.item.showcase?.verdict === 'made' ? { actions: [{ label: 'Open its showcase', icon: 'book', href: showcasePath(ws?.slug ?? c.req.param('workspace'), f.item.key) }] } : {}), view: { kind: 'item', item: itemModel(workspace, page), ...(side ? { ask: side } : {}), ...(named.in.length ? { named } : {}), ...(rests ? { rests } : {}) } });
  });

  // A person's pack for one round of a checkpoint (VAN-3161), at their own workspace: theirs, or their manager's to read.
  app.get('/w/:workspace/goals/pack/:checkpoint', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const pack = await packOf(ctx, p, c.req.param('workspace'), c.req.param('checkpoint'), c.req.query('round') || undefined);
    const workspace = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === pack.workspace);
    // Only its person marks the ask done, so only their page names the state that does it.
    const ask = pack.ask && !pack.ask.done && !pack.readOnly ? await findItem(ctx, p, pack.ask.key) : undefined;
    const done = ask?.kind.definition.states.find((s) => s.class === 'done')?.id;
    const view = packModel(pack, roundYear(pack.occurrence), done);
    const crumbs = [...(workspace ? [{ label: spaceName(workspace, p.userId), href: `/w/${encodeURIComponent(workspace.slug)}` }] : []), { label: `Goals ${roundYear(pack.occurrence)}`, href: view.goalsHref }, { label: pack.checkpoint.name }];
    return sendPage(ctx, c, { title: view.title, place: workspace ? { kind: 'workspace', slug: workspace.slug } : { kind: 'home' }, node: 'goals', crumbs, view: { kind: 'goal-pack', ...view } });
  });

  // A space's goals are the Goals place cut to the space, and the reader's own personal space's are its Mine cut, so there is one Goals page (the approved site plan).
  // A report's personal workspace stays here: their manager reads their goals for the year, read only (VAN-3108).
  app.get('/w/:workspace/goals', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const own = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === c.req.param('workspace'));
    if (own && (own.kind !== 'personal' || own.owner_user_id === p.userId)) {
      const year = c.req.query('year');
      return c.redirect(placeHref({ cut: own.kind === 'personal' ? MINE_CUT : `${SPACE_CUT}${own.slug}`, ...(year && /^\d{4}$/.test(year) ? { year: Number(year) } : {}) }));
    }
    const asked = Number(c.req.query('year') ?? dayOf().slice(0, 4));
    const view = await goalsView(ctx, p, c.req.param('workspace'), Number.isInteger(asked) ? asked : Number(dayOf().slice(0, 4)));
    const workspace = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === view.workspace);
    // A manager reads a report's goals here without opening the report's workspace (VAN-3108).
    const name = workspace ? spaceName(workspace, p.userId) : (view.person?.person.name ?? view.workspace);
    const crumbs = workspace ? [{ label: spaceName(workspace, p.userId), href: `/w/${encodeURIComponent(workspace.slug)}` }, { label: `Goals ${view.year}` }] : [{ label: `Goals ${view.year}` }];
    return sendPage(ctx, c, { title: `Goals ${view.year}`, place: workspace ? { kind: 'workspace', slug: workspace.slug } : { kind: 'home' }, node: 'goals', crumbs, view: { kind: 'goals', ...goalsModel(view, name, { dropped: c.req.query('dropped') === '1' }) } });
  });

  // The old address of an item's parts, before a plan was a thing of its own (VAN-3211).
  app.get('/w/:workspace/work/:key/plan', (c) => c.redirect(`/w/${encodeURIComponent(c.req.param('workspace'))}/work/${encodeURIComponent(c.req.param('key'))}/parts${new URL(c.req.url).search}`));

  // An item's parts (VAN-5011): the roadmap surface over the item and every item below it.
  app.get('/w/:workspace/work/:key/parts', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const f = await findItem(ctx, p, c.req.param('key'));
    const ws = await workspaceById(ctx.db, f.item.workspaceId);
    if (ws && ws.slug !== c.req.param('workspace')) return c.redirect(`${itemUrl(ws.slug, f.item.key)}/parts${new URL(c.req.url).search}`);
    const workspace = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === f.item.workspaceId);
    if (!workspace) throw new HttpError(404, `no item ${f.item.key} that you may see`);
    const related = await relatedOf(ctx, p, f, 0);
    const asked = c.req.query('look') ?? '';
    // It opens on the timeline of everything under the item; `look=path` opens the item's own path (VAN-3125), and `look=flow` the flow of its waits.
    const look: RoadmapLook = asked === 'path' || asked === 'flow' ? asked : 'timeline';
    const parts = partsModel(workspace, f.item.key, f.item.title, look);
    const crumbs = [
      { label: spaceName(workspace, p.userId), href: `/w/${encodeURIComponent(workspace.slug)}` },
      { label: f.kind.name, href: `/w/${encodeURIComponent(workspace.slug)}?tab=work&kind=${encodeURIComponent(kindSlug(f.kind))}` },
      ...related.chain.map((x) => ({ label: x.key, href: x.url })),
      { label: f.item.key, href: parts.self },
      { label: 'Parts' },
    ];
    return sendPage(ctx, c, { title: `${f.item.key} parts`, place: { kind: 'workspace', slug: workspace.slug }, node: `work:${f.kind.address}`, crumbs, view: { kind: 'parts', ...parts } });
  });

  return app;
}
