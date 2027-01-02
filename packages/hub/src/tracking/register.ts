/**
 * Registering kinds (VAN-3015, VAN-3025). A save that defines a kind
 * registers it in the save's transaction, so a save that would break a
 * kind saves nothing. A kind builds on a shipped kind or on another kind
 * the writer can read; a chain of bases ends at a shipped kind, and a loop
 * is refused. A change to a base reaches every kind built on it in the same
 * transaction, and is refused when it would strand one of their items or
 * drop what one of them relies on. A save is refused too when it would
 * break setup that names what it takes away (`../setup/`).
 */
import { checkTypeOwners } from './request-filing.ts';
import { BASE_KINDS, parseDocumentText, type BaseKind as BaseKindName, type Document, type ProofAct } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { workspaceRole } from '../authz.ts';
import { randomId } from '../crypto.ts';
import { badRequest } from '../http.ts';
import type { Logger } from '../log.ts';
import { closedByAccept, settleAccepted } from './request-work.ts';
import { builtinDef, classOf, isShipped, jobOf, kindNamed, kindOf, partsOf, rootOf, shippedDef, type KindDef, type KindRow } from './kinds.ts';
import { proofChanged, showsProof, sinceMoving } from './proof-shows.ts';
import { canonical, unknownLeftOut } from './kind-changes.ts';
import { wholeRefusal } from './kind-whole.ts';
import { laysKinds } from './kind-layer.ts';
import { ONE_PER_SPACE } from './kind-words.ts';
import { checkTiers } from './tiers.ts';
import { legacyCode } from './codes.ts';
import { namesDiffer, renameKinds } from './roster.ts';
import { filedKind, ruleNames, ruleProblems } from './rules.ts';
import { openDoor } from '../filers.ts';
import { membersOf, namedBy } from './gate.ts';
import { append, HUB, stateById, type Actor } from './store.ts';
import { actorOf } from './write.ts';
import { relabelItems, strandedLabels } from './relabel.ts';
import { lockItems } from './feed.ts';
import { carryQuestion, parkedIn } from './questions.ts';
import type { ItemState } from './state.ts';
import { enqueue } from '../worker/jobs.ts';
import { breaksRefusal, brokenLine, setupBreaks, spaceOf } from '../setup/impact.ts';

export interface Registering {
  readonly orgId: string;
  readonly workspaceId: string;
  readonly documentId: string;
  readonly versionId: string;
  readonly doc: Document | undefined;
  /** Who saves: a base in another workspace must be one they can read. Absent, only a base in the same workspace is. */
  readonly writer?: Principal | undefined;
}

/** The longest chain of bases the hub follows before it calls the chain broken. */
export const CHAIN_MAX = 16;

/** A kind the hub ships, as a base: it has no row. */
interface ShippedBase {
  readonly definition: KindDef;
}

/** The items a key list in a refusal names before it counts the rest. */
const NAMED_MAX = 5;

/**
 * The kind a base names, as the hub enforces it, once the writer may read
 * it and its chain ends at a shipped kind without passing back through the
 * kind being saved. A shipped base answers undefined: kindOf reads it.
 */
async function builtOn(tx: Db, input: Registering, name: string, base: string, held: string | undefined): Promise<KindRow | undefined> {
  if (isShipped(base)) return undefined;
  const unknown = badRequest(`kind ${name} builds on ${base}, which is no kind you can read; name a shipped kind (${BASE_KINDS.join(', ')}) or a kind in a space you can open, by its address (space/kind)`);
  const row = await kindNamed(tx, input.orgId, base);
  if (!row) throw unknown;
  // The hub's own save of a kind, with no writer, keeps the base it already has.
  if (row.workspace_id !== input.workspaceId && !(input.writer ? await workspaceRole(tx, input.writer, row.workspace_id) : row.id === held)) throw unknown;
  const chain = [name];
  let at: KindRow = row;
  for (let i = 0; i < CHAIN_MAX; i++) {
    chain.push(at.address);
    if (at.document_id === input.documentId) throw badRequest(`kind ${name} cannot build on ${base}: ${chain.join(' builds on ')} is a loop`);
    const next = at.definition.base;
    if (next === undefined) throw badRequest(`kind ${name} builds on ${base}, whose chain ends at ${at.address}, which builds on nothing; a chain of bases ends at a shipped kind (${BASE_KINDS.join(', ')})`);
    if (isShipped(next)) return row;
    const up = await kindNamed(tx, input.orgId, next);
    if (!up) throw badRequest(`kind ${name} builds on ${base}, whose chain names ${next}, which is no kind; a chain of bases ends at a shipped kind (${BASE_KINDS.join(', ')})`);
    at = up;
  }
  throw badRequest(`kind ${name} builds on ${base}, whose chain of bases is longer than ${CHAIN_MAX}; build on a kind nearer a shipped one`);
}

