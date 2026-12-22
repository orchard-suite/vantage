/**
 * The two verbs that change things. Patch swaps exact strings or sets YAML
 * by path, on the text as it stands. Write takes whole texts. Both end in
 * the same commit: a document and its pages save as one version through
 * saveDocument, and a record through the decision service, so the strict
 * save, the citation index, and the audit entry hold for every door.
 */
import { ownSpace } from '../areas/area.ts';
import { commitStatus } from '../status/write.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Surface } from '../audit.ts';
import { applyEdits, EditOperationSchema, pathLines } from '../documents/edit.ts';
import { decodeAssets } from '../documents/assets.ts';
import { incomingFiles, pageFiles, readPage } from '../documents/pages.ts';
import { mergeText } from '../documents/merge.ts';
import { saveDocument } from '../documents/save.ts';
import { createDecision, updateDecision, whoOf } from '../decisions/write.ts';
import type { Decision } from '../decisions/types.ts';
import { HttpError, badRequest } from '../http.ts';
import { lineRange, markdownRange, type Edit, type Range } from '@vantage/mcp';
import { isPlace, place } from './place.ts';
import { parseAddress, partOf, thingAddress, type Address } from './address.ts';
import { changedFields, createInput, parseRecordText, recordText } from './record-text.ts';
import { documentAt, pagePaths, readThing, recordAt, type DocumentAt } from './things.ts';
import { workspaceAt } from './workspace-at.ts';
import { commitItem, itemThing, notAnItem, placeAddress } from './items.ts';
import { mixedLine, notSaved, pageSentAsDocument, taught, topicOf, type Topic } from './teach.ts';
import { documentLink, recordLink } from './links.ts';
import { writeScopes } from '../scopes/write.ts';
import { SCOPES } from '../scopes/text.ts';
import { refuseStandardWrite, writeStandardSettings } from '../standards/write.ts';
import { refuseScopeWrite } from '../scopes/profile.ts';
import { STANDARD } from '../standards/text.ts';
import { changePolicies, parsePoliciesText, POLICIES } from '../decisions/policy-text.ts';
import { changeSteering, parseSteeringText, STEERING } from '../steering/text.ts';
import { ANALYTICS_GRANTS, changeGrants, parseGrantsText } from '../analytics/grants.ts';
import { FAVORITES, writeFavoritesText } from '../favorites/text.ts';
import { CONFLICTS, flagConflict, ruleConflict } from '../standards/conflicts.ts';
import { EXCEPTIONS } from '../standards/exceptions.ts';
import { askException, rewriteException } from '../standards/exception-write.ts';
import { commitWork, isWorkAddress, type WorkAddress } from './work-change.ts';
import { writeStanding } from '../tracking/standing-text.ts';
import { DELEGATIONS } from '../tracking/standing.ts';
import { QUERIES, savedLink, writeSaved } from '../tracking/saved-query.ts';
import { commitDashboard } from '../dashboards/text.ts';
import { describeBroken, describeStranded } from '../documents/links.ts';
import { baseOf, rememberWrites, withLeases } from './rewrite.ts';
import { withoutReadNotes } from './read-lines.ts';
import { journalDayForPatch, writeJournalDay } from '../journal/text.ts';
import { OPS, headingOf, isPagesDocument, pagesYaml, refuseOpsJournal } from '../journal/ops.ts';
import type { AwayData } from '../documents/away.ts';
import { standingTogether } from './together.ts';
import { markedText, proposalHolds } from '../tracking/held.ts';

export interface ChangeResult {
  /** The thing as the hub names it now; a new record's is the citation it was given. */
  readonly address: string;
  readonly status: 'saved' | 'created' | 'unchanged' | 'conflict' | 'refused';
  readonly version?: string;
  readonly link?: string;
  /** One line a person or an agent can read. */
  readonly message: string;
  /** For a conflict: the text with both sides marked. */
  readonly preview?: string;
  /** For a conflict in a page: the page. */
  readonly path?: string;
  /** The answer handed over the whole thing at its version, so the writer now holds it. */
  readonly readWhole?: boolean;
}

export interface ChangeOptions {
  readonly message?: string | undefined;
  readonly surface: Surface;
  /** A record wording fix: Last updated stays. */
  readonly minor?: boolean | undefined;
}

export interface DocumentWork {
  readonly key: string;
  readonly workspace: string;
  /** The slug the address names; undefined for a new document named after its title. */
  readonly slug: string | undefined;
  yaml: string | undefined;
  readonly pages: Map<string, string>;
  /** The version the caller's text was read from; the head when absent. */
  base: string | undefined;
  /** What a new document is, written into an area of a space (VAN-2040). */ as?: string | undefined;
}

interface RecordWork {
  /** A citation, or a registry prefix for a new record. */
  readonly target: string;
  readonly create: boolean;
  text: string;
  base: string | undefined;
  /** What a new record is, written into a registry in an area of a space (VAN-2040). */ readonly as?: string | undefined;
}


