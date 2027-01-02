/**
 * Kinds and items in the text space. A kind's prefix outlines its items as
 * rows; an item reads as its card and body, and its notes, history, links,
 * and files are parts read a page at a time. Write makes an item at a
 * kind's prefix; patch and write change its title, labels, parent, plan, owner, scope, and body
 * through the same put every other door calls.
 */
import { queueWords, targetsLine, targetsPart } from '../tracking/request-queue.ts';
import { waitingPart } from '../tracking/follow-count.ts';
import { draftsPart } from '../tracking/draft-count.ts';
import { solvedPart } from '../tracking/solved.ts';
import { beforeFiling, typeLine } from '../tracking/request-types.ts';
import { isRequest } from '../tracking/risk.ts';
import { hasHorizon, HORIZONS } from '../tracking/horizon.ts';
import { pulseOf, pulseWords } from '../tracking/pulse.ts';
import { codeRow } from '../tracking/codes.ts';
import { stepsOf, stepsText } from '../forecast/steps.ts';
import { checkedBy as stepsLine, levelOf, stepsIn } from '../tracking/steps.ts';
import { gatesLine } from '../tracking/gates.ts';
import { showsProof } from '../tracking/proof-shows.ts';
import { setsWords } from '../tracking/move-form.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { movedUnder } from '../tracking/footing-read.ts';
import { footingDiffs } from '../tracking/footing-diff.ts';
import { scopeName } from '../standards/model.ts';
import type { ItemState } from '../tracking/state.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { HttpError, badRequest } from '../http.ts';
import { headingOutline } from '@vantage/mcp';
import { kindNamed, takesPart, type KindDef, linesUp } from '../tracking/kinds.ts';
import { kindToFile } from '../tracking/projects.ts';
import { horizonOf } from '../tracking/rank.ts';
import { partDaysText, spanText } from '../tracking/dates.ts';
import { dueText, type DueFilter } from '../tracking/due.ts';
import { factMeaning, factNamed, factsOf, type Fact } from '../tracking/facts.ts';
import { rollupText } from '../tracking/milestone.ts';
import { goalText, isGoal } from '../tracking/goal.ts';
import { proposalText } from '../tracking/proposal.ts';
import { findItem, findReadable } from '../tracking/access.ts';
import { startText } from '../sprout/item-start.ts';
import { attestedText, bodyOf, cardOf, describeKind, kindsFor, find as findItems, history, notes, type Row } from '../tracking/read.ts';
import { quotesSearch } from '../searches/rules.ts';
import { runsPart } from '../tracking/item-runs.ts';
import { talkingText } from '../tracking/item-turn.ts';
import { put } from '../tracking/write.ts';
import { listAddress, RECORD, WORK, type Address } from './address.ts';
import { PERSONAL, personalWorkspace } from './workspace-at.ts';
import { foldedAddress } from '../identity/folded.ts';
import { permanentAddress } from '../identity/permanent.ts';
import { filesNamed, filesPart } from './item-files.ts';
import { COMPUTED, WRITING_TOPIC, itemTemplate, itemText, parseItemText, refuseFixed, withFields } from './item-text.ts';
import { matchLine } from '../jobs/answers.ts';
import type { TextThing } from './things.ts';
import { boardLink, itemLink, titledLink, workspaceSlug } from './links.ts';
import { pathPart } from '../tracking/path.ts';
import { forecastPart, kindCriticalPath, kindFlow } from '../forecast/read.ts';
import { mergeRewrite } from './item-merge.ts';
import { filersOutline, publicLinks, publicOutline, publicThing } from './public-text.ts';
import { relatedOf } from '../tracking/related.ts';
import { linksText, partsText } from './item-related.ts';
import { mirrorOfWorkspace } from '../sources/mirror.ts';
import { linePart, measurePart, towardPart } from './goal-text.ts';
import { CHECKPOINT_PART, checkpointPart } from './pack-text.ts';
import { trackerName } from '../tracking/mirrored.ts';
import { burndownPart } from '../tracking/plan-burndown.ts';
import { frontierOf, frontierText } from '../tracking/frontier.ts';
import { criteriaOf, criteriaText } from '../tracking/criteria.ts';
import { alignmentOn, alignmentText, declinesByLine, declinesText } from '../tracking/align.ts';
import { sizesOf, sizesText, usualLine, usualSizes } from '../tracking/sizes.ts';
import { guided, labelsPart } from '../tracking/label-guide.ts';
import { spaceTags } from '../tracking/tags.ts';
import { inFlightLines } from '../tracking/streams.ts';
import { nextLines, programNext } from '../tracking/next.ts';
import { restOf } from '../tracking/worked.ts';
import { capacityOf } from '../steering/capacity.ts';
import { stepsOf as deskSteps, stepsText as deskStepsText } from '../service-desk/steps.ts';

const n = (x: number): string => x.toLocaleString('en-US');