/** The kinds that build on this kind. */
async function dependentsOf(tx: Db, orgId: string, kindId: string): Promise<(KindRow & { yaml: string })[]> {
  return tx.query<KindRow & { yaml: string }>(
    "select k.*, v.yaml from item_kinds k join documents d on d.id = k.document_id join versions v on v.id = d.head_version_id where k.org_id = $1 and k.definition ->> 'baseId' = $2 order by k.address",
    [orgId, kindId],
  );
}

/**
 * A definition with the kinds it names resolved to ids (VAN-3144): its
 * base, and each kind whose items may be its parts. A file names a kind by
 * its address, by its slug in the same space, or by a code that was once
 * its prefix; an id holds through every rename. A part the hub has no kind
 * for yet is filled in when that kind is saved.
 */
async function resolved(tx: Db, orgId: string, self: Pick<KindRow, 'id' | 'address'>, def: KindDef, own: readonly string[], base: Pick<KindRow, 'id' | 'definition'> | undefined): Promise<KindDef> {
  const home = self.address.slice(0, self.address.indexOf('/'));
  const slug = self.address.slice(home.length + 1);
  const ids = new Set(base?.definition.partIds ?? []);
  for (const n of own) {
    if (n === self.address || n.toLowerCase() === slug) ids.add(self.id);
    else {
      const k = await kindNamed(tx, orgId, n, home);
      if (k) ids.add(k.id);
    }
  }
  const { baseId: _was, ...rest } = def;
  return { ...rest, partIds: partsOf(def, self.id, ids), ...(base ? { baseId: base.id } : {}) };
}

/** Fills in the parts a kind named before the hub had them, once a kind is saved at a new address. A roadmap kind's own id counts for none of them: it takes its own items whatever its file names. */
async function resolveWaiting(tx: Db, orgId: string): Promise<void> {
  const rows = await tx.query<KindRow & { yaml: string }>(
    "select k.*, v.yaml from item_kinds k join documents d on d.id = k.document_id join versions v on v.id = d.head_version_id where k.org_id = $1 and jsonb_array_length(coalesce(k.definition -> 'parts', '[]'::jsonb)) > jsonb_array_length(coalesce(k.definition -> 'partIds', '[]'::jsonb)) - (case when coalesce(k.definition -> 'partIds', '[]'::jsonb) ? k.id then 1 else 0 end)",
    [orgId],
  );
  for (const r of rows) {
    const own = parseDocumentText(r.yaml, 'kind.vantage.yaml').document?.kind?.parts ?? [];
    const base = r.definition.baseId ? await maybe<KindRow>(tx, 'select * from item_kinds where id = $1', [r.definition.baseId]) : undefined;
    const def = await resolved(tx, orgId, r, r.definition, own, base);
    if (canonical(def) !== canonical(r.definition)) await tx.query('update item_kinds set definition = $2, updated_at = now() where id = $1', [r.id, JSON.stringify(def)]);
  }
}

/** Each state a kind's items are in that `def` no longer draws and its restate map does not move them out of, as a line naming the items. */
async function stranded(tx: Db, kind: Pick<KindRow, 'id' | 'address'>, def: KindDef, restate: Readonly<Record<string, string>> = {}): Promise<string[]> {
  const rows = await tx.query<{ state: string; n: number; keys: string[] }>('select state, count(*)::int as n, (array_agg(key order by number))[1:$2] as keys from items where kind_id = $1 group by state order by state', [kind.id, NAMED_MAX]);
  return rows
    .filter((r) => !def.states.some((s) => s.id === r.state) && restate[r.state] === undefined)
    .map((r) => `kind ${kind.address} has ${r.n} item(s) in state ${r.state} (${r.keys.join(', ')}${Number(r.n) > r.keys.length ? `, and ${Number(r.n) - r.keys.length} more` : ''}), which its lifecycle would no longer draw`);
}

/**
 * Moves a kind's items out of the states its lifecycle no longer draws,
 * each to the state its restate map names (VAN-3071), in the save's
 * transaction: one restated event per item, so its history keeps every
 * event before and says why it stands where it does. No gate is passed;
 * the save of the kind is the act, made by whoever saved it.
 */
