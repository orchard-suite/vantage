/**
 * Outline: what is at an address, as names and sizes, never the text. It
 * is the first rung of the climb: an agent reads an outline, then asks for
 * the one part it needs.
 */
import { spaceTags, tagNames } from '../tracking/tags.ts';
import { goalsPlaceLines } from './goals-place-text.ts';
import { helpDocument } from '../tracking/help-pages.ts';
import { mailOf } from '../tracking/space-mail.ts';
import { lanesText, lanesView } from '../tracking/lanes.ts';
import { doorText } from '../tracking/request-answers.ts';
import { levelsOf, spaceSteps, stepsText } from '../tracking/steps.ts';
import { gatesLine } from '../tracking/gates.ts';
import { jobActsIn } from '../jobs/triage.ts';
import { bundlesRead } from '../bundles/repo.ts';
import { narrowPage, narrowYaml, shownPages } from '../access/narrow.ts';
import { accessView, documentShown, readerNarrowing } from '../access/narrowing.ts';
import { hiddenFolders } from '../documents/folder-moves.ts';
import { asideWords } from '../pages/aside.ts';
import { pageFacts, pageFactLines } from '../pages/fields.ts';
import { FOLDER_SEP, folderPaths, foldersOf } from '../documents/folders.ts';
import { documentKey, folderKey, readDown, treeOf, type TreeRow } from '../documents/tree-model.ts';
import { timeOutline, timeSetting } from '../time/settings.ts';
import { sheetOutline, timesheetThing } from '../time/text.ts';
import { personThing } from '../people/text.ts';
import { glossaryAddress, glossaryOutline } from '../glossary/text.ts';
import { pageTemplatesOutline } from '../documents/page-template-text.ts';
import { resolve } from '../identity/resolve.ts';
import { linkedFrom, linkedLines } from '../identity/linked.ts';
import { parseDocumentText } from '@vantage/model';
import { STALE, staleOf } from './stale.ts';
import { staleAmong, staleWords } from '../pages/read.ts';
import { readingThing } from '../pages/reading.ts';
import type { AppContext } from '../context.ts';
import { guideDoor, type Principal } from '../auth/principal.ts';
import { memberWorkspaces } from '../authz.ts';
import { readPage } from '../documents/pages.ts';
import { listDecisions, listRegistries, requireRegistry } from '../decisions/read.ts';
import { countDecisions } from '../decisions/repo.ts';
import { decisionCitations } from '../decisions/backlinks.ts';
import { itemsOfRecord } from '../decisions/items.ts';
import { listComments, onRecord } from '../comments.ts';
import { listLine } from '../decisions/text.ts';
import { schemeText } from '../decisions/numbering.ts';
import { STATUSES, type DecisionStatus } from '../decisions/types.ts';
import { HttpError, badRequest } from '../http.ts';
import { HELP, helpOutline } from '../guide/text.ts';
import { helpFor, OWN, ownOutline } from '../guide/own-text.ts';
import { BUDGET, countLines, guideOutline, headingOutline, headings, schemaOutline } from '@vantage/mcp';
import { DOCUMENTS_PART, HUB_SETTINGS, LOAD_BUDGETS, COVERAGE_PART, RULES_PART, UNUSED_PART, listAddress, loadAddress, thingAddress, type Address } from './address.ts';
import { pagePaths, readThing, recordAt, requireDocumentAt } from './things.ts';
import { workspaceAt } from './workspace-at.ts';
import { yamlOutline } from './yaml-outline.ts';
import { leasesAt, leasesText } from '../leases/lease.ts';
import { documentLink, recordLink, titledLink } from './links.ts';
import { RECORD_TEMPLATE } from './record-text.ts';
import { itemOutline, kindOutline, placeAddress } from './items.ts';
import { findReadable } from '../tracking/access.ts';
import { kindsFor } from '../tracking/read.ts';
import { scopeLines, scopesOutline } from '../scopes/outline.ts';
import { profileLines } from '../scopes/workspace-profile.ts';
import { standardOutline, standardsOutline } from '../standards/outline.ts';
import { policiesDoc, policiesOutline } from '../decisions/policy-text.ts';
import { steeringDoc, steeringOutline } from '../steering/text.ts';
import { grantsDoc, grantsOutline } from '../analytics/grants.ts';
import { governanceThing } from '../governance/text.ts';
import { favoritesOutline } from '../favorites/text.ts';
import { playbookOutline } from '../service-desk/playbook/text.ts';
import { loadBudgetsThing, loadOutline } from '../load/text.ts';
import { hubSettingsThing } from '../hub-settings-text.ts';
import { hubOutline } from '../web/hub-text.ts';
import { consoleOutline } from '../web/sprout-console/text.ts';
import { wakesOutline } from '../tracking/wakes-text.ts';
import { frictionOutline } from '../friction/text.ts';
import { featuresThing, featureThing } from '../catalog/feature-text.ts';
import { catalogThingText } from '../catalog/thing-items.ts';
import { pointsLines, pointThing } from '../friction/point-text.ts';
import { can } from '../roles.ts';
import { conflictsOutline, conflictThing } from '../standards/conflicts.ts';
import { exceptionsOutline } from '../standards/exception-text.ts';
import { readException } from '../standards/exception-write.ts';
import { readStanding, standingsOutline } from '../tracking/standing-text.ts';
import { readRoutine, routinesOutline } from '../tracking/routine-text.ts';
import { installsOutline, readInstall } from '../jobs/install-text.ts';
import { shippedJob, shippedJobsOutline, shippedJobText } from '../jobs/shipped.ts';
import { readBudgets } from '../tracking/budget-text.ts';
import { scopeOutline } from '../scopes/profile.ts';
import { dayOf } from '../day.ts';
import { mineAt } from './mine-text.ts';
import { statusOutline } from '../status/write.ts';
import { programThing } from '../program/thing.ts';
import { runsThing } from '../tracking/runs-text.ts';
import { analyticsThing } from '../analytics/text.ts';
import { utilizationThing } from '../time/utilization-text.ts';
import { askText, queriesText, savedOutline } from './query-text.ts';
import { isSweepPart, sweepText } from '../conflicts/sweep.ts';
import { dayOutline, journalOutline, keepsJournal } from '../journal/text.ts';
import { countDays, JOURNAL } from '../journal/store.ts';
import { isGoal } from '../tracking/goal.ts';
import { showcasesText } from '../tracking/showcases.ts';
import { workspaceGoalsText } from './goal-text.ts';
import { workspaceRules } from '../tracking/rule-view.ts';
import { UNUSED_DAYS, workspaceUnused } from '../setup/unused.ts';
import { coverageText, shares } from '../estate/text.ts';
import { coverageOf } from '../estate/measure.ts';
import { dayAddress, yourDayOutline } from '../day/text.ts';
import { dashboardOutline, dashboardsText } from '../dashboards/text.ts';