/** A space's key code is in every key of its work and names no place (VAN-3144): the refusal says so, with the kinds that hold the work and the query that reads across them. */
async function refuseSpaceCode(ctx: AppContext, p: Principal, code: string): Promise<void> {
  const row = await codeRow(ctx.db, p.orgId, code);
  if (!row || row.kind_id || row.retired_at) return;
  const [own] = await ctx.db.query<{ id: string }>('select id from workspaces where org_id = $1 and series_id = $2', [p.orgId, row.series_id]);
  const space = own && (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === own.id);
  if (!space) return;
  const lists = (await kindsFor(ctx, p)).filter((k) => k.workspace_id === space.id).map((k) => listAddress(k.address));
  const kinds = lists.length ? `its work is in ${lists.join(', ')}` : 'it holds no kind of work yet';
  throw new HttpError(404, `${row.code} is the key code of the space ${space.slug}, not a place: ${kinds}; vantage_outline "?workspace: ${space.slug} state: open" names its open items across them (guide#keys-a-spaces-code)`);
}

/** Turns a prefix or a key the hub knows as a kind's into a kind or an item address. */
export async function placeAddress(ctx: AppContext, p: Principal, a: Address): Promise<Address> {
  if (a.kind === 'permanent') return placeAddress(ctx, p, await permanentAddress(ctx, p, a.id, a.part));
  if ('workspace' in a) return foldedAddress(ctx.db, p, a);
  if (a.kind === 'kind') {
    const [space, tail] = [a.prefix.slice(0, a.prefix.indexOf('/')), a.prefix.slice(a.prefix.indexOf('/') + 1)];
    // An item's key under a list, as its page's link reads (`<space>/work/SW-12`), is the item.
    if (RECORD.test(tail)) return placeAddress(ctx, p, { kind: 'record', ref: tail, ...(a.part !== undefined ? { part: a.part } : {}) });
    // `~/work/<list>` is a list in the caller's own space.
    if (space === PERSONAL) return { ...a, prefix: `${(await personalWorkspace(ctx, p, 'viewer')).slug}/${tail}` };
  }
  if (a.kind === 'registry') {
    if (await kindNamed(ctx.db, p.orgId, a.prefix)) return { kind: 'kind', prefix: a.prefix, ...(a.part !== undefined ? { part: a.part } : {}) };
    await refuseSpaceCode(ctx, p, a.prefix);
  }
  if (a.kind === 'record' && !a.ref.startsWith('adr:')) {
    const prefix = a.ref.slice(0, a.ref.lastIndexOf('-'));
    if (await codeRow(ctx.db, p.orgId, prefix)) return { kind: 'item', key: a.ref, ...(a.part !== undefined ? { part: a.part } : {}) };
  }
  return a;
}

/** Where a new item can go, in the space a kind that is not there names: its lists, each as the address a write takes. */
async function listsHere(ctx: AppContext, p: Principal, prefix: string): Promise<string> {
  const named = prefix.slice(0, prefix.indexOf('/'));
  const slug = named === PERSONAL ? (await personalWorkspace(ctx, p, 'viewer')).slug : named;
  const space = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === slug);
  const lists = space ? (await kindsFor(ctx, p)).filter((k) => k.workspace_id === space.id).map((k) => listAddress(k.address)) : [];
  return lists.length ? `a new item in ${slug} goes in one of its lists: ${lists.join(', ')}` : `${slug || prefix} holds no list of work; vantage_outline names the spaces and their lists`;
}

/** What a new request's text asks, for the read that says where it belongs. */
export function draftIn(text: string): { readonly title: string; readonly body?: string } {
  const { title, body } = parseItemText(text);
  return { title: title ?? '', ...(body ? { body } : {}) };
}

/** Where a write lands: an item written at a list's own kind document (`<space>/<list>`), or at `<space>/work` in a space of one list, is a new item on that list, as `<space>/work/<list>` takes it; any other address stands. */
export async function itemAtList(ctx: AppContext, p: Principal, a: Address, text: string): Promise<Address> {
  if (a.kind !== 'document' || !/^---\r?\n[\s\S]*?\r?\n---(\r?\n|$)/.test(text.trimStart())) return a;
  const space = a.workspace === PERSONAL ? (await personalWorkspace(ctx, p, 'viewer')).slug : a.workspace;
  if (a.document === WORK) {
    // The space's work as a whole: its one list takes the item, and with several the answer names them.
    const ws = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === space);
    const lists = ws ? (await kindsFor(ctx, p)).filter((k) => k.workspace_id === ws.id) : [];
    if (lists.length === 1) return { kind: 'kind', prefix: lists[0]!.address };
    throw badRequest(`${space}/${WORK} is not one list: ${await listsHere(ctx, p, `${space}/${WORK}`)}`);
  }
  return (await kindNamed(ctx.db, p.orgId, `${space}/${a.document}`)) ? { kind: 'kind', prefix: `${space}/${a.document}` } : a;
}

/** An item's whole text, with its position as its version. */
export async function itemThing(ctx: AppContext, p: Principal, key: string): Promise<TextThing> {
  const f = await findReadable(ctx, p, key);
  if (f.publicly) return publicThing(ctx, p, f);
  const card = await cardOf(ctx, p, f);
  const link = itemLink(ctx, await workspaceSlug(ctx, f.item.workspaceId), f.item.key);
  const body = await bodyOf(ctx, f.item);
  const play = isRequest(f.kind.definition) ? deskStepsText(await deskSteps(ctx.dbRead, f.item, body)) : undefined;
  return { address: f.item.key, version: String(f.item.position), text: itemText(play ? { ...card, play } : card, body, link, await filesNamed(ctx, f)), kind: 'markdown', link, name: titledLink(card.key, card.title, link) };
}