async function restateItems(tx: Db, orgId: string, kind: Pick<KindRow, 'id'>, def: KindDef, restate: Readonly<Record<string, string>>, actor: Actor, versionId: string): Promise<number> {
  const from = Object.keys(restate).filter((st) => !def.states.some((s) => s.id === st));
  const ids = from.length ? await tx.query<{ id: string }>('select id from items where kind_id = $1 and state = any($2::text[]) order by number', [kind.id, from]) : [];
  if (ids.length) {
    await lockItems(tx, ids.map((r) => r.id));
    const members = await membersOf(tx, orgId, def);
    for (const { id } of ids) {
      const s = await stateById(tx, id, true);
      if (!s) continue;
      // An item a question parked goes back to the state it was asked in, when the lifecycle still draws it, and the question stays open there (VAN-3137).
      const parked = await parkedIn(tx, s.id, s.state);
      const to = parked && def.states.some((x) => x.id === parked.from) ? parked.from : restate[s.state];
      if (!to) continue;
      const named = (x: ItemState) => namedBy(def, x, members);
      const after = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'restated', from: s.state, to, class: classOf(def, to)!, version: versionId }, actor, key: undefined, answer: `${s.key} restated ${s.state} → ${to}`, named });
      if (parked) await carryQuestion(tx, orgId, after, parked, def, named);
    }
  }
  return ids.length + (await reclass(tx, orgId, kind, def, actor, versionId));
}

/**
 * The restate map a kind's items move by (VAN-3071): its own, over the one
 * its base's items move by, down the chain to the kind that draws the
 * lifecycle. A base's word holds only where the kind draws the state it
 * names; a kind that draws its lifecycle whole has its own alone.
 */
function restatesOf(def: KindDef, base: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
  const theirs = follows(def) ? Object.entries(base).filter(([, to]) => def.states.some((s) => s.id === to)) : [];
  return { ...Object.fromEntries(theirs), ...(def.restate ?? {}) };
}

/** Whether a kind's lifecycle is its base's, with or without changes of its own. */
const follows = (def: KindDef): boolean => def.drawnIn.shipped !== undefined || def.drawnIn.kind !== undefined;

/** The restate map down a kind's whole chain, each base laid by the caller. */
function chainRestates(def: KindDef, up: (name: string) => KindDef | undefined): Readonly<Record<string, string>> {
  const base = !follows(def) || def.base === undefined ? undefined : isShipped(def.base) ? shippedDef(def.base) : up(def.base);
  return restatesOf(def, base ? chainRestates(base, up) : {});
}

/**
 * Restates in place each item whose state the lifecycle now puts in
 * another class (VAN-3079): one `restated` event from its state to the
 * same state, so it keeps when it got there and its history says why its
 * class changed. Answers how many it restated.
 */
export async function reclass(tx: Db, orgId: string, kind: Pick<KindRow, 'id'>, def: KindDef, actor: Actor, versionId: string): Promise<number> {
  const states = def.states.map((st) => st.id);
  const classes = def.states.map((st) => st.class);
  const ids = await tx.query<{ id: string }>('select i.id from items i join unnest($2::text[], $3::text[]) as d(state, class) on d.state = i.state where i.kind_id = $1 and i.class <> d.class order by i.number', [kind.id, states, classes]);
  if (!ids.length) return 0;
  await lockItems(tx, ids.map((r) => r.id));
  const members = await membersOf(tx, orgId, def);
  for (const { id } of ids) {
    const s = await stateById(tx, id, true);
    const to = s ? classOf(def, s.state) : undefined;
    if (!s || !to || to === s.class) continue;
    await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'restated', from: s.state, to: s.state, class: to, version: versionId }, actor, key: undefined, answer: `${s.key} restated: ${s.state} is now ${to}`, named: (x) => namedBy(def, x, members) });
  }
  return ids.length;
}

/**
 * Lays every kind built on `base` over it again, and the kinds built on
 * those, writing each changed definition. What a change would strand is
 * gathered into `problems`; the caller refuses the save when there is any,
 * which rolls these writes back with it.
 */
async function relayDependents(tx: Db, orgId: string, base: Pick<KindRow, 'id' | 'definition'> | ShippedBase, problems: string[], actor: Actor, versionId: string, depth = 0): Promise<void> {
  if (depth >= CHAIN_MAX) return;
  if (!('id' in base)) return;
  for (const d of await dependentsOf(tx, orgId, base.id)) await relayOne(tx, orgId, base, d, problems, actor, versionId, depth);
}