const n = (x: number): string => x.toLocaleString('en-US');
const plural = (count: number, word: string): string => `${n(count)} ${word}${count === 1 ? '' : 's'}`;

/** Fits lines to the outline budget; what does not fit is counted, with the call that narrows. */
function fit(lines: readonly string[], narrow: string): string {
  let used = 0;
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    used += lines[i]!.length + 1;
    if (used > BUDGET.outlineChars) {
      out.push(`${n(lines.length - i)} more lines left out. more: ${narrow}`);
      break;
    }
    out.push(lines[i]!);
  }
  return out.join('\n');
}

export interface DocLine {
  readonly slug: string;
  readonly name: string;
  readonly chars: number | null;
  readonly pages: number;
  readonly updated_at: Date;
  readonly form: string | null;
  /** The folder it sits in, as its names from the top down; empty at the top of the workspace. */
  readonly folder: string;
  /** Archived or replaced, or for agents only: still read by its address. */
  readonly archived: boolean;
  readonly for_agents: boolean;
}

/** A workspace's documents the caller may open, in the order people gave its tree (VAN-3046), with what is archived last. */
export async function documentLines(ctx: AppContext, p: Principal, workspaceId: string): Promise<DocLine[]> {
  const folders = await foldersOf(ctx.db, workspaceId);
  const paths = folderPaths(folders);
  const rows = await ctx.db.query<Omit<DocLine, 'folder'> & { id: string; folder_id: string | null; place: number | null }>(
    `select d.id, d.slug, d.name, d.folder_id, d.place, length(v.yaml) as chars, d.updated_at, d.form, d.archived, d.for_agents,
            (select count(*)::int from jsonb_array_elements(coalesce(v.attachments, '[]'::jsonb)) a where a->>'path' ilike '%.md') as pages
       from documents d left join versions v on v.id = d.head_version_id ${accessView('array[$1]', '$2', '$3')}
      where d.workspace_id = $1 and ${documentShown('d')} order by d.name`,
    [workspaceId, p.userId, [...p.teamIds]],
  );
  const lines = rows.map((r) => ({ ...r, folder: (r.folder_id !== null ? paths.get(r.folder_id) : undefined)?.join(FOLDER_SEP) ?? '' }));
  const tree = treeOf([...folders.map((f): TreeRow => ({ key: folderKey(f.id), name: f.name, parent: f.parent_id, place: f.place })), ...rows.map((d): TreeRow => ({ key: documentKey(d.id), name: d.name, parent: d.folder_id, place: d.place }))]);
  const at = new Map(readDown(tree).map((r, i) => [r.key, i]));
  return lines.sort((a, b) => Number(a.archived) - Number(b.archived) || at.get(documentKey(a.id))! - at.get(documentKey(b.id))!);
}