async function commitDocument(ctx: AppContext, p: Principal, w: DocumentWork, assets: Readonly<Record<string, Uint8Array>> | undefined, opts: ChangeOptions, together: Readonly<Record<string, AwayData>>): Promise<ChangeResult> {
  const ws = await workspaceAt(ctx, p, w.workspace, 'author');
  const at = w.slug ? await documentAt(ctx, p, { workspace: ws.slug, document: w.slug }, 'author') : undefined;
  // A page written to a pages document gets its doc view; in a person's own space, or as ops, the first page makes the document (VAN-3083, JNL-3001).
  const pagesDoc = w.slug !== undefined && w.yaml === undefined && w.pages.size > 0 && (at?.head ? isPagesDocument(at.head.yaml) : w.slug === OPS || ownSpace(ws));
  const yaml = pagesDoc ? pagesYaml(w.slug!, at?.head?.yaml, w.pages.keys(), w.pages) : (w.yaml ?? at?.head?.yaml);
  const named = w.slug ? `${ws.slug}/${w.slug}` : ws.slug;
  if (w.yaml !== undefined && pageSentAsDocument(w.yaml)) return { address: named, status: 'refused', message: pageSentAsDocument(w.yaml, w.slug ? named : `${named}/<document>`)! };
  if (yaml === undefined) return { address: named, status: 'refused', message: `${named} is not saved yet; write its YAML at ${named} in the same call as its pages` };
  const r = await saveDocument(ctx, {
    orgId: p.orgId,
    workspaceId: ws.id,
    documentId: at?.doc.id,
    slug: at ? undefined : w.slug,
    // A new document with no title of its own takes its first page's `# ` heading (VANW-911).
    name: at || TITLED.test(yaml) ? undefined : headingOf([...w.pages.values()][0]),
    yaml,
    together,
    files: incomingFiles(ctx, p.orgId, { ...(assets ?? {}), ...pageFiles(Object.fromEntries(w.pages)) }),
    message: opts.message,
    expectedVersionId: at?.head ? (w.base ?? at.head.id) : undefined,
    authorUserId: p.userId, writer: p, placed: { as: w.as },
    who: whoOf(p),
    surface: opts.surface,
  });
  const address = `${ws.slug}/${r.document.slug}`;
  if (r.status === 'conflict') return { address, status: 'conflict', version: r.head.id, message: `conflict${r.path ? ` in page ${r.path}` : ''}: ${r.conflicts} region(s) changed on both sides; the head is ${r.head.id}. Read it again and patch the text as it stands`, preview: r.preview, ...(r.path ? { path: r.path } : {}) };
  const moved = (r.moved.length ? ` These records moved; cite them as they are now: ${r.moved.map((m) => `${m.cited} is ${m.ref}`).join(', ')}.` : '') + (r.broken.length ? ` Warning: pages in other documents now name what this save took away; fix them: ${r.broken.slice(0, 12).map(describeBroken).join('; ')}${r.broken.length > 12 ? `; and ${r.broken.length - 12} more` : ''}.` : '') + (r.status === 'saved' && r.unmended?.length ? ` Warning: links broken before this save are still broken: ${r.unmended.slice(0, 12).map((f) => f.message).join('; ')}.` : '') + (r.status === 'saved' && r.gates?.length ? ` Warning: this space checks by proof, and this kind draws its own gate that only a person passes, so its items wait there for them: ${r.gates.join('; ')}. Keep it on purpose, or draw it as the check (step: check) so the space's setting decides (guide#who-does-each-step).` : '') + (r.stranded.length ? ` Warning: items still link to boxes or views this save took away; relink or unlink them with vantage_item: ${r.stranded.slice(0, 12).map(describeStranded).join('; ')}${r.stranded.length > 12 ? `; and ${r.stranded.length - 12} more` : ''}.` : '');
  if (r.status === 'unchanged') return { address, status: 'unchanged', version: r.version.id, link: documentLink(ctx, ws.slug, r.document.slug), message: `unchanged: ${address} is still version ${r.version.id}.${moved}` };
  return { address, status: at ? 'saved' : 'created', version: r.version.id, link: documentLink(ctx, ws.slug, r.document.slug), message: `saved ${address} version ${r.version.id}${r.merged ? ' (merged with a change made since you read it)' : ''}.${moved}` };
}


/** A document's YAML that names its own title. */
const TITLED = /^title:[ \t]*\S/m;