const PARTS = ['parts', 'notes', 'history', 'runs', 'links', 'files', 'diff', 'forecast', 'measure', 'toward', 'line', 'footing', 'frontier', 'criteria', 'steps', 'templates', 'alignment', 'path', 'burndown'] as const;

const PUBLIC_PARTS: ReadonlySet<string> = new Set(['notes', 'history', 'links', 'files']);

/** The most parts one `#parts` read lists. */
const PARTS_MAX = 500;

/** A part of an item that is not a run of its text: its notes, history, runs, links, or files, a page at a time. `history<120` reads on before position 120. */
export async function itemPart(ctx: AppContext, p: Principal, key: string, part: string): Promise<string | undefined> {
  const round = CHECKPOINT_PART.exec(part);
  if (round) return checkpointPart(ctx, p, await findItem(ctx, p, key), round[1]!, round[2]);
  const m = /^(parts|notes|history|runs|links|files|diff|forecast|measure|toward|line|footing|frontier|criteria|steps|templates|alignment|path|burndown)(?:<(\d+))?$/.exec(part);
  if (!m) return undefined;
  const part_ = m[1] as (typeof PARTS)[number];
  // The parts a request's public view has; every other is read by those who read the item whole.
  const f = await (PUBLIC_PARTS.has(part_) ? findReadable : findItem)(ctx, p, key);
  const before = m[2] ? Number(m[2]) : undefined;
  switch (part_) {
    case 'notes': {
      const r = await notes(ctx, f, before ? { before } : {});
      return [`${f.item.key} notes: ${r.total} ${r.total === 1 ? 'thread' : 'threads'}, what waits on someone first, then what was settled, then the rest, each newest first`, ...r.lines, ...(r.next ? [`more: vantage_read ${f.item.key}#notes<${r.next}`] : [])].join('\n\n');
    }
    case 'history': {
      const r = await history(ctx, f, before ? { before } : {});
      return [`${f.item.key} history: ${r.total} events, newest first, claim renewals folded into their claim`, ...r.lines, ...(r.next ? [`more: vantage_read ${f.item.key}#history<${r.next}`] : [])].join('\n');
    }
    case 'runs':
      return runsPart(ctx, f, before);
    case 'parts':
      return partsText(f.item.key, await relatedOf(ctx, p, f, PARTS_MAX));
    case 'links':
      if (f.publicly) return publicLinks(ctx, p, f);
      return linksText(f.item.key, await relatedOf(ctx, p, f, 0));
    case 'diff': {
      const c = await cardOf(ctx, p, f);
      if (!c.proposal) throw badRequest(`${f.item.key} is not a proposal; only a proposal has a diff`);
      return proposalText(f.item.key, c.proposal, c.class === 'not-started');
    }
    case 'forecast':
      return forecastPart(ctx, p, f);
    case 'path':
      return pathPart(ctx, p, f);
    case 'burndown':
      return burndownPart(ctx, p, f.item);
    case 'measure':
      return measurePart(ctx, p, f, before);
    case 'toward':
      return towardPart(ctx, p, f);
    case 'line':
      return linePart(ctx, p, f);
    case 'footing':
      return footingPart(ctx, p, f.item);
    case 'frontier':
      return frontierText(await frontierOf(ctx, p, f));
    case 'templates':
      return startText(ctx, p, f.item.key);
    case 'steps':
      return stepsText(f.item.key, await stepsOf(ctx, p, f));
    case 'alignment':
      return alignmentText(f.item.key, await alignmentOn(ctx.dbRead, f.item));
    case 'criteria':
      return criteriaText(f.item.key, criteriaOf(await bodyOf(ctx, f.item), f.item.ticks));
    case 'files':
      return filesPart(ctx, f);
  }
}

/** What an approved item rests on (VAN-3111): what its approval pinned, and every part of it that moved since. */
async function footingPart(ctx: AppContext, p: Principal, item: ItemState): Promise<string> {
  const fo = item.footing;
  if (!fo) return `${item.key} has no footing: no approval pinned what it rests on`;
  const open = new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.id));
  const m = await movedUnder(ctx, item, open);
  const head = `${item.key} footing, pinned ${fo.at}: ${fo.items.length} item${fo.items.length === 1 ? '' : 's'} above or before it, ${fo.records.length} record${fo.records.length === 1 ? '' : 's'}, ${fo.boxes.length} box${fo.boxes.length === 1 ? '' : 'es'}${fo.standard ? `, standard/${scopeName(fo.standard.scope)}@${fo.standard.v}` : ''}`;
  if (!m.moved.length && !m.hidden) return `${head}\nnothing moved since; it is not stale`;
  const diffs = await footingDiffs(ctx, p, fo, open);
  return [head, 'moved since:', ...m.moved.map((x) => `  ${x.name} ${x.change}${x.url ? ` ${x.url}` : ''}`), ...(m.hidden ? [`  ${m.hidden} more where you cannot open`] : []), ...diffs.map((d) => `\n${d}`)].join('\n');
}