async function root(ctx: AppContext, p: Principal): Promise<string> {
  const workspaces = await memberWorkspaces(ctx.db, p);
  const counts = await ctx.db.query<{ workspace_id: string; n: number }>(`select workspace_id, count(*)::int as n from documents d ${accessView('$1', '$2', '$3')} where workspace_id = any($1::text[]) and ${documentShown('d')} group by workspace_id`, [workspaces.map((w) => w.id), p.userId, [...p.teamIds]]);
  const registries = await listRegistries(ctx, p);
  const lines = ['spaces (outline one for its documents):', ...workspaces.map((w) => `  ${w.slug}  ${w.name}  (${w.kind}, ${w.role})  ${plural(counts.find((c) => c.workspace_id === w.id)?.n ?? 0, 'document')}`)];
  if (!workspaces.length) lines.push('  none');
  lines.push('', 'registries of decision records (outline one for its records):');
  for (const r of registries) lines.push(`  ${r.prefix}  ${r.name}  (space ${r.workspace})  ${plural(await countDecisions(ctx.db, [r.id]), 'record')}`);
  if (!registries.length) lines.push('  none');
  const kinds = await kindsFor(ctx, p);
  lines.push('', 'kinds of tracked items (outline one for its items):');
  for (const k of kinds) lines.push(`  ${listAddress(k.address)}  ${k.name}`);
  if (!kinds.length) lines.push('  none; a kind is a document with a kind block (guide#kinds-and-items)');
  const bundles = await bundlesRead(ctx.db, p);
  if (bundles.length) {
    lines.push('', 'bundles shared with you (vantage_bundle show one for its members):');
    for (const b of bundles) lines.push(`  ${b.slug}  ${b.name}${b.summary ? `  ${b.summary}` : ''}`);
  }
  lines.push('', `${HELP}  how Vantage itself works, page by page, as this version does it`, 'scopes  the owners in the organization, and the space each one owns', 'timesheet  your week of time by charge line, with what Vantage suggests; timesheet/<YYYY-MM-DD> another week, timesheet/<YYYY-MM> a month; time is the organization\'s expected hours, categories, and charge lines', 'people/<address>  a person\'s page: what they do, what they work on that you may open, and their badges; people/@me is your own person\'s', 'glossary/<space>  the estate\'s own words that reach a space, nearest scope first; #<word> reads one (glossary alone: every term you may see)', 'page-templates  what a new page starts from: a runbook, a postmortem, meeting notes, and the ones your spaces publish; page-templates/<name> reads one with how to fill it', "standard  the estate's standard settings, and each scope's built standard", 'favorites  the spaces at the top of your sidebar: your own and the ones the organization pins', 'policies  who rules records in each layer of the tree, and the deputies in force', 'steering  how each scope steers work across the programs under it: caps, floors, shares, and one lineup across kinds', 'analytics-grants  who reads numbers about people in each space and under each scope, and which scopes share them in the dataset tables', 'governance  who reaches what, every ruling policy, and findings (admins)', 'hub  the Control room: the hub as a map of what comes in, what it does, what goes out, and who runs it, with what needs an admin and the week\'s changes by people (admins and org readers)', 'load  what the hub spends its time on and holds, what needs a look, and its budgets at load/budgets (admins)', 'playbook/<space>  how a service desk works: each answer its team goes by, with what else may be picked, and its lists of steps for what comes back; playbook alone is your own desk\'s', 'conflicts  two lines that reach one scope and cannot both hold, and their rulings', "exceptions  departures from a line its steward granted, with their reasons, safeguards, and ends", 'delegations  standing delegations: what an agent may do alone in a scope or a kind, and what it did', 'routines  delegation jobs: a delegation with a trigger, so its agent starts on its own, and the runs each fired', 'budgets  what each agent and delegation job may spend in a day, a week, or a month, and what it used', "showcases  one page for each finished epic you may open, newest first; showcases/<space> one space's", 'installs  the agent jobs installed in spaces you see: whether each is on, what fires it, and what it spent; and the tools Sprout holds there', 'status/<scope>  a scope\'s status update: numbered editions of facts the hub filled from proof, and the words around them', 'program/<scope>  how a program is doing and what waits, in one bounded card; at a department or the organization, the programs under it worst first', 'guide  the language and the rules, by topic', 'schema  the JSON Schema of a document, by part');
  return fit(lines, 'vantage_outline one space or registry');
}

async function workspace(ctx: AppContext, p: Principal, slug: string, from?: number): Promise<string> {
  const ws = await workspaceAt(ctx, p, slug, 'viewer');
  const docs = await documentLines(ctx, p, ws.id);
  const leased = await leasesAt(ctx.db, p.orgId, docs.map((d) => `${ws.slug}/${d.slug}`));
  const docLine = (d: DocLine): string => `  ${ws.slug}/${d.slug}  ${d.name}${d.form ? `  (${d.form})` : ''}${d.archived || d.for_agents ? `  ${asideWords({ archived: d.archived, agents: d.for_agents })}` : ''}  ${d.chars === null ? 'no version yet' : `${n(d.chars)} chars`}${d.pages ? `, ${d.pages} page${d.pages === 1 ? '' : 's'}` : ''}  updated ${dayOf(d.updated_at)}${d.folder ? `  in ${d.folder}` : ''}${leasesText(leased, `${ws.slug}/${d.slug}`, p)}`;
  // A later page of its documents: only those, from the one named (VANW-912).
  if (from !== undefined) return [`${ws.slug}: ${n(docs.length)} document${docs.length === 1 ? '' : 's'}, from number ${n(from)}`, ...pageOf(docs.map(docLine), from, BUDGET.outlineChars - 200, ws.slug)].join('\n');
  const registries = await listRegistries(ctx, p, ws.slug);
  const scope = await scopeLines(ctx, p.orgId, ws);
  // Who does each step of its work, one kind of setting (VAN-3134, VAN-3135).
  const steps = stepsText(levelsOf(undefined, spaceSteps(ws.settings)), (await jobActsIn(ctx.db, [ws.id])).get(ws.id) ?? []);
  const help = await helpDocument(ctx.db, ws.id);
  const mail = mailOf(ctx, ws.settings);
  const lanes = lanesText(await lanesView(ctx.db, ws));
  const lines = [`${ws.slug}: ${ws.name} (${ws.kind}, you are ${ws.role}), ${n(docs.length)} document${docs.length === 1 ? '' : 's'}`, ...(await profileLines(ctx.db, ws)), ...(scope.length ? scope : ['scope: none, so the whole estate (vantage_outline scopes)']), `who does each step: ${steps.join('; ')} (its owner sets plan and check in its settings; a kind may turn one up)`, `lanes, highest first: ${lanes} (${ws.kind === 'personal' ? 'the one lane of a person\'s own space' : 'its owner sets lanes in its settings'}; guide#lanes)`, ...(help ? [`help pages: ${ws.slug}/${help.slug}  ${help.name} (everyone who may file here reads it; its owner sets help in its settings; guide#help-pages)`] : []), ...(mail ? [`requests by mail: ${mail} (its owner sets mail in its settings; guide#requests-by-mail)`] : []), tagNames(await spaceTags(ctx.db, ws.area_of ?? ws.id), ws.slug)];
  const tail: string[] = [];
  for (const f of await namedFolders(ctx, p, ws.id)) tail.push(f);
  if (keepsJournal(ws)) tail.push(`  ${ws.slug}/${JOURNAL}  the journal, ${plural(await countDays(ctx, ws.id), 'day')} written (outline it for its days)`);
  for (const r of registries) tail.push(`  registry ${r.prefix}  ${r.name}  ${n(await countDecisions(ctx.db, [r.id]))} records`);
  const kinds = (await kindsFor(ctx, p)).filter((x) => x.workspace_id === ws.id);
  for (const k of kinds) tail.push(`  kind ${k.name}  (outline ${listAddress(k.address)} for its items)${gatesLine(k.definition) ? `; ${gatesLine(k.definition)}` : ''}`);
  if (kinds.some((k) => isGoal(k.definition))) tail.push(`  ${ws.slug}#goals:${dayOf().slice(0, 4)}  its goals for a year, nested, with progress`);
  if (kinds.some((k) => k.definition.rules?.length)) tail.push(`  ${ws.slug}#rules  what its kinds' rules do by themselves, and how each stands`);
  if (kinds.length) tail.push(`  ${ws.slug}#unused  its stages, rules, board views, and shared saved queries nobody used in ${UNUSED_DAYS} days`);
  const coverage = await coverageOf(ctx.db, ws.id);
  if (coverage?.parts) tail.push(`  ${ws.slug}#coverage  ${shares(coverage)}`);
  // Its documents fill the room the rest leaves, and a page that stops names the call for the next.
  const room = BUDGET.outlineChars - [...lines, ...tail].join('\n').length - 200;
  return fit([...lines, ...pageOf(docs.map(docLine), 1, Math.max(1000, room), ws.slug), ...tail], `vantage_find with in: ${ws.slug}`);
}