async function commitRecord(ctx: AppContext, p: Principal, w: RecordWork, opts: ChangeOptions): Promise<ChangeResult> {
  if (w.create) {
    const input = createInput(parseRecordText(w.text)), d = await createDecision(ctx, p, w.target, input, { as: w.as });
    return { address: d.ref, status: 'created', version: (await recordAt(ctx, p, d.ref)).version, link: recordLink(ctx, d.workspace, d.ref), message: `created ${d.ref}: ${d.title}${await proposalHolds(ctx, p.orgId, d)}${markedText(input.touches)}` };
  }
  const at = await recordAt(ctx, p, w.target, 'author');
  const current = recordText(at.decision);
  let next = w.text;
  if (w.base !== undefined && w.base !== at.version) {
    const base = at.revisions.find((r) => r.id === w.base);
    if (!base) throw badRequest(`${w.base} is not a version of ${at.decision.ref}`);
    const m = mergeText(recordText(base.snapshot as unknown as Decision), current, w.text);
    if (!m.ok) return { address: at.decision.ref, status: 'conflict', version: at.version, message: `conflict: ${m.conflicts} region(s) of ${at.decision.ref} changed on both sides since ${w.base}`, preview: m.preview };
    next = m.text;
  }
  const link = recordLink(ctx, at.decision.workspace, at.decision.ref);
  if (next === current) return { address: at.decision.ref, status: 'unchanged', version: at.version, link, message: `unchanged: ${at.decision.ref}` };
  const patch = changedFields(parseRecordText(current), parseRecordText(next));
  if (!Object.keys(patch).length) return { address: at.decision.ref, status: 'unchanged', version: at.version, link, message: `unchanged: ${at.decision.ref}` };
  const d = await updateDecision(ctx, p, at.decision.ref, { ...patch, ...(opts.minor ? { minor: true } : {}), ...(opts.message ? { message: opts.message.slice(0, 500) } : {}) });
  // A change the writer may not make alone waits as a revision, and the record in force stays as it was (VAN-3087).
  if (d.revision && d.revision.at !== at.decision.revision?.at) {
    const rulers = d.waitsOn?.rulers.join(', ') || 'its rulers';
    return { address: d.ref, status: 'saved', version: (await recordAt(ctx, p, d.ref)).version, link: recordLink(ctx, d.workspace, d.ref), message: `proposed a revision of ${d.ref} (${d.revision.fields.join(', ')}): you may not change it alone, so it waits on ${rulers}, who accept it in place or decline it at its link. The record in force is unchanged until then; tell your person it waits` };
  }
  const fields = Object.keys(patch).filter((k) => k !== 'changes' && k !== 'touches' && k !== 'builds' && k !== 'reverses' && k !== 'carries');
  return { address: d.ref, status: 'saved', version: (await recordAt(ctx, p, d.ref)).version, link: recordLink(ctx, d.workspace, d.ref), message: `saved ${d.ref} (${fields.join(', ')}); last updated ${d.updatedOn}${markedText(patch.touches)}` };
}

async function commitScopes(ctx: AppContext, p: Principal, text: string, opts: ChangeOptions): Promise<ChangeResult> {
  const r = await writeScopes(ctx, p, text, opts.surface);
  return { address: SCOPES, status: r.status, version: r.version, message: r.message };
}

async function commitPolicies(ctx: AppContext, p: Principal, text: string, opts: ChangeOptions): Promise<ChangeResult> {
  const r = await changePolicies(ctx, p, parsePoliciesText(text), opts.surface);
  return { address: POLICIES, status: r.status === 'preview' ? 'unchanged' : r.status, version: r.version, message: r.message };
}

async function commitSteering(ctx: AppContext, p: Principal, text: string, opts: ChangeOptions): Promise<ChangeResult> {
  const r = await changeSteering(ctx, p, parseSteeringText(text), opts.surface);
  return { address: STEERING, status: r.status, version: r.version, message: r.message };
}

async function commitStandard(ctx: AppContext, p: Principal, text: string, opts: ChangeOptions): Promise<ChangeResult> {
  const r = await writeStandardSettings(ctx, p, text, opts.surface);
  return { address: STANDARD, status: r.status, version: r.version, message: r.message };
}

async function commitGrants(ctx: AppContext, p: Principal, text: string, opts: ChangeOptions): Promise<ChangeResult> {
  const r = await changeGrants(ctx, p, parseGrantsText(text), opts.surface);
  return { address: ANALYTICS_GRANTS, status: r.status, version: r.version, message: r.message };
}

async function commitFavorites(ctx: AppContext, p: Principal, text: string, opts: ChangeOptions): Promise<ChangeResult> {
  const r = await writeFavoritesText(ctx, p, text, opts.surface);
  return { address: FAVORITES, status: r.status, version: r.version, message: r.message };
}

async function commitConflict(ctx: AppContext, p: Principal, n: number | undefined, text: string, opts: ChangeOptions): Promise<ChangeResult> {
  if (n === undefined) {
    const r = await flagConflict(ctx, p, text, opts.surface);
    return { address: `${CONFLICTS}/${r.number}`, status: 'created', version: String(r.number), message: r.message };
  }
  const r = await ruleConflict(ctx, p, n, text, opts.surface);
  return { address: `${CONFLICTS}/${n}`, status: r.status, version: String(n), message: r.message };
}

async function commitException(ctx: AppContext, p: Principal, n: number | undefined, text: string, opts: ChangeOptions): Promise<ChangeResult> {
  if (n === undefined) {
    const r = await askException(ctx, p, text, opts.surface);
    return { address: `${EXCEPTIONS}/${r.number}`, status: 'created', version: String(r.number), message: r.message };
  }
  const r = await rewriteException(ctx, p, n, text, opts.surface);
  return { address: `${EXCEPTIONS}/${n}`, status: r.status, version: String(n), message: r.message };
}

async function commitStanding(ctx: AppContext, p: Principal, n: number | undefined, text: string): Promise<ChangeResult> {
  const r = await writeStanding(ctx, p, n, text);
  return { address: `${DELEGATIONS}/${r.number}`, status: r.status, version: String(r.number), message: r.message };
}

async function commitQuery(ctx: AppContext, p: Principal, slug: string, text: string): Promise<ChangeResult> {
  const r = await writeSaved(ctx, p, slug, text);
  return { address: `${QUERIES}/${slug}`, status: r.status, message: r.message, link: savedLink(ctx, slug) };
}

async function settle(run: () => Promise<ChangeResult>, address: string, topic: Topic): Promise<ChangeResult> {
  try {
    return await run();
  } catch (err) {
    return { address, status: 'refused', message: `${address} was not saved: ${taught(err, topic)}` };
  }
}