/** Refuses a kind whose rules do not stand: on its own states and fields, and on the kinds they file into (VAN-3176). */
async function checkRules(tx: Db, orgId: string, address: string, def: KindDef): Promise<void> {
  if (!def.rules?.length) return;
  const problems = ruleProblems(def);
  for (const r of def.rules) {
    for (const f of ruleNames(r).files) {
      const at = filedKind(address, f.kind);
      const kind = at === address ? { definition: def } : await maybe<Pick<KindRow, 'definition'>>(tx, 'select definition from item_kinds where org_id = $1 and address = $2', [orgId, at]);
      if (at.slice(0, at.indexOf('/')) !== address.slice(0, address.indexOf('/'))) problems.push(`rule ${r.id} (${r.name}): it files into ${at}, in another space; a rule works the items of its own space`);
      else if (!kind) problems.push(`rule ${r.id} (${r.name}): it files into ${at}, and there is no such kind`);
      else {
        const lost = f.labels.filter((l) => !kind.definition.labels.some((x) => x.name === l));
        if (lost.length) problems.push(`rule ${r.id} (${r.name}): it sets field ${lost.join(', ')}, which ${at} does not have`);
      }
    }
  }
  if (problems.length) throw badRequest(`nothing was saved: ${problems.join('; ')} (guide#rules)`);
}

/** Lays one kind over its base again, and the kinds built on it; what that would strand goes into `problems`. Answers whether its definition changed. */
async function relayOne(tx: Db, orgId: string, base: Pick<KindRow, 'id' | 'definition'> | ShippedBase, d: KindRow & { yaml: string }, problems: string[], actor: Actor, versionId: string, depth: number): Promise<boolean> {
  let def: KindDef;
  try {
    const doc = parseDocumentText(d.yaml, 'kind.vantage.yaml').document;
    const laid = doc ? kindOf(doc, base.definition) : undefined;
    if (!laid) return false;
    def = sinceMoving(d.definition, await resolved(tx, orgId, d, laid, doc?.kind?.parts ?? [], 'id' in base ? base : undefined));
  } catch (err) {
    problems.push(`kind ${d.address}: ${(err as Error).message}`);
    return false;
  }
  // A kind that follows its base's lifecycle, or changes parts of it, moves with the base's restate map.
  const restate = restatesOf(def, base.definition.restate ?? {});
  // Its labels come from its base, so a label the base takes off moves by the base's relabel map unless it names its own.
  const relabel = def.relabel ?? base.definition.relabel ?? {};
  problems.push(...(await stranded(tx, d, def, restate)), ...(await strandedLabels(tx, d, def, relabel)));
  // A board, a list's default, or a saved query that names what the base takes away from it breaks with it (VAN-3179).
  problems.push(...(await setupBreaks(tx, { kind: d, space: await spaceOf(tx, d), before: d.definition, after: def })).map((b) => `kind ${d.address}: ${brokenLine(b)}`));
  problems.push(...ruleProblems(def).map((x) => `kind ${d.address}: ${x}`));
  if (!problems.length) {
    await restateItems(tx, orgId, d, def, restate, actor, versionId);
    await relabelItems(tx, orgId, d, def, relabel, actor, versionId);
  }
  if (canonical(def) === canonical(d.definition)) return false;
  await tx.query('update item_kinds set definition = $2, updated_at = now() where id = $1', [d.id, JSON.stringify(def)]);
  if (namesDiffer(d.definition, def)) await renameKinds(tx, orgId, [d.id]);
  if (worksAgain(d.definition, def)) await reworkLater(tx, orgId, d.id);
  // The kinds on this one move by what moved it, as well as by its own word.
  await relayDependents(tx, orgId, { id: d.id, definition: { ...def, restate } }, problems, actor, versionId, depth + 1);
  return true;
}

/**
 * Lays every kind built on a shipped kind over the shipped kind this
 * release carries, and the kinds built on those (VAN-3135): a release that
 * changes a base reshapes every kind on it at once, as a save of a base
 * kind reaches the kinds built on it. The worker runs it as it starts.
 * Each kind goes in a transaction of its own, so one that the change would
 * break keeps its definition, and its problem is logged, never the rest.
 * It stops once another release lays the kinds.
 * Answers how many kinds changed.
 */