export const rowLine = (ctx: Pick<AppContext, 'config'>, r: Row): string => `  ${titledLink(r.key, r.title, itemLink(ctx, r.workspace, r.key))}  ${r.state}${r.owner ? `  owner ${r.owner}` : ''}${r.holders.length ? `  held by ${r.holders.join(', ')}` : ''}${r.run ? `  working: ${r.run}` : ''}${r.proofAt ? `  proof ${r.proofAt}` : ''}${r.attested ? `  ${attestedText(r.attested)}` : r.grade ? `  done, ${r.grade}` : ''}${Object.keys(r.labels).length ? `  ${Object.entries(r.labels).map(([k, v]) => `${k}=${v}`).join(' ')}` : ''}${r.tags.length ? `  tags ${r.tags.join(', ')}` : ''}${r.span ? `  span ${r.span.start ?? '?'}..${r.span.end ?? '?'}` : ''}${r.due?.overdue ? '  OVERDUE' : r.due?.soon ? '  due soon' : ''}${r.exposure !== undefined ? `  exposure ${r.exposure}` : ''}${r.queue ? queueWords(r.queue) : ''}`;

/** The order a kind's rows come in, in words, as `find` sorts one kind. */
function orderWords(def: KindDef): string {
  if (isRequest(def)) return 'the nearest target first, then in their place, then newest first';
  return horizonOf(def) ? 'by horizon, then in their place, then newest first' : 'in their place, then newest first';
}

/** The parts of a kind's outline that list its items by their due date, for a kind that reads one. */
const DUE_PARTS: Readonly<Record<string, DueFilter>> = { overdue: 'overdue', 'due-soon': 'soon' };