export interface WriteInput {
  readonly address: string;
  readonly text: string;
  /** The version the text was read from, for a merge when the thing moved since. */
  readonly base?: string | undefined;
  /** A new document or record written into an area of a space: what it is, one of the kinds the area holds (VAN-2040). */
  readonly as?: string | undefined;
}

/** Writes whole texts. Writes to one document, its pages included, are one version. */
export async function write(ctx: AppContext, p: Principal, writes: readonly WriteInput[], assets: Readonly<Record<string, string>> | undefined, opts: ChangeOptions): Promise<ChangeResult[]> {
  const docs = new Map<string, DocumentWork>();
  const records: RecordWork[] = [];
  const items: { target: { create: true; prefix: string } | { create: false; key: string }; text: string; base: string | undefined; address: string }[] = [];
  const refused: ChangeResult[] = [];
  let scopes: string | undefined;
  let standard: string | undefined;
  let policies: string | undefined;
  let steering: string | undefined;
  let favorites: string | undefined;
  let grants: string | undefined;
  const conflicts: { number: number | undefined; text: string; address: string }[] = [];
  const exceptions: { number: number | undefined; text: string; address: string }[] = [];
  const standings: { number: number | undefined; text: string; address: string }[] = [];
  const statuses: { at: string; text: string; address: string }[] = [];
  const queries: { slug: string; text: string; address: string }[] = [];
  const journals: { workspace: string; day: string; text: string; base: string | undefined; address: string }[] = [];
  const boards: { workspace: string; slug: string; text: string; base: string | undefined; address: string }[] = [];
  const work: { a: WorkAddress; text: string; address: string }[] = [];
  const docWork = (workspace: string, slug: string | undefined, as: string | undefined): DocumentWork => {
    const key = `${workspace}/${slug ?? ''}`;
    let w = docs.get(key);
    if (!w) docs.set(key, (w = { key, workspace, slug, yaml: undefined, pages: new Map(), base: undefined }));
    w.as ??= as;
    return w;
  };
  const placed: Address[] = [];
  for (const given of writes) {
    try {
      const a = await placeAddress(ctx, p, parseAddress(given.address));
      if (partOf(a) !== undefined) throw badRequest('a write takes the whole thing; to change a part, vantage_patch');
      const x = { ...given, text: withoutReadNotes(given.text), base: await baseOf(ctx, p, a, given.base) };
      placed.push(a);
      if (a.kind === 'kind') items.push({ target: { create: true, prefix: a.prefix }, text: x.text, base: undefined, address: x.address });
      else if (a.kind === 'item') items.push({ target: { create: false, key: a.key }, text: x.text, base: x.base, address: x.address });
      else if (a.kind === 'workspace') Object.assign(docWork(a.workspace, undefined, x.as), { yaml: x.text });
      else if (a.kind === 'document') Object.assign(docWork(a.workspace, a.document, x.as), { yaml: await notAnItem(ctx, p, a, x.text), base: x.base });
      else if (a.kind === 'page') {
        if (a.document === OPS) refuseOpsJournal(a.workspace, a.page);
        const w = docWork(a.workspace, a.document, x.as);
        w.pages.set(a.page, x.text);
        w.base ??= x.base;
      } else if (a.kind === 'record') records.push({ target: a.ref, create: false, text: x.text, base: x.base });
      else if (a.kind === 'registry') records.push({ target: a.prefix, create: true, text: x.text, base: undefined, as: x.as });
      else if (a.kind === 'scopes') scopes = x.text;
      else if (a.kind === 'standards') standard = x.text;
      else if (a.kind === 'policies') policies = x.text;
      else if (a.kind === 'steering') steering = x.text;
      else if (a.kind === 'analytics-grants') grants = x.text;
      else if (a.kind === 'governance') refuseGovernanceWrite();
      else if (a.kind === 'favorites') favorites = x.text;
      else if (a.kind === 'standard') refuseStandardWrite(x.address);
      else if (a.kind === 'scope') refuseScopeWrite(x.address);
      else if (a.kind === 'conflicts') conflicts.push({ number: undefined, text: x.text, address: x.address });
      else if (a.kind === 'conflict') conflicts.push({ number: a.number, text: x.text, address: x.address });
      else if (a.kind === 'exceptions') exceptions.push({ number: undefined, text: x.text, address: x.address });
      else if (a.kind === 'exception') exceptions.push({ number: a.number, text: x.text, address: x.address });
      else if (a.kind === 'delegations') standings.push({ number: undefined, text: x.text, address: x.address });
      else if (a.kind === 'delegation') standings.push({ number: a.number, text: x.text, address: x.address });
      else if (a.kind === 'status') statuses.push({ at: a.at, text: x.text, address: x.address });
      else if (isWorkAddress(a)) work.push({ a, text: x.text, address: x.address });
      else if (a.kind === 'query') queries.push({ slug: a.slug, text: x.text, address: x.address });
      else if (a.kind === 'queries') throw badRequest('a saved query is written at queries/<slug>, the link it is opened by');
      else if (a.kind === 'journal-day') journals.push({ workspace: a.workspace, day: a.day, text: x.text, base: x.base, address: x.address });
      else if (a.kind === 'journal') throw badRequest(`a journal is written a day at a time: ${a.workspace}/journal/YYYY-MM-DD`);
      else if (a.kind === 'dashboard') boards.push({ workspace: a.workspace, slug: a.slug, text: x.text, base: x.base, address: x.address });
      else if (a.kind === 'dashboards') throw badRequest(`a dashboard is written at ${a.workspace}/dashboards/<slug>, the tab it shows as (guide#dashboards)`);
      else throw badRequest(`${x.address} is not a thing a write can make`);
    } catch (err) {
      refused.push({ address: given.address, status: 'refused', message: `${given.address} was not saved: ${taught(err, 'working-in-a-hub')}` });
    }
  }
  const decoded = await decodeAssets(ctx, p, assets);
  if (decoded && docs.size !== 1) refused.push({ address: 'assets', status: 'refused', message: 'assets go with the one document the call writes; this call writes ' + docs.size });
  const out: ChangeResult[] = [...refused];
  const togetherFor = standingTogether(docs.values());
  for (const w of docs.values()) out.push(await settle(() => commitDocument(ctx, p, w, docs.size === 1 ? decoded : undefined, opts, togetherFor(w)), w.slug ? `${w.workspace}/${w.slug}` : w.workspace, 'working-in-a-hub'));
  for (const r of records) out.push(await settle(() => commitRecord(ctx, p, r, opts), r.target, 'decision-records-in-a-hub'));
  for (const i of items) out.push(await settle(() => commitItem(ctx, p, i.target, i.text, i.base), i.address, 'working-with-items'));
  if (scopes !== undefined) out.push(await settle(() => commitScopes(ctx, p, scopes!, opts), SCOPES, 'scopes-and-owners'));
  if (standard !== undefined) out.push(await settle(() => commitStandard(ctx, p, standard!, opts), STANDARD, 'standards'));
  if (policies !== undefined) out.push(await settle(() => commitPolicies(ctx, p, policies!, opts), POLICIES, 'decision-records-in-a-hub'));
  if (steering !== undefined) out.push(await settle(() => commitSteering(ctx, p, steering!, opts), STEERING, 'steering-a-department'));
  if (favorites !== undefined) out.push(await settle(() => commitFavorites(ctx, p, favorites!, opts), FAVORITES, 'working-in-a-hub'));
  if (grants !== undefined) out.push(await settle(() => commitGrants(ctx, p, grants!, opts), ANALYTICS_GRANTS, 'analytics'));
  for (const c of conflicts) out.push(await settle(() => commitConflict(ctx, p, c.number, c.text, opts), c.address, 'standards'));
  for (const x of exceptions) out.push(await settle(() => commitException(ctx, p, x.number, x.text, opts), x.address, 'standards'));
  for (const x of standings) out.push(await settle(() => commitStanding(ctx, p, x.number, x.text), x.address, 'delegations-and-proposals'));
  for (const x of statuses) out.push(await settle(() => commitStatus(ctx, p, x.at, x.text), x.address, 'status-editions'));
  for (const x of work) out.push(await settle(() => commitWork(ctx, p, x.a, x.text), x.address, topicOf(x.a)));
  for (const x of queries) out.push(await settle(() => commitQuery(ctx, p, x.slug, x.text), x.address, 'queries'));
  for (const j of journals) out.push(await settle(() => writeJournalDay(ctx, p, j.workspace, j.day, j.text, { base: j.base, surface: opts.surface, message: opts.message }), j.address, 'journal'));
  for (const b of boards) out.push(await settle(() => commitDashboard(ctx, p, b.workspace, b.slug, b.text, b.base), b.address, 'dashboards'));
  await rememberWrites(ctx, p, out);
  return withLeases(ctx, p, placed, out);
}