export async function relayShipped(db: Db, log: Logger): Promise<number> {
  let changed = 0;
  for (const base of BASE_KINDS) {
    const shipped: ShippedBase = { definition: shippedDef(base) };
    const ids = await db.query<{ id: string }>("select id from item_kinds where definition ->> 'base' = $1 and builtin is null order by org_id, address", [base]);
    for (const { id } of ids) {
      const problems: string[] = [];
      try {
        const did = await db.transaction(async (tx) => {
          if (!(await laysKinds(tx))) return undefined;
          const d = await maybe<KindRow & { yaml: string; version_id: string }>(tx, 'select k.*, v.yaml, v.id as version_id from item_kinds k join documents d on d.id = k.document_id join versions v on v.id = d.head_version_id where k.id = $1', [id]);
          if (!d) return false;
          const moved = await relayOne(tx, d.org_id, shipped, d, problems, HUB, d.version_id, 0);
          if (problems.length) throw new Error(problems.join('; '));
          return moved;
        });
        if (did === undefined) {
          log.info('kinds.shipped-relay.yielded', { changed });
          return changed;
        }
        if (did) changed++;
      } catch (err) {
        log.warn('kinds.shipped-relay.failed', { kindId: id, base, error: err as Error });
      }
    }
  }
  return changed;
}

/**
 * Registers, changes, or drops the kind a document's head defines, inside
 * the save's transaction, so a save that would break a kind saves nothing.
 * A kind with items keeps its block, and keeps every state an item is in.
 * A kind another kind builds on keeps its block too, and a change to it
 * reaches the kinds built on it.
 */