/** A kind's outline: its states with live counts, its labels, how many are overdue and due soon, the facts the hub works out (VAN-3071), and its items as rows in the kind's order. A part names a state, a class, a fact (backlog, stale, quiet, blocked, orphan, unproven, freed), a label choice, overdue or due-soon, or `labels` for when each label applies. */
export async function kindOutline(ctx: AppContext, p: Principal, prefix: string, part: string | undefined): Promise<string> {
  const { kind, counts, outside } = await describeKind(ctx, p, prefix);
  if (outside) return filersOutline(ctx, p, kind, counts, part);
  const def = kind.definition;
  if (part === 'flow') return kindFlow(ctx, kind);
  if (part === 'critical-path') return kindCriticalPath(ctx, p, kind);
  // What an agent names the list by: `<space>/work/<kind>`.
  const at = listAddress(kind.address);
  if (part === 'sizes') return sizesText(at, def, await sizesOf(ctx, p, kind));
  if (part === 'targets' && isRequest(def)) return targetsPart(ctx.dbRead, p.orgId, at, kind.id);
  if (part === 'solved' && isRequest(def)) return solvedPart(ctx.dbRead, p.orgId, at, def, kind.id);
  if (part === 'waiting-on-asker' && isRequest(def)) return waitingPart(ctx.dbRead, p.orgId, at, kind.id);
  if (part === 'drafts' && isRequest(def)) return draftsPart(ctx.dbRead, at, kind.id);
  if (part === 'declines') return declinesText(at, await declinesByLine(ctx.dbRead, [kind.workspace_id], kind.id));
  if (part === 'labels' && !def.states.some((s) => s.id === part)) return labelsPart(at, kind.address, def.labels, await spaceTags(ctx.db, kind.workspace_id), usualLine(await usualSizes(ctx, p, kind)));
  if (part === 'next-up') return [`${at}#next-up: each item free to start, by running epic, in the lineup (guide#the-one-order)`, ...nextLines(ctx, await programNext(ctx.dbRead, p.orgId, [kind.id]), '  nothing may start now')].join('\n');
  const within = (await kindsFor(ctx, p)).filter((k) => k.id !== kind.id && takesPart(k, kind)).map((k) => listAddress(k.address));
  const filter: { state?: string; class?: (typeof def.states)[number]['class']; labels?: Record<string, string>; due?: DueFilter; fact?: Fact; year?: number } = {};
  const goal = isGoal(def);
  const facts = factsOf(def);
  if (part !== undefined) {
    const cls = def.states.find((s) => s.class === part)?.class;
    const named = factNamed(part);
    const choice = def.labels.find((l) => l.type === 'choice' && l.choices?.includes(part));
    if (goal && /^\d{4}$/.test(part)) filter.year = Number(part);
    else if (def.states.some((s) => s.id === part)) filter.state = part;
    else if (cls) filter.class = cls;
    else if (named && facts.includes(named)) filter.fact = named;
    else if (choice) filter.labels = { [choice.name]: part };
    // Now, next, and later name the horizon the hub works out from plans (VAN-3211).
    else if (hasHorizon(def) && (HORIZONS as readonly string[]).includes(part)) filter.labels = { horizon: part };
    else if (DUE_PARTS[part]) filter.due = DUE_PARTS[part];
    else throw badRequest(`${at} has no state, class, fact, or label choice ${part}${goal ? ', and it is not a year' : ''}, and it is not overdue, due-soon, or a horizon; its states: ${def.states.map((s) => s.id).join(', ')}; its facts: ${facts.join(', ')}${def.labels.some((l) => l.choices) ? `; its choices: ${def.labels.flatMap((l) => l.choices ?? []).join(', ')}` : ''}`);
  }
  const total = Object.values(counts).reduce((s, x) => s + x, 0);
  const mirror = await mirrorOfWorkspace(ctx.db, kind.workspace_id);
  const lines = [
    `${at}: ${kind.name}  ${n(total)} item${total === 1 ? '' : 's'}${def.owner ? `, kept by ${def.owner}` : ''}`,
    // A live mirror's items change only in their tracker (VAN-3076); each item's read gives its edit at link.
    ...(mirror?.live ? [`mirrored from ${trackerName(mirror.tracker)} project ${mirror.project} (${mirror.site}): read only in Vantage; each item's read gives its source and edit at link`] : []),
    `states: ${def.states.map((s) => `${s.id} (${s.class}) ${counts[s.id] ?? 0}`).join(', ')}`,
    // A part lists its items; the kind's moves, labels, and tools are on the kind's own read.
    ...(part === undefined
      ? [
        `moves: ${def.moves.filter((m) => !m.free).map((m) => `${m.from}→${m.to}${m.label ? ` ${m.label}` : ''}${(m.who ?? []).length ? ` [${m.who!.join(', ')}]` : ''}${(m.needs ?? []).length ? ` needs ${m.needs!.join(', ')}` : ''}${m.form?.length ? ` asks ${m.form.join(', ')}` : ''}${setsWords(m) ? ` (${setsWords(m)})` : ''}`).join('; ')}${def.free ? `${def.moves.some((m) => !m.free) ? '; ' : ''}any other state to any other, by anyone who writes the space, with no note (free, VAN-3154)` : ''}`,
        // Who checks is said only where a move is the check (VAN-3152); a kind with none moves by its own rules.
        ...(def.moves.some((m) => m.step === 'check') ? [stepsLine(levelOf('check', def.steps, (await stepsIn(ctx.db, [kind.workspace_id])).get(kind.workspace_id)))] : []),
        ...(gatesLine(def) ? [gatesLine(def)] : []),
        ...(showsProof(def) ? ["proof: shows; a commit, a release, or a deployment is linked and shown beside its item and moves none of them, so whoever does the work moves it (VAN-3170)"] : []),
        ...(def.labels.length ? [`labels: ${def.labels.map((l) => `${l.name} (${l.type}${l.several ? ', several joined by ", "' : ''}${l.choices ? `: ${l.choices.join(', ')}` : ''}${l.required ? '; every new item needs it' : ''})`).join(', ')}${def.labels.some(guided) ? `; when each applies: ${at}#labels` : ''}`] : []),
        ...(def.types?.length ? ['types of request, by the type label (guide#types-of-request); someone who only files here sets the type and the labels it asks:', ...def.types.map(typeLine)] : []),
        ...(isRequest(def) ? [beforeFiling(await workspaceSlug(ctx, kind.workspace_id))] : []),
        ...(Object.keys(def.roles).length ? [`roles: ${Object.entries(def.roles).map(([r, w]) => `${r} = ${w.join(', ')}`).join('; ')}`] : []),
        ...(def.parts.length ? [`parts may be: ${def.parts.join(', ')}`] : []),
        ...(within.length ? [`part of: ${within.join(', ')}`] : []),
        ]
      : [`the kind's moves, labels, and tools: vantage_outline ${at}`]),
    `due: ${n((await findItems(ctx, p, { kinds: [kind.address], due: 'overdue', limit: 1 })).total)} overdue (${at}#overdue), ${n((await findItems(ctx, p, { kinds: [kind.address], due: 'soon', limit: 1 })).total)} due within ${ctx.config.DUE_SOON_DAYS} days (${at}#due-soon)`,
    factsLine(at, def, await Promise.all(facts.map(async (f) => [f, (await findItems(ctx, p, { kinds: [kind.address], fact: f, limit: 1 })).total] as const))),
    `board: ${boardLink(ctx, await workspaceSlug(ctx, kind.workspace_id), kind.address)}`,
    ...(part === undefined
      ? [
        `query: vantage_outline "?kind: ${kind.address} owner: me state: open" names any set of its items; guide#queries`,
        ...(goal ? [`years: ${at}#${new Date().getUTCFullYear()} lists one year's goals (a year label, or a period that reaches into it); <key>#measure its measures, <key>#toward what works toward it, <key>#parts its children`] : []),
        `flow and forecast: ${at}#flow (cycle time and throughput, by owner and agent), ${at}#critical-path (to each milestone, with slack), <key>#forecast (one item)`,
        ...(def.labels.some((l) => l.name === 'size') ? [`sizes: ${at}#sizes (what each size took in runs, and open items past one run)`, ...[usualLine(await usualSizes(ctx, p, kind))].filter(Boolean).map((l) => `  ${l}`)] : []),
          ...(isRequest(def) ? [`targets: ${at}#targets (first answers and resolves met and missed, by lane and type)`] : []),
          ...(isRequest(def) ? [`solved: ${at}#solved (resolved requests their askers say were solved, answered back, or never answered for, beside the declined, by lane and type)`] : []),
          ...(isRequest(def) ? [`waiting on whoever asked: ${at}#waiting-on-asker (by type, and by how often each was followed up)`] : []),
          ...(isRequest(def) ? [`drafts: ${at}#drafts (draft replies: sent as written, sent changed, or thrown away, by type)`] : []),
          ...(def.states.some((st) => st.class === 'parked') ? [`declines: ${at}#declines (its declined items by the line each quotes, most hit first)`] : []),
        ]
      : []),
  ];
  // Started work comes first, by initiative, where the kind counts it (VAN-3164).
  if (part === undefined && (linesUp(def) || restOf(def))) {
    lines.push('', ...(await inFlightLines(ctx.dbRead, ctx, p.orgId, [kind.id])));
    // What is next comes from the lineup every reader asks (VAN-3164, VAN-3165).
    lines.push(`free to start, by running epic (the lineup; ${at}#next-up reads it alone):`, ...nextLines(ctx, await programNext(ctx.dbRead, p.orgId, [kind.id]), '  nothing may start now'));
  }
  if (part === undefined) {
    const pulse = await pulseOf(ctx.dbRead, p.orgId, [kind.id]);
    if (pulse) lines.push(`filed and closed: ${pulseWords(pulse)}`);
  }
  // What each owner holds in now against the hours it stated (VAN-3050).
  if ((part === undefined || part === 'now') && hasHorizon(def)) lines.push(...(await capacityOf(ctx, p, { kinds: [kind.id] })).map((o) => `hours in now: ${o.name} (${o.scope}) ${o.words}`));
  const page = await findItems(ctx, p, { kinds: [kind.address], ...filter, limit: 40 });
  lines.push('', `items${part ? ` in ${part}` : ''}, ${orderWords(def)} (${n(page.total)}):`, ...page.rows.map((r) => rowLine(ctx, r)));
  if (page.total > page.rows.length) lines.push(`  ${n(page.total - page.rows.length)} more. more: vantage_outline ${at}#<state>, or vantage_find with in: ${at}`);
  if (!part) lines.push('', `A new item: vantage_write to ${at} with this text, filled in${def.owner ? '' : ` as ${WRITING_TOPIC} says (read it once a session)`}:`, itemTemplate(def.labels, !def.owner, await spaceTags(ctx.db, kind.workspace_id)));
  return lines.join('\n');
}

/** An item's outline: its card's fields, its body's headings, and the parts with their sizes. */
export async function itemOutline(ctx: AppContext, p: Principal, key: string): Promise<string> {
  const f = await findReadable(ctx, p, key);
  if (f.publicly) return publicOutline(ctx, p, f);
  const c = await cardOf(ctx, p, f);
  const body = await bodyOf(ctx, f.item);
  const hs = c.hasBody ? headingOutline(body) : [];
  // An initiative being charted has a frontier before it has parts: the unknowns it waits on.
  const frontier = c.related.partsTotal > 0 || f.item.links.some((l) => l.rel === 'waits-on');
  return [
    `${c.key}: ${c.title}  version ${c.version}  ${c.kind} ${c.kindName}`,
    `${c.state} (${c.stateText}) since ${c.since}; asked by ${c.asker ?? 'nobody'}${c.lane ? ` (lane: ${c.lane})` : ''}; owner ${c.owner ?? 'none'}; held by ${c.holders.join(', ') || 'nobody'}`,
    ...(c.targets ? [`targets: ${targetsLine(c.targets)} (guide#targets)`] : []),
    ...(c.delegated ? [`delegated ${c.delegated}`] : []),
    ...(c.claim ? [`working now: ${c.claim}`] : []),
    ...(c.talking ? [`in a conversation now: ${talkingText(c.talking, c.stateText)}`] : []),
    ...(c.turn ? [`next turn: ${c.turn}`] : []),
    ...(c.suggested ? [`suggested: ${c.suggested}`] : []),
    ...(c.jobs ? [`jobs that do it: ${c.jobs.map((j) => matchLine(j)).join('; ')}`] : []),
    ...(c.aligned ? [`alignment: ${c.aligned}`] : []),
    `moves open to you: ${c.moves.join('; ') || 'none'}`,
    ...(c.span ? [`span: ${spanText(c.span)}`] : []),
    ...(c.due ? [`due: ${dueText(c.due)}`] : []),
    ...(c.partDays ? [`parts: ${partDaysText(c.partDays)}`] : []),
    ...(c.milestone ? [`milestone: ${rollupText(c.milestone)}`] : []),
    ...(c.goal ? [`goal: ${goalText(c.goal)}`] : []),
    ...(c.forecast ? [`forecast: ${c.forecast} (${c.key}#forecast)`] : []),
    ...(c.unreadable ?? []).map((u) => `held: ${u}`),
    `link: ${titledLink(c.key, c.title, itemLink(ctx, await workspaceSlug(ctx, f.item.workspaceId), c.key))}`,
    ...(c.hasBody ? [`body: ${n(body.length)} chars${hs.length ? '' : ', no headings'}`, ...hs] : []),
    ...(c.related.chain.length ? [`parents: ${c.related.chain.map((x) => x.key).join(' > ')}`] : []),
    ...(c.related.partsTotal ? [`parts: ${c.related.partsTotal}, ${c.related.partsDone} done (${c.key}#parts)`] : []),
    `reads: ${c.key}#parts ${c.related.partsTotal}${frontier ? ', #frontier' : ''}${c.criteria ? `, #criteria ${c.criteria.length}` : ''}, #notes ${c.counts.notes}, #history ${c.counts.events}, #links ${c.counts.links}, #files ${c.counts.files}, #stage${c.forecast ? ', #forecast' : ''}${c.goal ? `, #measure ${c.goal.measure.readings}, #toward ${c.goal.toward.total}` : ''}`,
  ].join('\n');
}

/** A text's url line as an empty line, so a find matches the words and not the address, and its lines keep their numbers. */
export const blankUrl = (text: string, link: string | undefined): string => (link ? text.replace(`\nurl: ${link}\n`, '\n\n') : text);

/** How many items one find looks through in a kind. */
export const FIND_PAGE = 60;
/** Cards drawn at once for a find; each reads a few rows. */
const CARD_LANES = 6;

interface ItemHay {
  readonly address: string;
  readonly text: string;
  readonly first: number;
  readonly link?: string;
  readonly name?: string;
  /** It quotes the words of searches that found nothing, so it is no answer to one (VAN-3127). */
  readonly quotes?: true;
}

/** Each item as a thing a find looks through: its text, a few read at a time. */
async function haysOf(ctx: AppContext, p: Principal, rows: readonly Pick<Row, 'key' | 'labels'>[]): Promise<ItemHay[]> {
  const hays: ItemHay[] = [];
  for (let i = 0; i < rows.length; i += CARD_LANES) {
    const cards = await Promise.all(rows.slice(i, i + CARD_LANES).map(async (r) => ({ t: await itemThing(ctx, p, r.key), quotes: quotesSearch(r.labels) })));
    for (const { t, quotes } of cards) hays.push({ address: t.address, text: blankUrl(t.text, t.link), first: 1, ...(t.link ? { link: t.link } : {}), ...(t.name ? { name: t.name } : {}), ...(quotes ? { quotes } : {}) });
  }
  return hays;
}

/**
 * The items a find across a workspace, or across the hub, looks through:
 * the few the search index says hold every word, among those the caller
 * may see. A place that wide may hold thousands of items, so it is never
 * read whole; `total` says how many hold the words. With no words (a
 * pattern, which no index serves) they are the first few in their order,
 * and `total` is all of them.
 */
export async function indexedItemHays(ctx: AppContext, p: Principal, query: string | undefined, limit: number, workspaces?: readonly string[]): Promise<{ hays: ItemHay[]; total: number }> {
  const found = await findItems(ctx, p, { ...(query === undefined ? {} : { q: query }), publicly: true, limit, ...(workspaces ? { workspaces } : {}) });
  return { hays: await haysOf(ctx, p, found.rows), total: found.total };
}

/**
 * The things a find looks through in a kind: every item the caller may see,
 * a page at a time in the kind's order (`SW#page-2`), never a silent
 * sample. A kind past one page says which items were looked through and
 * the call that looks through the next.
 */
export async function itemHays(ctx: AppContext, p: Principal, prefix: string, query: string, part: string | undefined, regex: boolean): Promise<{ hays: ItemHay[]; picked?: string; rest?: string }> {
  const m = part === undefined ? undefined : /^page-(\d{1,5})$/.exec(part);
  if (part !== undefined && !m) throw badRequest(`a find in a kind takes a page as its part, ${listAddress(prefix)}#page-2; to narrow by state or label, query it: vantage_outline "?kind: ${prefix} state: doing ${regex ? '' : query}"`);
  const page = Math.max(1, Number(m?.[1] ?? 1));
  const at = { kinds: [prefix], publicly: true, limit: FIND_PAGE, offset: (page - 1) * FIND_PAGE };
  // Words look first among the items the search index says hold them, so a large kind is not read a page at a time; a pattern, or words the index does not find, read the kind in its order.
  const indexed = regex ? undefined : await findItems(ctx, p, { ...at, q: query });
  const byIndex = indexed !== undefined && indexed.total > 0;
  const rows = byIndex ? indexed : await findItems(ctx, p, at);
  // No item at all is an empty kind or no kind: a kind that is not there is refused as its outline refuses it, never answered as a search that found nothing.
  if (!rows.total) await describeKind(ctx, p, prefix);
  const hays = await haysOf(ctx, p, rows.rows);
  if (rows.total <= FIND_PAGE && page === 1) return { hays };
  const from = (page - 1) * FIND_PAGE + 1;
  const to = from + rows.rows.length - 1;
  const left = Math.max(0, rows.total - to);
  const which = byIndex ? `items ${from}-${to} of the ${rows.total} in ${prefix} the search index finds those words in` : `items ${from}-${to} of ${rows.total} in ${prefix}'s order`;
  return { hays, picked: which, ...(left ? { rest: `${left} more items not looked through. more: vantage_find in: ${listAddress(prefix)}#page-${page + 1}` } : {}) };
}

export interface ItemChange {
  readonly address: string;
  readonly status: 'saved' | 'created' | 'unchanged' | 'refused' | 'conflict';
  readonly version?: string;
  readonly message: string;
  /** The item's page on the hub. */
  readonly link?: string;
  /** For a conflict in the body: the body with both sides marked. */
  readonly preview?: string;
}

/**
 * Writes an item's text: a new one at a kind's prefix, or a change to one,
 * compared with the item as it stands. A patch passes the text it read:
 * the lines only the hub sets are judged against that copy, since a line
 * read from elsewhere (a forecast, a span, proof) may move between the read
 * and the write without the caller touching it.
 */
export async function commitItem(ctx: AppContext, p: Principal, target: { create: true; prefix: string; /** Where the hub filed it, and why, when its writer named no space. */ went?: string } | { create: false; key: string }, text: string, base: string | undefined, read?: string): Promise<ItemChange> {
  const key = randomId();
  text = withFields(text, target.create ? undefined : (await itemThing(ctx, p, target.key)).text);
  let next = parseItemText(text);
  const touches = next.touches;
  if (target.create) {
    if (touches) throw badRequest('a new item makes no approved work stale; touches goes on a change to an item that work rests on');
    const kind = await kindToFile(ctx, p, target.prefix);
    if (!kind) throw new HttpError(404, `no kind ${target.prefix}; ${await listsHere(ctx, p, target.prefix)}`);
    const r = await put(ctx, p, { kind: kind.address, ...(next.title !== undefined ? { title: next.title } : {}), labels: next.labels, ...(next.private !== undefined ? { private: next.private } : {}), ...(next.for !== undefined ? { for: next.for } : {}), ...(next.tags.length ? { tags: next.tags } : {}), ...(Object.keys(next.shares ?? {}).length ? { shares: next.shares } : {}), ...(next.parent ? { parent: next.parent } : {}), ...(next.plan && next.plan !== 'none' ? { plan: next.plan } : {}), ...(next.owner ? { owner: next.owner === 'none' ? null : next.owner } : {}), ...(next.scope ? { scope: next.scope } : {}), ...(kind.definition.owner ? {} : { body: next.body }) }, key);
    const v = await itemThing(ctx, p, r.key);
    const title = next.title?.trim();
    const message = v.link && title ? r.line.replace(`${r.key}: ${title}`, titledLink(r.key, title, v.link)) : r.line;
    return { address: r.key, status: 'created', version: v.version, message: target.went ? `${message}\n${target.went}` : message, ...(v.link ? { link: v.link } : {}) };
  }
  const current = await itemThing(ctx, p, target.key);
  const f = await findReadable(ctx, p, current.address);
  let merged = '';
  if (base !== undefined && base !== current.version) {
    // A public reader's words are merged with nothing: what changed since may be the team's.
    if (f.publicly) return { address: current.address, status: 'conflict', version: current.version, ...(current.link ? { link: current.link } : {}), message: `conflict: ${current.address} changed since version ${base}; it is version ${current.version} now. Read it again and write from that text, or patch it as it stands` };
    // Written from an older version: only what the writer changed since lands (VAN-3066).
    const m = await mergeRewrite(ctx, p, f, base, current.text, text);
    if (!m.merge.ok) return { address: current.address, status: 'conflict', version: current.version, ...(current.link ? { link: current.link } : {}), message: `conflict: ${current.address} changed since version ${base} where you changed it too (${m.merge.conflicts.join(', ')}); it is version ${current.version} now. Read it again and write from that text, or patch it as it stands`, ...(m.merge.preview ? { preview: m.merge.preview } : {}) };
    next = m.merge.fields;
    read = m.read;
    merged = ` (merged with what changed since version ${base})`;
  } else if (text === current.text) return { address: current.address, status: 'unchanged', version: current.version, ...(current.link ? { link: current.link } : {}), message: `unchanged: ${current.address}` };
  const before = parseItemText(current.text);
  // A rewrite from an older version carries that version's computed fields; only what its events set is compared.
  refuseFixed(read !== undefined ? parseItemText(read) : before, next, current.address, merged ? COMPUTED : undefined);
  const labels: Record<string, string | number | null> = { ...next.labels };
  for (const k of Object.keys(before.labels)) if (!(k in next.labels)) labels[k] = null;
  const r = await put(
    ctx,
    p,
    {
      item: current.address,
      ...(next.title !== undefined && next.title !== before.title ? { title: next.title } : {}),
      labels,
      ...(next.tags.join() !== before.tags.join() ? { tags: next.tags } : {}),
      ...(JSON.stringify(next.shares) !== JSON.stringify(before.shares) ? { shares: next.shares } : {}),
      ...(next.parent !== undefined && next.parent !== before.parent ? { parent: next.parent } : {}),
      ...(next.plan !== before.plan ? { plan: next.plan === undefined || next.plan === 'none' ? null : next.plan } : {}),
      ...(next.owner !== before.owner ? { owner: next.owner === undefined || next.owner === 'none' ? null : next.owner } : {}),
      ...(next.scope !== before.scope ? { scope: next.scope ?? null } : {}),
      ...(!f.kind.definition.owner && next.body !== before.body ? { body: next.body } : {}),
      ...(next.private !== undefined && next.private !== before.private ? { private: next.private } : {}),
      ...(next.for !== undefined ? { for: next.for } : {}),
      ...(touches ? { touches } : {}),
    },
    key,
  );
  const v = await itemThing(ctx, p, current.address);
  return { address: current.address, status: r.status === 'unchanged' ? 'unchanged' : 'saved', version: v.version, ...(v.link ? { link: v.link } : {}), message: `${r.line}${merged}` };
}

/** The kind's facts: each one some item has, with what it means; the rest named once, so an empty fact costs a word. */
function factsLine(prefix: string, def: KindDef, counted: readonly (readonly [Fact, number])[]): string {
  const some = counted.filter(([, c]) => c > 0).map(([f, c]) => `${n(c)} ${f} (${prefix}#${f}: ${factMeaning(def, f)})`);
  const none = counted.filter(([, c]) => c === 0).map(([f]) => f);
  return `facts: ${[...some, ...(none.length ? [`none ${none.join(', ')} (${prefix}#<fact> lists one; guide#working-with-items)`] : [])].join(', ')}`;
}