/** Where `old` sits in `text`, as offsets, inside `scope` when one is given. */
function occurrences(text: string, old: string, scope: { start: number; end: number }): number[] {
  const out: number[] = [];
  for (let i = text.indexOf(old, scope.start); i >= 0 && i + old.length <= scope.end; i = text.indexOf(old, i + Math.max(1, old.length))) out.push(i);
  return out;
}

const lineAt = (text: string, offset: number): number => text.slice(0, offset).split('\n').length;

function offsets(text: string, range: Range | undefined): { start: number; end: number } {
  if (!range) return { start: 0, end: text.length };
  const lines = text.split('\n');
  const start = lines.slice(0, range.from - 1).reduce((s, l) => s + l.length + 1, 0);
  const end = lines.slice(0, range.to).reduce((s, l) => s + l.length + 1, 0);
  return { start, end: Math.min(text.length, end) };
}

/** The lines of `text` most like the first line of `old`, for a patch that missed. */
export function nearest(text: string, old: string): string {
  const probe = (old.split('\n').find((l) => l.trim()) ?? '').trim().toLowerCase();
  const words = probe.split(/\W+/).filter((w) => w.length > 2);
  if (!words.length) return '';
  const scored = text
    .split('\n')
    .map((l, i) => ({ l, i, score: words.filter((w) => l.toLowerCase().includes(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, 3);
  return scored.length ? ` Nearest lines: ${scored.map((x) => `L${x.i + 1}: ${x.l.trim().slice(0, 160)}`).join(' | ')}` : '';
}

/** A change to Markdown: placed by a part, or swapped for old. */
function markdownEdit(text: string, e: Edit, range: Range | undefined, where: string, refusal: string): string {
  if (isPlace(e.op)) return place(text, { ...e, op: e.op }, range);
  if (e.op) throw badRequest(refusal);
  return swap(text, e, range, where);
}

/** A change to YAML: by path, or swapped for old. */
function yamlOp(e: Edit): asserts e is Edit & { op?: 'set' | 'add' | 'remove' } {
  if (isPlace(e.op)) throw badRequest('before and after are for Markdown; YAML changes by set, add, or remove at a path, or by old and new');
}

function swap(text: string, e: Edit, range: Range | undefined, where: string): string {
  if (e.old === undefined || e.old === '') throw badRequest('an edit gives old, the text as it stands, and new');
  const hits = occurrences(text, e.old, offsets(text, range));
  if (!hits.length) throw badRequest(`old was not found in ${where}; it must match exactly, spaces and line breaks included.${nearest(text, e.old)}`);
  if (hits.length > 1 && !e.all) throw badRequest(`old is in ${where} ${hits.length} times (lines ${hits.slice(0, 8).map((h) => lineAt(text, h)).join(', ')}); give more of the text around it, name a part, or set all: true`);
  let out = text;
  for (const h of [...hits].reverse()) out = out.slice(0, h) + (e.new ?? '') + out.slice(h + e.old.length);
  return out;
}

interface Open {
  readonly kind: 'document' | 'record' | 'item' | 'scopes' | 'standards' | 'policies' | 'steering' | 'analytics-grants' | 'favorites' | 'conflict' | 'exception' | 'delegation' | 'routine' | 'budgets' | 'time' | 'timesheet' | 'load-budgets' | 'hub-settings' | 'status' | 'query' | 'journal' | 'sprout' | 'file' | 'dashboard';
  readonly key: string;
  failed?: string;
  doc?: { at: DocumentAt; yaml: string; pages: Map<string, string>; touched: Set<string>; yamlTouched: boolean };
  record?: { text: string; current: string };
  /** For a journal day or a dashboard: the version the patch started from. */
  revision?: string;
}

/** Applies edits to the text as it stands and saves each thing they touch: whole, or not at all. */
export async function patch(ctx: AppContext, p: Principal, edits: readonly Edit[], opts: ChangeOptions): Promise<ChangeResult[]> {
  const open = new Map<string, Open>();
  const order: string[] = [];
  const thing = async (a: Address): Promise<Open> => {
    if (a.kind === 'standard') refuseStandardWrite(thingAddress(a));
    if (a.kind === 'scope') refuseScopeWrite(thingAddress(a));
    if (a.kind === 'governance') refuseGovernanceWrite();
    if (a.kind !== 'document' && a.kind !== 'page' && a.kind !== 'record' && a.kind !== 'item' && a.kind !== 'scopes' && a.kind !== 'standards' && a.kind !== 'policies' && a.kind !== 'steering' && a.kind !== 'analytics-grants' && a.kind !== 'favorites' && a.kind !== 'conflict' && a.kind !== 'exception' && a.kind !== 'delegation' && a.kind !== 'routine' && a.kind !== 'budgets' && a.kind !== 'time' && a.kind !== 'timesheet' && a.kind !== 'load-budgets' && a.kind !== 'hub-settings' && a.kind !== 'sprout' && a.kind !== 'file' && a.kind !== 'status' && a.kind !== 'query' && a.kind !== 'journal-day' && a.kind !== 'dashboard') throw badRequest('a patch changes a document, a page, a record, an item, the scope tree, the standard settings, the ruling policies, the steering, the analytics grants, the favorites, a conflict, an exception, a delegation, a delegation job, the budgets, the time settings, a timesheet, the load budgets, the hub settings, what shapes Sprout, a file in your store, a status edition, a saved query, a journal day, or a dashboard; a new thing is a vantage_write');
    const key = a.kind === 'record' ? a.ref : a.kind === 'item' ? a.key : a.kind === 'scopes' ? SCOPES : a.kind === 'standards' ? STANDARD : a.kind === 'policies' ? POLICIES : a.kind === 'steering' ? STEERING : a.kind === 'analytics-grants' ? ANALYTICS_GRANTS : a.kind === 'favorites' ? FAVORITES : a.kind === 'conflict' ? `${CONFLICTS}/${a.number}` : a.kind === 'exception' ? `${EXCEPTIONS}/${a.number}` : a.kind === 'delegation' ? `${DELEGATIONS}/${a.number}` : a.kind === 'routine' || a.kind === 'budgets' || a.kind === 'time' || a.kind === 'timesheet' || a.kind === 'load-budgets' || a.kind === 'hub-settings' || a.kind === 'sprout' || a.kind === 'file' || a.kind === 'dashboard' ? thingAddress(a) : a.kind === 'status' ? `status/${a.at}` : a.kind === 'query' ? `${QUERIES}/${a.slug}` : a.kind === 'journal-day' ? `${a.workspace}/journal/${a.day}` : `${a.workspace}/${a.document}`;
    let o = open.get(key);
    if (o) return o;
    if (a.kind === 'journal-day') {
      const d = await journalDayForPatch(ctx, p, a.workspace, a.day);
      o = { kind: 'journal', key, record: { text: d.text, current: d.text }, revision: d.revision };
    } else if (a.kind === 'conflict' || a.kind === 'exception' || a.kind === 'delegation' || a.kind === 'routine' || a.kind === 'budgets' || a.kind === 'sprout' || a.kind === 'file' || a.kind === 'status' || a.kind === 'query') {
      const current = (await readThing(ctx, p, a)).text;
      o = { kind: a.kind, key, record: { text: current, current } };
    } else if (a.kind === 'scopes' || a.kind === 'standards' || a.kind === 'policies' || a.kind === 'steering' || a.kind === 'analytics-grants' || a.kind === 'favorites' || a.kind === 'time' || a.kind === 'timesheet' || a.kind === 'load-budgets' || a.kind === 'hub-settings' || a.kind === 'dashboard') {
      const t = await readThing(ctx, p, a);
      o = { kind: a.kind, key, record: { text: t.text, current: t.text }, revision: t.version };
    } else if (a.kind === 'item') {
      const current = (await itemThing(ctx, p, a.key)).text;
      o = { kind: 'item', key: a.key, record: { text: current, current } };
    } else if (a.kind === 'record') {
      const at = await recordAt(ctx, p, a.ref, 'author');
      const current = recordText(at.decision);
      o = { kind: 'record', key: at.decision.ref, record: { text: current, current } };
    } else {
      const at = await documentAt(ctx, p, a, 'author');
      if (!at?.head) throw new HttpError(404, `no saved document ${a.workspace}/${a.document}; a new one is a vantage_write`);
      o = { kind: 'document', key: `${at.ws.slug}/${at.doc.slug}`, doc: { at, yaml: at.head.yaml, pages: new Map(), touched: new Set(), yamlTouched: false } };
    }
    open.set(key, o);
    order.push(key);
    return o;
  };
  const stray: ChangeResult[] = [];
  const touched: Address[] = [];
  for (const [i, e] of edits.entries()) {
    let o: Open | undefined;
    let placed: Address | undefined;
    try {
      const a = await placeAddress(ctx, p, parseAddress(e.address));
      placed = a;
      touched.push(a);
      o = await thing(a);
      if (o.failed) continue;
      const part = partOf(a);
      if (a.kind === 'scopes' || a.kind === 'standards' || a.kind === 'policies' || a.kind === 'steering' || a.kind === 'analytics-grants' || a.kind === 'favorites' || a.kind === 'time' || a.kind === 'timesheet' || a.kind === 'load-budgets' || a.kind === 'hub-settings' || a.kind === 'dashboard') {
        const r = o.record!;
        yamlOp(e);
        if (e.op) {
          const path = e.path ?? part;
          if (!path) throw badRequest('set, add, and remove take a path: workspaces.shop');
          r.text = applyEdits(r.text, [EditOperationSchema.parse({ op: e.op, path, ...(e.op === 'remove' ? {} : { value: e.value }) })]);
        } else r.text = swap(r.text, e, part ? lineRange(part, r.text.split('\n').length) ?? pathLines(r.text, part) ?? missing(o.key, part) : undefined, e.address);
      } else if (a.kind === 'journal-day') {
        const r = o.record!;
        r.text = markdownEdit(r.text, e, part ? markdownRange(r.text, part) ?? missing(o.key, part) : undefined, e.address, 'a journal day changes by old and new, or by before or after a part');
      } else if (a.kind === 'record' || a.kind === 'item' || a.kind === 'conflict' || a.kind === 'exception' || a.kind === 'delegation' || a.kind === 'routine' || a.kind === 'budgets' || a.kind === 'sprout' || a.kind === 'file' || a.kind === 'status' || a.kind === 'query') {
        const r = o.record!;
        r.text = markdownEdit(r.text, e, part ? markdownRange(r.text, part) ?? missing(o.key, part) : undefined, e.address, "a record, an item, a conflict, an exception, a delegation, or a status edition changes by old and new, or by before or after a part; its header's fields are text too (status: proposed)");
      } else if (a.kind === 'page') {
        const d = o.doc!;
        const head = d.at.head!;
        const text = d.pages.get(a.page) ?? (await readPage(ctx, head, a.page));
        if (text === undefined) throw new HttpError(404, `no page ${a.page} in ${o.key}; its pages: ${pagePaths(head).join(', ') || 'none'}`);
        d.pages.set(a.page, markdownEdit(text, e, part ? markdownRange(text, part) ?? missing(e.address, part) : undefined, e.address, 'a page changes by old and new, or by before or after a part; set, add, and remove are for YAML'));
        d.touched.add(a.page);
      } else {
        const d = o.doc!;
        yamlOp(e);
        if (e.op) {
          const path = e.path ?? part;
          if (!path) throw badRequest('set, add, and remove take a path: nodes.api.subtitle');
          d.yaml = applyEdits(d.yaml, [EditOperationSchema.parse({ op: e.op, path, ...(e.op === 'remove' ? {} : { value: e.value }) })]);
        } else {
          const range = part ? lineRange(part, d.yaml.split('\n').length) ?? pathLines(d.yaml, part) ?? missing(o.key, part) : undefined;
          d.yaml = swap(d.yaml, e, range, e.address);
        }
        d.yamlTouched = true;
      }
    } catch (err) {
      const why = `edit ${i + 1} (${e.address}): ${taught(err, topicOf(placed))}`;
      if (o) o.failed = why;
      else stray.push({ address: e.address, status: 'refused', message: why });
    }
  }
  const out: ChangeResult[] = [...stray];
  for (const key of order) {
    const o = open.get(key)!;
    if (o.failed) {
      out.push({ address: o.key, status: 'refused', message: `${o.key} was not saved: ${o.failed}` });
      continue;
    }
    if (o.kind === 'record') {
      const r = o.record!;
      out.push(await settle(() => commitRecord(ctx, p, { target: o.key, create: false, text: r.text, base: undefined }, opts), o.key, 'decision-records-in-a-hub'));
      continue;
    }
    if (o.kind === 'scopes') {
      const r = o.record!;
      out.push(await settle(() => commitScopes(ctx, p, r.text, opts), SCOPES, 'scopes-and-owners'));
      continue;
    }
    if (o.kind === 'standards') {
      const r = o.record!;
      out.push(await settle(() => commitStandard(ctx, p, r.text, opts), STANDARD, 'standards'));
      continue;
    }
    if (o.kind === 'policies') {
      const r = o.record!;
      out.push(await settle(() => commitPolicies(ctx, p, r.text, opts), POLICIES, 'decision-records-in-a-hub'));
      continue;
    }
    if (o.kind === 'steering') {
      out.push(await settle(() => commitSteering(ctx, p, o.record!.text, opts), STEERING, 'steering-a-department'));
      continue;
    }
    if (o.kind === 'analytics-grants') {
      out.push(await settle(() => commitGrants(ctx, p, o.record!.text, opts), ANALYTICS_GRANTS, 'analytics'));
      continue;
    }
    if (o.kind === 'favorites') {
      out.push(await settle(() => commitFavorites(ctx, p, o.record!.text, opts), FAVORITES, 'working-in-a-hub'));
      continue;
    }
    if (o.kind === 'conflict') {
      const r = o.record!;
      out.push(await settle(() => commitConflict(ctx, p, Number(o.key.slice(CONFLICTS.length + 1)), r.text, opts), o.key, 'standards'));
      continue;
    }
    if (o.kind === 'exception') {
      const r = o.record!;
      out.push(await settle(() => commitException(ctx, p, Number(o.key.slice(EXCEPTIONS.length + 1)), r.text, opts), o.key, 'standards'));
      continue;
    }
    if (o.kind === 'delegation') {
      const r = o.record!;
      out.push(await settle(() => commitStanding(ctx, p, Number(o.key.slice(DELEGATIONS.length + 1)), r.text), o.key, 'delegations-and-proposals'));
      continue;
    }
    if (o.kind === 'routine' || o.kind === 'budgets' || o.kind === 'time' || o.kind === 'timesheet' || o.kind === 'load-budgets' || o.kind === 'hub-settings' || o.kind === 'sprout' || o.kind === 'file') {
      const a = parseAddress(o.key) as WorkAddress;
      out.push(await settle(() => commitWork(ctx, p, a, o.record!.text), o.key, topicOf(a)));
      continue;
    }
    if (o.kind === 'dashboard') {
      const [workspace, , slug] = o.key.split('/');
      out.push(await settle(() => commitDashboard(ctx, p, workspace!, slug!, o.record!.text, o.revision), o.key, 'dashboards'));
      continue;
    }
    if (o.kind === 'query') {
      const r = o.record!;
      out.push(await settle(() => commitQuery(ctx, p, o.key.slice(QUERIES.length + 1), r.text), o.key, 'queries'));
      continue;
    }
    if (o.kind === 'status') {
      const r = o.record!;
      out.push(await settle(() => commitStatus(ctx, p, o.key.slice('status/'.length), r.text), o.key, 'status-editions'));
      continue;
    }
    if (o.kind === 'journal') {
      const [workspace, , day] = o.key.split('/');
      out.push(await settle(() => writeJournalDay(ctx, p, workspace!, day!, o.record!.text, { base: o.revision, surface: opts.surface, message: opts.message }), o.key, 'journal'));
      continue;
    }
    if (o.kind === 'item') {
      const r = o.record!;
      out.push(await settle(() => commitItem(ctx, p, { create: false, key: o.key }, r.text, undefined, r.current), o.key, 'working-with-items'));
      continue;
    }
    const d = o.doc!;
    const work: DocumentWork = { key: o.key, workspace: d.at.ws.slug, slug: d.at.doc.slug, yaml: d.yamlTouched ? d.yaml : undefined, pages: new Map([...d.pages].filter(([path]) => d.touched.has(path))), base: d.at.head!.id };
    out.push(await settle(() => commitDocument(ctx, p, work, undefined, opts, {}), o.key, 'working-in-a-hub'));
  }
  return withLeases(ctx, p, touched, out);
}

function missing(address: string, part: string): never {
  throw badRequest(`${address} has no part ${part}; vantage_outline it for its parts`);
}

/** What a change answers an agent: one line per thing, its first line ending with the thing's page on the hub when it has one (VAN-0005), and any lines that line carries below it. */
export function changeText(results: readonly ChangeResult[]): { text: string; isError: boolean } {
  const lines = results.map((r) => {
    const [head = '', ...rest] = r.message.split('\n');
    const line = r.link && !r.message.includes(r.link) ? [`${head} ${r.link}`, ...rest].join('\n') : r.message;
    return r.status === 'conflict' && r.preview ? `${line}\n${r.preview.split('\n').slice(0, 60).join('\n')}` : line;
  });
  const failed = notSaved(results);
  return { text: [...mixedLine(results, failed), ...lines].join('\n'), isError: failed.length > 0 };
}

/** Governance is worked out from the hub; it is never written. */
function refuseGovernanceWrite(): never {
  throw badRequest(`governance is worked out from the hub and is never written: change who rules at ${POLICIES}, and who reads a space on its Members tab or in the scope tree (guide#ruling-policies)`);
}