export async function registerKind(tx: Db, input: Registering): Promise<KindRow | undefined> {
  const existing = await maybe<KindRow>(tx, 'select * from item_kinds where document_id = $1', [input.documentId]);
  const block = input.doc?.kind;
  const built = block?.base !== undefined ? await builtOn(tx, input, block.name, block.base, existing?.definition.baseId) : undefined;
  const laid = input.doc ? kindOf(input.doc, built?.definition) : undefined;
  const several = input.writer && !input.writer.mirror ? (block?.labels ?? []).filter((l) => l.several && !existing?.definition.labels.find((x) => x.name === l.name)?.several) : [];
  if (several.length) throw badRequest(`label ${several[0]!.name} cannot be several: only a mirror adds a field that holds several values, from its tracker's own list. Plain words an item carries are its tags (guide#tags); else leave several out, and it takes one of its choices`);
  if (laid && block?.base !== undefined) {
    const base = built?.definition ?? shippedDef(block.base as BaseKindName);
    if (block.lifecycle !== undefined) throw badRequest(wholeRefusal(input.doc!, base));
    const strays = block.changes ? unknownLeftOut(block.changes, base) : [];
    if (strays.length) throw badRequest(`kind ${block.name} leaves out ${strays.join(' and ')}, which ${block.base} does not draw; take ${strays.length === 1 ? 'it' : 'them'} out of leave_out`);
  }
  const counted = existing ? await tx.query<{ state: string; n: number }>('select state, count(*)::int as n from items where kind_id = $1 group by state', [existing.id]) : [];
  const items = counted.reduce((s, r) => s + Number(r.n), 0);
  const dependents = existing ? (await dependentsOf(tx, input.orgId, existing.id)).map((d) => d.address) : [];
  if (!laid) {
    if (!existing) return undefined;
    if (items) throw badRequest(`this document defines kind ${existing.address}, which has ${items} item(s); a kind with items keeps its kind block`);
    if (dependents.length) throw badRequest(`kinds ${dependents.join(', ')} build on ${existing.address}, so it keeps its kind block; change their base first`);
    // The items view leaves a discarded item out (VAN-3109), and its history is kept, so its kind stays with it.
    const kept = (await tx.query<{ key: string }>('select key from item_rows where kind_id = $1 order by key limit 5', [existing.id])).map((r) => r.key);
    if (kept.length) throw badRequest(`this document defines kind ${existing.address}, and the hub keeps the history of its discarded item${kept.length === 1 ? '' : 's'} ${kept.join(', ')}; a kind stays while any item of it is kept, so this document stays too`);
    await tx.query('delete from item_kinds where id = $1', [existing.id]);
    return undefined;
  }
  const at = await maybe<{ address: string }>(tx, "select w.slug || '/' || d.slug as address from documents d join workspaces w on w.id = $2 where d.id = $1", [input.documentId, input.workspaceId]);
  if (!at) throw badRequest('the document that defines this kind is gone');
  const address = at.address;
  const id = existing?.id ?? randomId();
  const def = sinceMoving(existing?.definition, await resolved(tx, input.orgId, { id, address }, laid, block?.parts ?? [], built));
  await checkTiers(tx, input.orgId, def);
  if (block?.types) await checkTypeOwners(tx, input.orgId, def);
  const held = await maybe<{ name: string }>(tx, 'select name from item_kinds where org_id = $1 and address = $2 and document_id is distinct from $3', [input.orgId, address, input.documentId]);
  if (held) throw badRequest(`this space's ${held.name} list is at ${address} already; save this kind under another name`);
  // An unknown is kept in the normal work or to-do of whoever must answer it, never a list of its own (VAN-0007, VAN-3201).
  if (rootOf(def) === 'unknown' && (!existing || rootOf(existing.definition) !== 'unknown')) throw badRequest(`kind ${def.name} builds on unknown, which a space no longer keeps (VAN-3201): a question a person answers by talking or an errand is a task on their to-do, and one answered by research or a prototype is work on the work list, which the item waits on`);
  // A space keeps one kind for each front door and inbox (VAN-3103): a second is refused, naming the one it has.
  const job = jobOf(def);
  if (job && (!existing || jobOf(existing.definition) !== job || existing.workspace_id !== input.workspaceId)) {
    const others = await tx.query<KindRow>('select * from item_kinds where org_id = $1 and workspace_id = $2 and document_id is distinct from $3', [input.orgId, input.workspaceId, input.documentId]);
    const has = others.find((k) => jobOf(k.definition) === job);
    if (has) throw badRequest(`this space already has a ${job} kind, ${has.address} (${has.name}); a space keeps one kind for each of ${Object.keys(ONE_PER_SPACE).join(', ')} (VAN-3103). Add what you need to its kind block instead`, { kind: has.address });
    // A space's first request kind opens its door to the organization (VAN-2027); its owner closes it by taking that filer away.
    // A live mirror is locked, so a desk it brings opens as its space takes over (sources/mirror-desk.ts).
    if (job === 'request' && !input.writer?.mirror) await openDoor(tx, input.orgId, input.workspaceId);
  }
  for (const r of counted) {
    if (!def.states.some((s) => s.id === r.state) && def.restate?.[r.state] === undefined) throw badRequest(`${r.n} item(s) of kind ${address} are in state ${r.state}, which the lifecycle no longer draws; keep the state, move them out first, or name the state each takes under kind.restate (${r.state}: <state>)`);
  }
  const labelsLeft = existing ? await strandedLabels(tx, existing, def, def.relabel) : [];
  if (labelsLeft.length) throw badRequest(`nothing was saved: ${labelsLeft.join('; ')}`);
  const actor = input.writer ? actorOf(input.writer) : HUB;
  if (existing) {
    // Setup that names a state or a field this save takes away breaks with it, so the save is refused and names each piece (VAN-3179 point 6).
    const breaks = await setupBreaks(tx, { kind: existing, space: await spaceOf(tx, existing), before: existing.definition, after: def });
    if (breaks.length) throw badRequest(breaksRefusal(address, breaks), { breaks });
    await checkRules(tx, input.orgId, address, def);
    await tx.query('update item_kinds set address = $2, name = $3, definition = $4, version_id = $5, workspace_id = $6, updated_at = now() where id = $1', [existing.id, address, def.name, JSON.stringify(def), input.versionId, input.workspaceId]);
    // A changed roster, lifecycle, or open type names the kind's items again, so who sees them follows the file.
    if (items && namesDiffer(existing.definition, def)) await renameKinds(tx, input.orgId, [existing.id]);
    if (items && worksAgain(existing.definition, def)) await reworkLater(tx, input.orgId, existing.id);
    await restateItems(tx, input.orgId, existing, def, def.restate ?? {}, actor, input.versionId);
    await relabelItems(tx, input.orgId, existing, def, def.relabel ?? {}, actor, input.versionId);
    const problems: string[] = [];
    await relayDependents(tx, input.orgId, { id: existing.id, definition: def }, problems, actor, input.versionId);
    if (problems.length) throw badRequest(`nothing was saved: this change to kind ${address} would strand what builds on it. ${problems.join('; ')}. Keep what they rely on, or change those kinds first`, { kinds: [...new Set(problems.map((x) => /^kind (\S+?):?\s/.exec(x)?.[1] ?? ''))].filter(Boolean) });
    if (block?.prefix) await legacyCode(tx, input.orgId, input.workspaceId, existing.id, block.prefix);
    if (existing.address !== address) await resolveWaiting(tx, input.orgId);
    return { ...existing, address, name: def.name, definition: def, version_id: input.versionId, workspace_id: input.workspaceId };
  }
  await checkRules(tx, input.orgId, address, def);
  await tx.query('insert into item_kinds (id, org_id, workspace_id, document_id, address, name, definition, version_id) values ($1, $2, $3, $4, $5, $6, $7, $8)', [id, input.orgId, input.workspaceId, input.documentId, address, def.name, JSON.stringify(def), input.versionId]);
  if (block?.prefix) await legacyCode(tx, input.orgId, input.workspaceId, id, block.prefix);
  await resolveWaiting(tx, input.orgId);
  return { id, org_id: input.orgId, workspace_id: input.workspaceId, document_id: input.documentId, address, name: def.name, definition: def, version_id: input.versionId, series_id: null, builtin: null, was: [] };
}