/** The folders that name a page template, each with it: their pages carry its fields (VAN-3046). */
async function namedFolders(ctx: AppContext, p: Principal, workspaceId: string): Promise<string[]> {
  const all = await foldersOf(ctx.db, workspaceId);
  if (!all.some((f) => f.template)) return [];
  const [hidden, paths] = [await hiddenFolders(ctx.db, p, workspaceId, all), folderPaths(all)];
  return all.flatMap((f) => (f.template && !hidden.has(f.id) ? [`  folder ${paths.get(f.id)!.join(FOLDER_SEP)}  its pages carry the fields of ${f.template} (guide#page-fields)`] : []));
}

/** A page of a workspace's documents, from the nth, counted from 1 (VANW-912). */
export const workspaceDocuments = (ctx: AppContext, p: Principal, slug: string, part: string): Promise<string> => workspace(ctx, p, slug, Number(DOCUMENTS_PART.exec(part)?.[1] ?? 1));

/** The lines from the nth, counted from 1, that fit in room; when more follow, a last line names the call that reads them. */
function pageOf(lines: readonly string[], from: number, room: number, ws: string): string[] {
  const out: string[] = [];
  let used = 0;
  let i = Math.max(1, from) - 1;
  for (; i < lines.length; i++) {
    used += lines[i]!.length + 1;
    if (used > room && out.length) break;
    out.push(lines[i]!);
  }
  if (i < lines.length) out.push(`  documents ${n(from)} to ${n(i)} of ${n(lines.length)} shown. more: vantage_outline ${ws}#documents:${i + 1}`);
  else if (!out.length) out.push(`  no document at ${n(from)}: the space holds ${n(lines.length)}`);
  return out;
}

async function document(ctx: AppContext, p: Principal, a: { workspace: string; document: string }): Promise<string> {
  const { ws, doc, head } = await requireDocumentAt(ctx, p, a, 'viewer');
  const address = `${ws.slug}/${doc.slug}`;
  const leased = leasesText(await leasesAt(ctx.db, p.orgId, [address]), address, p);
  const narrowed = await readerNarrowing(ctx.db, p, doc);
  const yaml = narrowYaml(narrowed, head.yaml);
  const lines = [`${address}: ${doc.name}  version ${head.id}  ${n(yaml.length)} chars, ${n(countLines(yaml))} lines${leased}`, `link: ${documentLink(ctx, ws.slug, doc.slug)}`];
  const pages = shownPages(narrowed, pagePaths(head));
  const allPages = pagePaths(head);
  const files = head.attachments.filter((x) => !allPages.includes(x.path));
  const tail: string[] = [];
  if (pages.length) {
    tail.push('', `pages (${pages.length}); outline one for its headings:`);
    for (const path of pages) {
      const body = narrowPage(narrowed, path, (await readPage(ctx, head, path)) ?? '') ?? '';
      tail.push(`  ${address}/${path}  ${n(body.length)} chars, ${n(headings(body).length)} headings`);
    }
  }
  if (files.length) tail.push('', `files: ${files.map((f) => f.path).join(', ')}`);
  tail.push(...(await linkLines(ctx, doc.id)));
  const docs = await docsLine(ctx, doc.org_id, address, head.yaml);
  if (docs) lines.push(docs);
  lines.push(...pageFactLines(address, await pageFacts(ctx, p, { workspace: ws, document: doc })));
  const why = (await staleAmong(ctx, p, [address])).get(address);
  if (why) lines.push(staleWords(why, address));
  const room = Math.max(1000, BUDGET.outlineChars - 1200 - tail.join('\n').length);
  return fit([...lines, ...yamlOutline(yaml, room), ...tail], `vantage_find with in: ${address}`);
}