/**
 * Gives a space a list the hub ships (VAN-3144): a kind with no document,
 * the shipped kind under the list's name. Answers undefined when the space
 * holds a kind at that address already.
 */
export async function registerBuiltin(tx: Db, ws: { readonly id: string; readonly org_id: string; readonly slug: string }, base: BaseKindName, slug: string, name: string): Promise<KindRow | undefined> {
  const address = `${ws.slug}/${slug}`;
  if (await maybe(tx, 'select 1 as x from item_kinds where org_id = $1 and address = $2', [ws.org_id, address])) return undefined;
  const id = randomId();
  const def = builtinDef(base, name, id);
  await tx.query("insert into item_kinds (id, org_id, workspace_id, builtin, address, name, definition, version_id) values ($1, $2, $3, $4, $5, $6, $7, '')", [id, ws.org_id, ws.id, base, address, name, JSON.stringify(def)]);
  return { id, org_id: ws.org_id, workspace_id: ws.id, document_id: null, address, name, definition: def, version_id: '', series_id: null, builtin: base, was: [] };
}

/** Sets what proof does on a list the hub ships (VAN-3170 point 6), which has no file to say it. Answers whether it changed. */
export async function chooseProof(tx: Db, kind: Pick<KindRow, 'id'>, act: ProofAct, actor: Actor): Promise<boolean> {
  const was = await maybe<KindRow>(tx, 'select * from item_kinds where id = $1 for update', [kind.id]);
  if (!was?.builtin) throw badRequest('this kind has a file of its own, which says what its proof does');
  if (showsProof(was.definition) === (act === 'shows')) return false;
  const def = sinceMoving(was.definition, builtinDef(was.builtin, was.name, was.id, act));
  await tx.query('update item_kinds set definition = $2, updated_at = now() where id = $1', [was.id, JSON.stringify(def)]);
  await renameKinds(tx, was.org_id, [was.id]);
  await reworkLater(tx, was.org_id, was.id);
  await relayDependents(tx, was.org_id, { id: was.id, definition: def }, [], actor, was.version_id);
  return true;
}

/** Whether a change to a kind may move its open items, or ask someone about them: how proof is read, the moves it draws, who approves its types of request, and how those follow up. */
const worksAgain = (was: KindDef, now: KindDef): boolean => proofChanged(was, now) || JSON.stringify([was.moves, was.types?.map((t) => [t.name, t.asks, t.approvers, t.replyApprovers, t.followUp])]) !== JSON.stringify([now.moves, now.types?.map((t) => [t.name, t.asks, t.approvers, t.replyApprovers, t.followUp])]);

/** Queues the kind's open items to be worked out again once the save commits: moves it draws now may put them elsewhere (VAN-3136). */
async function reworkLater(tx: Db, orgId: string, kindId: string): Promise<void> {
  await enqueue(tx, { orgId, kind: 'kind-rework', payload: { kind: kindId }, dedupeKey: `kind-rework:${kindId}` });
}

/**
 * Lays every kind built on a base over that base again, after the
 * migrations, so a label or a state a shipped base gains reaches the kinds
 * already registered on it, and down every chain built on them. A kind
 * whose file no longer reads as a kind is left as it was and logged. It
 * stops once another release lays the kinds.
 */