/** The documents of the workspace this one names (VAN-3040), with how many references; what names it is the outline's last part, from the link index (VAN-3045). */
async function linkLines(ctx: AppContext, documentId: string): Promise<string[]> {
  const rows = await ctx.db.query<{ way: string; ws: string; slug: string; n: number }>(
    `select 'to' as way, w.slug as ws, d.slug, count(*)::int as n from links l join documents d on d.id = l.target_id join workspaces w on w.id = d.workspace_id where l.source_id = $1 and l.rel in ('box', 'link', 'figure') and w.disabled_at is null group by w.slug, d.slug
     order by 1, 2, 3`,
    [documentId],
  );
  const line = (way: string, label: string): string[] => {
    const hits = rows.filter((r) => r.way === way);
    return hits.length ? [`${label}: ${hits.map((r) => `${r.ws}/${r.slug} (${r.n})`).join(', ')}`] : [];
  };
  const out = line('to', 'links to');
  return out.length ? ['', ...out] : [];
}

/** The contract and what may be stale, in one line, when the document keeps docs. */
async function docsLine(ctx: AppContext, orgId: string, address: string, yaml: string): Promise<string | undefined> {
  const d = parseDocumentText(yaml).document;
  if (!d?.docs && !d?.evidence?.length) return undefined;
  const c = d.docs;
  const parts = [c?.kind, c?.repository, c?.audience ? `for ${c.audience}` : undefined, c?.pages?.length ? `must have ${c.pages.join(', ')}` : undefined].filter(Boolean);
  const stale = d.evidence?.length ? await staleOf(ctx, orgId, address, yaml) : undefined;
  const ties = stale?.count !== undefined ? `${plural(d.evidence!.length, 'evidence tie')}, ${stale.count} may be stale: vantage_read ${address}/${STALE}` : d.evidence?.length ? `${plural(d.evidence.length, 'evidence tie')}; ${address}/${STALE} says why none can be read` : undefined;
  return `docs: ${[...parts, ties].filter(Boolean).join('; ')}`;
}

async function page(ctx: AppContext, p: Principal, a: Address): Promise<string> {
  const t = await readThing(ctx, p, a);
  const hs = headingOutline(t.text);
  const leased = leasesText(await leasesAt(ctx.db, p.orgId, [t.address]), t.address, p);
  return fit([`${t.address}  version ${t.version}  ${n(t.text.length)} chars, ${n(countLines(t.text))} lines${leased}`, ...(hs.length ? hs : ['no headings; read it by lines: #L1-80'])], `vantage_find with in: ${t.address}`);
}

async function record(ctx: AppContext, p: Principal, ref: string): Promise<string> {
  const { decision: d, version, revisions } = await recordAt(ctx, p, ref);
  const t = await readThing(ctx, p, { kind: 'record', ref: d.ref });
  const cited = await decisionCitations(ctx, p, d.ref);
  const lines = [
    `${d.ref}: ${d.title}  version ${version}  ${n(t.text.length)} chars${leasesText(await leasesAt(ctx.db, p.orgId, [d.ref]), d.ref, p)}`,
    `${d.status}; category ${d.category} ${d.categoryName}; decided ${d.decidedOn ?? 'not recorded'}; updated ${d.updatedOn}; owner ${d.owner ?? 'none'}; written by ${d.authors.join(', ') || 'not recorded'}${d.deciders.length ? `; with ${d.deciders.join(', ')}` : ''}`,
    ...(d.promotion ? [`promotion to ${d.promotion.to} waits on ${d.promotion.owner}, asked by ${d.promotion.by ?? 'someone'} at ${d.promotion.at}`] : []),
    ...(d.revision ? [`revision waits on ${d.waitsOn?.rulers.join(', ') || 'its rulers'}: proposed by ${d.revision.by ?? 'someone'}${d.revision.via ? ` through ${d.revision.via}` : ''} at ${d.revision.at}, changes ${d.revision.fields.join(', ')}${d.revision.clash ? ' (clash: the record changed in the same lines since, so it is back with its proposer to write again)' : d.revision.moved ? ' (the record changed since; the diff is the revision on the record as it reads now)' : ''}: ${d.revision.why}`, ...d.revision.diff.map((l) => `  ${l}`)] : []),
    ...(d.reach ? [`reach if accepted: ${d.reach}`] : []),
    ...(d.unproven ? [`design unproven: ${d.unproven}`] : []),
    ...(d.challenges.length ? [`challenges waiting on its rulers: ${d.challenges.map((c) => `conflicts/${c.number}`).join(', ')}; work to the record as it stands until they rule`] : []),
    ...(d.supersededBy ? [`superseded by ${d.supersededBy.ref} ${d.supersededBy.title}`] : []),
    ...(d.supersedes ? [`supersedes ${d.supersedes.ref} ${d.supersedes.title}`] : []),
    ...(d.aliases.length ? [`formerly ${d.aliases.join(', ')}`] : []),
    `link: ${titledLink(d.ref, d.title, recordLink(ctx, d.workspace, d.ref))}`,
    ...headingOutline(t.text, 2),
  ];
  if (d.governs.length) lines.push(`governs: ${d.governs.map((g) => `${g.workspace}/${g.document} ${g.box ? `box ${g.box}` : `view ${g.view}`}`).join('; ')}`);
  const docs = cited.documents.slice(0, 10).map((x) => `${x.workspace}/${x.document} (${x.places.map((y) => `${y.kind} ${y.id}`).join(', ')})`);
  const recs = cited.records.slice(0, 10).map((x) => x.ref);
  const total = cited.documents.length + cited.records.length + cited.hidden;
  lines.push(total ? `cited by ${n(total)}: ${[...docs, ...recs].join('; ')}${cited.hidden ? `; ${cited.hidden} more you cannot open` : ''}` : 'cited by nothing yet');
  // What the hub keeps beside the record (VAN-3022): who accepted it, its items, its history, and its comments.
  if (d.accepted) lines.push(`accepted by ${d.accepted.by ?? 'a person no longer on the hub'}${d.accepted.via ? ` through ${d.accepted.via}` : ''} at ${d.accepted.at}`);
  const items = await itemsOfRecord(ctx, p, d.id);
  lines.push(items.length ? `items ${n(items.length)}: ${items.slice(0, 10).map((i) => `${i.key} (${i.state})`).join(', ')}${items.length > 10 ? `; ${items.length - 10} more on its page` : ''}` : 'no item links it yet');
  const newest = revisions[0];
  lines.push(`history: ${n(revisions.length)} revision${revisions.length === 1 ? '' : 's'}${newest ? `, newest ${newest.created_at.toISOString()} by ${newest.author_label ?? 'someone'}: ${newest.message || 'saved'}` : ''}; vantage_tool vantage_history ${d.ref}`);
  const open = (await listComments(ctx.dbRead, onRecord(d.id), { open: true })).length;
  lines.push(`comments: ${open ? `${n(open)} open; vantage_tool vantage_comments with record: ${d.ref}` : 'none open'}`);
  return fit(lines, `vantage_read ${d.ref}#decision`);
}

async function registry(ctx: AppContext, p: Principal, prefix: string, part: string | undefined): Promise<string> {
  const { row } = await requireRegistry(ctx, p, prefix, 'viewer');
  // The sweep's hand-out: the registry's accepted records, oldest first (VAN-3072).
  if (part !== undefined && isSweepPart(part)) return fit((await sweepText(ctx, p, prefix, part, 'outline')).split('\n'), `vantage_read ${row.prefix}#sweep`);
  const filter: { category?: number; status?: DecisionStatus } = {};
  if (part !== undefined) {
    if (/^\d$/.test(part)) filter.category = Number(part);
    else if ((STATUSES as readonly string[]).includes(part.toLowerCase())) filter.status = part.toLowerCase() as DecisionStatus;
    else throw badRequest(`a registry's part is a category digit (${prefix}#3), a status (${prefix}#accepted), or the sweep's order (${prefix}#sweep)`);
  }
  const records = await listDecisions(ctx, p, prefix, filter);
  const leased = await leasesAt(ctx.db, p.orgId, records.map((r) => r.ref));
  const lines = [`${row.prefix}: ${row.name}  ${n(records.length)} record${records.length === 1 ? '' : 's'}${part ? ` in #${part}` : ''}; categories ${schemeText(row.categories)}`, ...records.map((r) => `${listLine(r)}${leasesText(leased, r.ref, p)}`)];
  if (!part) lines.push('', `A new record: vantage_write to ${row.prefix} with this text, filled in:`, RECORD_TEMPLATE.trimEnd());
  return fit(lines, `vantage_outline ${row.prefix}#<category digit or status>, or vantage_find with in: ${row.prefix}`);
}

/** An outline of a thing ends with its permanent address and what links to it (VAN-3045). */
async function withLinks(ctx: AppContext, p: Principal, address: string, out: string): Promise<string> {
  const found = await resolve(ctx.db, p.orgId, address);
  if (!found || found.thing.deleted_at || found.part !== undefined) return out;
  return [out.trimEnd(), `id: x/${found.thing.id}`, ...linkedLines(await linkedFrom(ctx, p, found.thing))].join('\n');
}

/** An item's outline, with what links to it; the public view of a request names no link its team made. */
async function itemOutlined(ctx: AppContext, p: Principal, key: string): Promise<string> {
  const f = await findReadable(ctx, p, key);
  const text = fit((await itemOutline(ctx, p, key)).split('\n'), `vantage_read ${key}`);
  return f.publicly ? text : withLinks(ctx, p, key, text);
}

export async function outline(ctx: AppContext, p: Principal, given: Address): Promise<string> {
  const a = await placeAddress(ctx, p, given);
  switch (a.kind) {
    case 'kind':
      return fit((await kindOutline(ctx, p, a.prefix, a.part)).split('\n'), `vantage_outline ${listAddress(a.prefix)}#<state>`);
    case 'item':
      return itemOutlined(ctx, p, a.key);
    case 'root':
      return root(ctx, p);
    case 'guide':
      return guideOutline(guideDoor(p));
    case 'schema':
      return schemaOutline();
    case 'scopes':
      return fit(await scopesOutline(ctx, p), 'vantage_read scopes#scopes.<id>');
    case 'scope':
      return fit(await scopeOutline(ctx, p, a.id), `vantage_read scopes/${a.id}#<field>`);
    case 'time':
      return fit(timeOutline(await timeSetting(ctx.dbRead, p.orgId)), 'vantage_read time');
    case 'load':
      return fit(await loadOutline(ctx, p, a.hours), `vantage_read ${loadAddress(a.hours)}#<section>`);
    case 'playbook':
      return fit(await playbookOutline(ctx, p, a.space), `vantage_read ${thingAddress(a)}#answers.<question>`);
    case 'load-budgets':
      return fit((await loadBudgetsThing(ctx, p)).text.trimEnd().split('\n'), `vantage_read ${LOAD_BUDGETS}`);
    case 'hub':
      return fit(await hubOutline(ctx, p), 'vantage_read hub#<section>');
    case 'sprout-console':
      return fit(consoleOutline(p), 'vantage_read admin/sprout/<page>');
    case 'wakes':
      return fit(await wakesOutline(ctx, p), 'vantage_read wakes#<section>');
    case 'friction':
      return fit(await frictionOutline(ctx, p, can(p, 'friction', 'read')), 'vantage_read friction#<section>');
    case 'friction-points':
      return fit(await pointsLines(ctx, p), 'vantage_read friction/points/<slug>');
    case 'features':
      return fit((await featuresThing(ctx, p)).text.trimEnd().split('\n'), 'vantage_read features/<key>');
    case 'feature':
      return fit((await featureThing(ctx, p, a.key)).text.trimEnd().split('\n'), `vantage_read features/${a.key}`);
    case 'catalog-thing':
      return fit([thingAddress(a), ...headingOutline((await catalogThingText(ctx, p, a.thing)).text, 2)], `vantage_read ${thingAddress(a)}#<part>`);
    case 'friction-point':
      return fit((await pointThing(ctx, p, a.slug)).text.trimEnd().split('\n'), `vantage_read friction/points/${a.slug}`);
    case 'hub-settings':
      return fit((await hubSettingsThing(ctx, p)).text.trimEnd().split('\n'), `vantage_read ${HUB_SETTINGS}`);
    case 'timesheet': {
      const t = await timesheetThing(ctx, p, a.period, a.person);
      return fit(sheetOutline(t), `vantage_read ${t.address}`);
    }
    case 'person': {
      const t = await personThing(ctx, p, a.who);
      return fit(t.text.split('\n').filter((l) => l.startsWith('#')), `vantage_read ${t.address}`);
    }
    case 'day':
      return fit(await yourDayOutline(ctx, p, a.day), `vantage_read ${dayAddress(a.day)}#<HH:MM>`);
    case 'page-templates':
      return fit(await pageTemplatesOutline(ctx, p, a.ref), 'vantage_read page-templates/<name>');
    case 'glossary':
      return fit(await glossaryOutline(ctx, p, a.workspace), `vantage_read ${glossaryAddress(a.workspace)}#<word>`);
    case 'goals':
      return fit(await goalsPlaceLines(ctx, p, a.cut, a.part), `vantage_outline "?base: goal"`);
    case 'standards':
      return fit(await standardsOutline(ctx, p), 'vantage_outline standard/<scope>');
    case 'policies':
      return fit(policiesOutline(await policiesDoc(ctx.dbRead, p.orgId)), 'vantage_read policies#<layer>');
    case 'steering':
      return fit(steeringOutline(await steeringDoc(ctx, p)), 'vantage_read steering#scopes.<id>');
    case 'analytics-grants':
      return fit(grantsOutline(await grantsDoc(ctx, p)), 'vantage_read analytics-grants#scopes.<id>');
    case 'governance':
      return fit((await governanceThing(ctx, p)).text.split('\n').filter((l) => l.startsWith('#') || l.startsWith('- high') || l.startsWith('- medium') || /^\d+ finding/.test(l)), 'vantage_read governance#<section>');
    case 'favorites':
      return fit(await favoritesOutline(ctx, p), `vantage_read favorites`);
    case 'standard':
      return fit(await standardOutline(ctx, p, a.scope), 'vantage_read standard/<scope>#<area>');
    case 'conflicts':
      return fit(await conflictsOutline(ctx, p), 'vantage_read conflicts/<n>');
    case 'conflict':
      return fit((await conflictThing(ctx, p, a.number)).text.split('\n'), `vantage_read conflicts/${a.number}`);
    case 'exceptions':
      return fit(await exceptionsOutline(ctx, p), 'vantage_read exceptions/<n>');
    case 'exception':
      return fit((await readException(ctx, p, a.number)).text.split('\n'), `vantage_read exceptions/${a.number}`);
    case 'showcases':
      return fit((await showcasesText(ctx, p, a.workspace)).split('\n'), `vantage_read ${a.workspace ? `showcases/${a.workspace}` : 'showcases'}`);
    case 'delegations':
      return fit(await standingsOutline(ctx, p), 'vantage_read delegations/<n>');
    case 'delegation':
      return fit((await readStanding(ctx, p, a.number)).text.split('\n'), `vantage_read delegations/${a.number}#acts`);
    case 'help':
      if (a.page === OWN) return fit((await helpFor(ctx, p, a.page)).text.split('\n'), `vantage_find in: ${HELP}`);
      return a.page === undefined ? fit([...helpOutline(), ...(await ownOutline(ctx, p))], `vantage_find in: ${HELP}`) : fit([`${HELP}/${a.page}`, ...headingOutline((await helpFor(ctx, p, a.page)).text, 3)], `vantage_read ${HELP}/${a.page}`);
    case 'jobs': {
      if (!a.name) return fit(shippedJobsOutline().split('\n'), 'vantage_read jobs/<name>');
      const job = shippedJob(a.name);
      if (!job) throw new HttpError(404, `Vantage ships no job ${a.name}; outline jobs for the list`);
      return fit(shippedJobText(job).split('\n').filter((l) => l.startsWith('#') || l.startsWith('- **')), `vantage_read jobs/${job.name}`);
    }
    case 'installs':
      return fit(await installsOutline(ctx, p), 'vantage_read installs/<id>');
    case 'install':
      return fit((await readInstall(ctx, p, a.id)).text.split('\n'), `vantage_read installs/${a.id}`);
    case 'routines':
      return fit(await routinesOutline(ctx, p), 'vantage_read routines/<n>');
    case 'routine':
      return fit((await readRoutine(ctx, p, a.number)).text.split('\n'), `vantage_read routines/${a.number}#runs`);
    case 'budgets':
      return fit((await readBudgets(ctx, p)).split('\n'), 'vantage_read budgets');
    case 'status':
      return fit((await statusOutline(ctx, p, a.at)).split('\n'), `vantage_read status/${a.at}`);
    case 'program':
      // The card is the outline, whatever part is named: every part inside its budget, each naming the read for the rest. Only a read of #since moves the bookmark.
      return fit((await programThing(ctx, p, a.scope)).text.split('\n'), `vantage_read program/${a.scope}#<part>`);
    case 'runs':
      // A run's outline is its read: each part stays inside its budget and names the read for the rest.
      return fit((await runsThing(ctx, p, a.id, a.part)).split('\n'), `vantage_read runs/${a.id}#<part>`);
    case 'analytics':
      return fit((await analyticsThing(ctx, p, a.id, a.part)).split('\n'), `vantage_read analytics/${a.id}#<part>`);
    case 'utilization':
      return fit((await utilizationThing(ctx, p, a.id, a.part)).split('\n'), `vantage_read utilization/${a.id}#<part>`);
    case 'ask':
      return fit((await askText(ctx, p, a.text)).split('\n'), `vantage_outline "?${a.text} limit: 15", then the page it names next`);
    case 'queries':
      return fit((await queriesText(ctx, p)).split('\n'), 'GET /api/v1/queries');
    case 'query':
      return fit((await savedOutline(ctx, p, a.slug)).split('\n'), `vantage_outline "?saved: ${a.slug} page: 2"`);
    case 'dashboards':
      return fit((await dashboardsText(ctx, p, a.workspace)).split('\n'), `vantage_outline ${a.workspace}/dashboards/<slug>`);
    case 'dashboard':
      return fit((await dashboardOutline(ctx, p, a.workspace, a.slug)).split('\n'), `vantage_read ${a.workspace}/dashboards/${a.slug}`);
    case 'request':
      return fit((await doorText(ctx, p, a.at)).split('\n'), a.at ? `vantage_find in: request/${a.at}` : 'vantage_read request/<space>');
    case 'reading':
      return fit((await readingThing(ctx, p, a.of)).text.trimEnd().split('\n'), `vantage_read reading/${a.of}`);
    case 'why':
    case 'breaks':
    case 'stale':
      return fit((await readThing(ctx, p, a)).text.trimEnd().split('\n'), `vantage_read ${thingAddress(a)}`);
    case 'mine':
      return fit((await mineAt(ctx, p, a.part)).split('\n'), a.part === undefined ? 'GET /api/v1/items?list=mine' : `vantage_read @me#${a.part}`);
    case 'workspace':
      if (a.part && DOCUMENTS_PART.test(a.part)) return workspace(ctx, p, a.workspace, Number(DOCUMENTS_PART.exec(a.part)![1] ?? 1));
      if (a.part && UNUSED_PART.test(a.part)) return fit((await workspaceUnused(ctx, p, a.workspace, a.part)).split('\n'), `vantage_read ${a.workspace}#unused`);
      if (a.part && COVERAGE_PART.test(a.part)) return fit((await coverageText(ctx, p, a.workspace)).split('\n'), `vantage_read ${a.workspace}#coverage`);
      if (a.part && RULES_PART.test(a.part)) return fit((await workspaceRules(ctx, p, a.workspace)).split('\n'), `vantage_read ${a.workspace}#rules`);
      return a.part ? fit((await workspaceGoalsText(ctx, p, a.workspace, a.part)).split('\n'), `vantage_outline "?workspace: ${a.workspace} base: goal"`) : workspace(ctx, p, a.workspace);
    case 'document':
      return withLinks(ctx, p, `${thingAddress(a)}${a.part !== undefined ? `#${a.part}` : ''}`, await document(ctx, p, a));
    case 'page':
      return withLinks(ctx, p, `${thingAddress(a)}${a.part !== undefined ? `#${a.part}` : ''}`, await page(ctx, p, a));
    case 'journal':
      return journalOutline(ctx, p, a.workspace, a.part);
    case 'journal-day':
      return fit((await dayOutline(ctx, p, a.workspace, a.day)).split('\n'), `vantage_read ${a.workspace}/${JOURNAL}/${a.day}#L1-200`);
    case 'record':
      return withLinks(ctx, p, a.ref, await record(ctx, p, a.ref));
    case 'registry':
      return registry(ctx, p, a.prefix, a.part);
  }
  throw badRequest(`${thingAddress(a)} is not an address`);
}