export async function relayKinds(db: Db, log: Logger): Promise<number> {
  type Row = { id: string; org_id: string; address: string; name: string; builtin: BaseKindName | null; definition: KindDef; yaml: string | null; version_id: string; was: readonly string[] };
  const rows = await db.query<Row>('select k.id, k.org_id, k.address, k.name, k.builtin, k.definition, k.version_id, k.was, v.yaml from item_kinds k left join documents d on d.id = k.document_id left join versions v on v.id = d.head_version_id');
  const byId = new Map(rows.map((r) => [r.id, r]));
  // An address a kind had before still names it, where no kind has it now.
  const named = new Map([...rows.flatMap((r) => r.was.map((w) => [`${r.org_id}/${w}`, r] as const)), ...rows.map((r) => [`${r.org_id}/${r.address}`, r] as const)]);
  // A code that was once a kind's prefix still names it as a base.
  for (const c of await db.query<{ org_id: string; code: string; kind_id: string }>('select org_id, code, kind_id from key_codes where kind_id is not null')) {
    const r = byId.get(c.kind_id);
    if (r) named.set(`${c.org_id}/${c.code}`, r);
  }
  const laid = new Map<string, KindDef>();
  const open = new Set<string>();
  // A kind as it lays now: its base first, so a chain lays from the shipped kind down.
  const lay = (r: Row): KindDef => {
    const done = laid.get(r.id);
    if (done) return done;
    if (r.builtin) return builtinDef(r.builtin, r.name, r.id, r.definition.chosen);
    if (!r.definition.base) return r.definition;
    if (open.has(r.id)) throw new Error(`a loop of bases through ${r.address}`);
    open.add(r.id);
    try {
      const doc = r.yaml ? parseDocumentText(r.yaml, 'kind.vantage.yaml').document : undefined;
      const base = doc?.kind?.base;
      const up = base !== undefined && !isShipped(base) ? named.get(`${r.org_id}/${base}`) : undefined;
      const over = up ? lay(up) : undefined;
      const built = doc ? kindOf(doc, over) : undefined;
      if (!built) throw new Error('its file no longer defines a kind');
      const home = r.address.slice(0, r.address.indexOf('/'));
      const ids = new Set(over?.partIds ?? []);
      for (const n of doc?.kind?.parts ?? []) {
        const k = named.get(`${r.org_id}/${n}`) ?? named.get(`${r.org_id}/${home}/${n.toLowerCase()}`);
        if (k) ids.add(k.id);
      }
      const { baseId: _was, ...rest } = built;
      const def: KindDef = { ...rest, partIds: partsOf(built, r.id, ids), ...(up ? { baseId: up.id } : {}) };
      laid.set(r.id, def);
      return def;
    } finally {
      open.delete(r.id);
    }
  };
  let changed = 0;
  let restated = 0;
  for (const r of rows) {
    try {
      const def = r.definition.base ? sinceMoving(r.definition, lay(r)) : r.definition;
      // A state a base no longer draws moves its items by the base's restate map (VAN-3137); a state it puts in another class takes its items with it.
      const restate = chainRestates(def, (name) => {
        const up = named.get(`${r.org_id}/${name}`);
        return up ? lay(up) : undefined;
      });
      const relaid = canonical(def) !== canonical(r.definition);
      const n = await db.transaction(async (tx) => {
        if (!(await laysKinds(tx))) return undefined;
        if (relaid) {
          await tx.query('update item_kinds set definition = $2, updated_at = now() where id = $1', [r.id, JSON.stringify(def)]);
          if (proofChanged(r.definition, def)) await reworkLater(tx, r.org_id, r.id);
        }
        // Requests accepted while accepting closed them are settled once, as the class change takes them out of done (VAN-3155).
        const accepted = await closedByAccept(tx, r.id, def);
        const moved = await restateItems(tx, r.org_id, r, def, restate, HUB, r.version_id);
        await settleAccepted(tx, r.org_id, def, accepted, log);
        return moved;
      });
      if (n === undefined) {
        log.info('kinds.relay.yielded', { changed, restated });
        return changed;
      }
      if (relaid) {
        changed++;
        log.info('kinds.relaid', { kind: r.address, base: def.base });
      }
      if (n) log.info('kinds.reclassed', { kind: r.address, items: n });
      restated += n;
    } catch (err) {
      log.warn('kinds.relay.failed', { kind: r.address, error: (err as Error).message });
    }
  }
  log.info('kinds.relay.end', { kinds: rows.length, changed, restated });
  return changed;
}
