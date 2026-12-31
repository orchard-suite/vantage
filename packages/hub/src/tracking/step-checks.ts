/**
 * A step proves itself (VAN-3188). A step says how the hub can tell it is
 * done: one place to look, and what done reads as there. The hub looks by
 * itself, when the card is made and each time its person opens it, and a
 * look that passes answers the step with what it found, so nobody is asked
 * whether they did what a machine can see. A look that finds nothing yet is
 * kept as the step's newest look, and its card says so; a look that says
 * what the newest one said is not kept again, so a step open for a week
 * is a line or two of history. A place the hub cannot read keeps the step
 * its person's to end, with why.
 *
 * A check looks in the member that already keeps that sight, and the hub
 * keeps no address and no credential of another system. An address on
 * this hub, read as text as the person who asked for the step. One fact
 * on a thing in the estate's catalog, read there as that person, through
 * the hub's own channel to the catalog (VAN-5013). A call an http
 * connector makes, as a named check does (VAN-3063): the connector's next
 * run is handed it, and one is queued when the card opens. A tool on the
 * gate's shelf, called as the step's own person (ORC-1023): nothing calls
 * one for a step yet, so that one says it cannot see until the gate does.
 *
 * The hub looks again when something says the thing changed, and on a
 * clock as the net (step-wake.ts). Every look is counted, by when it was
 * taken and what it found.
 *
 * A check never reads more than its asker may. The hub address is one the
 * asker could read when they sent it, and is read as them from then on. A
 * connector is one whose space the asker authors, as running it asks.
 */
import { getPath, type CheckAnswer, type CheckCall } from '@vantage/connectors';
import type { StepCheck } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspaceById } from '../authz.ts';
import { catalogCall } from '../catalog/ask.ts';
import { catalogAsk } from '../catalog/setting.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest } from '../http.ts';
import { personPrincipal } from '../models/desk.ts';
import { connectorIn, type SourceRow } from '../sources/repo.ts';
import { queueConnectorRun, runRefusal } from '../sources/runs.ts';
import { read } from '../text/read.ts';
import { withoutReadNotes } from '../text/read-lines.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import type { Appended } from './notify-items.ts';
import { STEP_FOUND, stepCheckName, stepOfCheck, type StepVia } from './question-shape.ts';
import type { Found } from './access.ts';
import type { EventData, ItemState, Question } from './state.ts';
import { append, HUB, stateById } from './store.ts';
import { turnWoken, wakeAnswered } from './wake.ts';
import { rework, tellReworked } from './worked.ts';
import { answeredIn, chatThatAsked, sendAnswer, turnAnswered, type AnsweredData } from '../sprout/answer-back.ts';

/** A connector that ran this lately is not run again because a card opened: opening a card twice runs it once. */
export const RUN_FRESH_MS = 60_000;

/** Seconds a connector's call for a step may take. */
const TIMEOUT = 10;

/** The most step calls one run is handed. */
const CALLS_MAX = 200;

/** Who made a look that no connector made: the hub, reading its own text, or the catalog, asked by the hub. */
const BY_HUB = 'hub';
const BY_CATALOG = 'catalog';

/** Why a check that names a tool on the gate's shelf cannot be read: nothing calls one as a person for a step yet. */
export const NO_PERSON_READER = 'Nothing on this hub can read another system as you yet.';

/** Why a check that names a thing in the catalog cannot be read on a hub joined to none. */
export const NO_CATALOG = 'This hub is joined to no catalog.';

/** A thing in the catalog a card opened a moment ago is not read again because the card opened twice (ORC-1013 point 4): by step, when it was last read here. */
const catalogRead = new Map<string, number>();

/** When a look is taken: the card was made, opened, or asked to check again; an event named the thing; the hub saved something; the clock's net; or a connector's own run. */
export type LookWhen = 'made' | 'opened' | 'asked' | 'event' | 'saved' | 'net' | 'run';

/** Counts one look, by when it was taken and what it found. */
function count(ctx: AppContext, when: LookWhen, outcome: 'found' | 'not-yet' | 'cannot-see' | 'queued'): void {
  ctx.metrics.stepLooks.add(1, { when, outcome });
}

const outcomeOf = (look: Looked): 'found' | 'not-yet' | 'cannot-see' => (look.pass ? 'found' : look.error && !look.missing ? 'cannot-see' : 'not-yet');

/** What the hub last saw of an open step. */
export interface StepLook {
  /** not-yet: it looked, and the step is not done. cannot-see: it could not look. looking: its first look is on its way. */
  readonly state: 'not-yet' | 'cannot-see' | 'looking';
  /** Why it cannot see. */
  readonly why?: string;
}

type Checked = Question & { readonly check: StepCheck };
const checked = (q: Question): q is Checked => q.step === true && q.check !== undefined;

/** The connector a step's check names, from the item's own space or as space/connector; nothing when none is there. */
async function connectorOf(db: Db, s: Pick<ItemState, 'orgId' | 'workspaceId'>, ref: string): Promise<SourceRow | undefined> {
  if (!ref.includes('/')) return connectorIn(db, s.workspaceId, ref);
  const [space, name] = [ref.slice(0, ref.indexOf('/')), ref.slice(ref.indexOf('/') + 1)];
  const ws = await maybe<{ id: string }>(db, 'select id from workspaces where org_id = $1 and slug = $2', [s.orgId, space]);
  return ws ? connectorIn(db, ws.id, name) : undefined;
}

/** Why the hub cannot look where a check names, or nothing when it can. */
export async function blind(ctx: AppContext, s: Pick<ItemState, 'orgId' | 'workspaceId'>, check: StepCheck): Promise<string | undefined> {
  if (check.hub !== undefined) return undefined;
  if (check.catalog !== undefined) return catalogAsk(ctx.config) ? undefined : NO_CATALOG;
  // A tool on the gate's shelf, or a place an older hub took: no reader holds a person's pass here.
  if (check.connector === undefined) return NO_PERSON_READER;
  const source = await connectorOf(ctx.dbRead, s, check.connector);
  if (!source) return `No connector named ${check.connector} is here.`;
  if (!ctx.connectors.get(source.connector)?.withChecks) return `The connector ${check.connector} makes no calls for a check.`;
  // A connector on a runner of its own brings its looks with its own runs; the hub only cannot start one.
  if (source.every_minutes === null) return undefined;
  const refused = await runRefusal(source, ctx);
  return refused ? `The connector ${check.connector} cannot run: ${refused}.` : undefined;
}

interface LookRow {
  readonly name: string;
  readonly pass: boolean;
  readonly error: string | null;
  readonly missing: boolean | null;
}

/** Each step check's newest look on an item, by the check's name. */
async function looksOf(db: Db, itemId: string): Promise<Map<string, LookRow>> {
  const rows = await db.query<LookRow>(
    `select distinct on (data ->> 'check') data ->> 'check' as name, (data ->> 'pass')::boolean as pass, data ->> 'error' as error, (data ->> 'missing')::boolean as missing
       from item_events where item_id = $1 and type = 'checked' and data ->> 'check' like '${stepCheckName('')}%' order by data ->> 'check', position desc`,
    [itemId],
  );
  return new Map(rows.map((r) => [r.name, r]));
}

/** What a card says the hub last saw of each open step that has a check, by the step's id. */
export async function stepLooks(ctx: AppContext, s: ItemState): Promise<Map<string, StepLook>> {
  const open = s.questions.filter(checked);
  const out = new Map<string, StepLook>();
  if (!open.length) return out;
  const looks = await looksOf(ctx.dbRead, s.id);
  for (const q of open) {
    const why = await blind(ctx, s, q.check);
    const l = looks.get(stepCheckName(q.id));
    if (why) out.set(q.id, { state: 'cannot-see', why });
    else if (!l) out.set(q.id, { state: 'looking' });
    // A call that worked and found nothing is a look; a call that failed is no look at all.
    else if (l.error && !l.missing) out.set(q.id, { state: 'cannot-see', why: l.error });
    else out.set(q.id, { state: 'not-yet' });
  }
  return out;
}

/** The calls due on a connector's next run for the open steps whose check names it (VAN-3063's call, for a step). */
export async function dueStepChecks(db: Db, source: SourceRow, space: string): Promise<CheckCall[]> {
  const rows = await db.query<{ key: string; workspace_id: string; questions: Question[] }>(
    "select key, workspace_id, questions from items where org_id = $1 and class <> 'done' and jsonb_path_exists(questions, '$[*].check.connector') order by updated_at desc limit $2",
    [source.org_id, CALLS_MAX],
  );
  const calls: CheckCall[] = [];
  for (const r of rows) {
    for (const q of r.questions.filter(checked)) {
      const ref = q.check.connector;
      if (ref === undefined || q.check.read === undefined || q.check.pass === undefined) continue;
      const named = ref.includes('/') ? ref === `${space}/${source.slug}` : r.workspace_id === source.workspace_id && (ref === source.slug || ref === source.id);
      if (named) calls.push({ item: r.key, check: stepCheckName(q.id), ...(q.check.path ? { path: q.check.path } : {}), method: 'GET', read: q.check.read, pass: q.check.pass, timeout: TIMEOUT });
      if (calls.length >= CALLS_MAX) return calls;
    }
  }
  return calls;
}

/**
 * What the hub found done among the steps asked beside the open ones, oldest
 * first, as each check's own words: what a card says its person no longer
 * has to do. The steps asked while one was already open are one round.
 */
export async function foundSteps(db: Db, itemId: string): Promise<string[]> {
  const rows = await db.query<{ type: string; data: EventData }>("select type, data from item_events where item_id = $1 and type in ('asked', 'answered', 'withdrawn') order by position", [itemId]);
  const open = new Set<string>();
  let found: string[] = [];
  for (const { data } of rows) {
    if (data.type === 'asked' && data.step) {
      if (!open.size) found = [];
      open.add(data.id);
    } else if (data.type === 'answered' && open.delete(data.asked)) {
      if (data.answer === STEP_FOUND && data.text) found.push(data.text);
    } else if (data.type === 'withdrawn') open.delete(data.asked);
  }
  return found;
}

/** One look at a step: whether it passed, what it read, and why it gave no answer. */
export interface Looked {
  readonly pass: boolean;
  readonly read?: string | undefined;
  readonly error?: string | undefined;
  /** The call worked and the thing is not there. */
  readonly missing?: true | undefined;
}

/** Whether a look says what the step's newest look said: not done, for the same reason. */
const sameLook = (last: LookRow | undefined, look: Looked): boolean => !!last && !last.pass && !look.pass && (last.error ?? '') === (look.error ?? '') && !!last.missing === !!look.missing;

/**
 * Keeps a look at an open step as an event on its item, unless it says what
 * the newest look said. A look that passed answers the step, as the hub,
 * with the words its check gave for a pass. Answers the state after.
 */
async function keepLook(tx: Db, orgId: string, before: ItemState, q: Checked, look: Looked, last: LookRow | undefined, by: string, when: LookWhen, named: (x: ItemState) => ReturnType<typeof namedBy>, told: Appended[]): Promise<ItemState> {
  if (sameLook(last, look)) return before;
  const seen: EventData = { type: 'checked', check: stepCheckName(q.id), pass: look.pass, connector: by, ...(look.read !== undefined ? { read: look.read } : {}), ...(look.error ? { error: look.error } : {}), ...(look.missing ? { missing: true as const } : {}) };
  const looked = await append(tx, { orgId, itemId: before.id, before, data: seen, actor: HUB, key: undefined, answer: `${before.key}: looked at a step`, named });
  if (!look.pass) return looked;
  const via: StepVia = by === BY_HUB ? 'hub' : by === BY_CATALOG ? 'catalog' : 'connector';
  // Found as it was asked, the ask's own answer said so; found later, the conversation that asked hears it.
  const chat = when === 'asked' ? undefined : await chatThatAsked(tx, looked, q);
  const data: AnsweredData = { type: 'answered', asked: q.id, answer: STEP_FOUND, text: q.check.found, via, when, ...(chat ? answeredIn(chat) : {}) };
  if (chat) await sendAnswer(tx, looked, q, chat, data);
  const after = await append(tx, { orgId, itemId: looked.id, before: looked, data, actor: HUB, key: undefined, answer: `${looked.key}: found a step done`, named });
  told.push({ before: looked, after, data, actor: HUB });
  return after;
}

/** A connector's answer for a step, kept on its item; the state before when the step is no longer open. */
export async function keepStepAnswer(ctx: AppContext, tx: Db, orgId: string, s: ItemState, a: CheckAnswer, connector: string, told: Appended[]): Promise<ItemState> {
  const id = stepOfCheck(a.check);
  const q = s.questions.filter(checked).find((x) => x.id === id);
  const kind = q ? await kindById(tx, s.kindId) : undefined;
  if (!q || !kind) return s;
  count(ctx, 'run', outcomeOf(a));
  const members = await membersOf(tx, orgId, kind.definition);
  const last = (await looksOf(tx, s.id)).get(a.check);
  return keepLook(tx, orgId, s, q, { pass: a.pass, read: a.read, error: a.error, missing: a.missing }, last, connector, 'run', (x) => namedBy(kind.definition, x, members), told);
}

/** The text a read answered, without the line that names the address and the notes the hub adds under it. A line of the text's own that opens like a note stays. */
const bodyOf = (text: string): string => withoutReadNotes(text.split('\n').slice(1).join('\n'));

/** Why a step's check is refused as it is sent, or nothing: the asker reads the hub address now, and authors the space of the connector it names. */
export async function refuseCheck(ctx: AppContext, p: Principal, s: Pick<ItemState, 'orgId' | 'workspaceId'>, title: string, check: StepCheck): Promise<void> {
  if (check.hub !== undefined) {
    const answer = await read(ctx, p, [check.hub]);
    if (answer.isError) throw badRequest(`the check on the step "${title}" names ${check.hub}, which the hub cannot read as you. Name an address vantage_read answers, such as an item, a record, or a page (guide#a-step-proves-itself)`);
  }
  if (check.catalog !== undefined) {
    const setting = catalogAsk(ctx.config);
    if (!setting) throw badRequest(`the check on the step "${title}" names ${check.catalog} in the catalog, and this hub is joined to none. Name an address on this hub or a connector, or say why no machine can see the step with unseen (guide#a-step-proves-itself)`);
    const seen = await readCatalog(ctx, s.orgId, p.userId, check);
    if (seen.error && !seen.missing) throw badRequest(`the check on the step "${title}" names ${check.catalog}, which the catalog does not show your person: ${seen.error}. Name a thing as kind/key that they can read there (guide#a-step-proves-itself)`);
  }
  if (check.tool !== undefined && !check.watch?.length) throw badRequest(`the check on the step "${title}" names the tool ${check.tool}, which nothing calls for a step yet, so its person is asked. Name what they will change in watch, so a report of the change shows on the row and wakes your run (guide#a-step-proves-itself)`);
  if (check.connector !== undefined) {
    const source = await connectorOf(ctx.db, s, check.connector);
    if (!source) throw badRequest(`the check on the step "${title}" names the connector ${check.connector}, and none is here by that name. Name an http connector in the item's own space, or one elsewhere as space/connector (guide#a-step-proves-itself)`);
    if (!ctx.connectors.get(source.connector)?.withChecks) throw badRequest(`the check on the step "${title}" names the connector ${check.connector}, which makes no calls for a check; an http connector does (guide#checks)`);
    try {
      await requireWorkspaceById(ctx.db, p, source.workspace_id, 'author');
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      throw new HttpError(403, `the check on the step "${title}" has the connector ${check.connector} make a call with its own secrets, and only an author of its space may ask that. Name a connector in a space you author, or say why no machine can see the step with unseen`);
    }
  }
}

/** A look at an address on this hub, as text, as the person who asked for the step. */
async function readHub(ctx: AppContext, q: Checked): Promise<Looked> {
  const check = q.check;
  try {
    const p = q.by ? await personPrincipal(ctx.db, q.by) : undefined;
    if (!p) return { pass: false, error: 'The person who asked for this step is no longer on this hub.' };
    // The whole text, with no size limit: a check judges words wherever they sit, and a read cut at its first page would pass a `lacks` and fail a `has` on anything past it.
    const answer = await read(ctx, p, [check.hub!], {}, Number.POSITIVE_INFINITY);
    if (answer.isError) return { pass: false, error: (answer.text.split('\n').find((l) => l.trim() && !l.startsWith('===')) ?? 'the hub could not read it').slice(0, 300) };
    const body = bodyOf(answer.text);
    return { pass: check.has !== undefined ? body.includes(check.has) : !body.includes(check.lacks!) };
  } catch (err) {
    return { pass: false, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) };
  }
}

/** The value read, as the event keeps it: a string as it is, anything else as JSON. */
const shown = (v: unknown): string => (typeof v === 'string' ? v : (JSON.stringify(v) ?? 'nothing')).slice(0, 200);

/** A look at one thing in the estate's catalog, read there as a person of this hub: only what they may see is read. */
async function readCatalog(ctx: AppContext, orgId: string, userId: string | null, check: StepCheck): Promise<Looked> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return { pass: false, error: NO_CATALOG };
  try {
    const person = userId ? await personPrincipal(ctx.db, userId) : undefined;
    const address = person ? (await maybe<{ email: string }>(ctx.db, 'select email from users where id = $1', [person.userId]))?.email : undefined;
    if (!address) return { pass: false, error: 'The person who asked for this step is no longer on this hub.' };
    const [kind, ...key] = check.catalog!.split('/');
    const thing = await catalogCall(ctx, orgId, setting, 'GET', `/v1/entities/${encodeURIComponent(kind!)}/${encodeURIComponent(key.join('/'))}?for=${encodeURIComponent(address.toLowerCase())}`);
    const value = getPath(thing, check.read!);
    if (value === undefined || value === null) return { pass: false, error: `the catalog has nothing at ${check.read} on ${check.catalog}`, missing: true };
    return { pass: check.pass!.some((x) => x === value || String(x) === String(value)), read: shown(value) };
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 0;
    const why = err instanceof Error && err.name === 'TimeoutError' ? 'the catalog did not answer in time' : err instanceof Error ? err.message : String(err);
    return { pass: false, error: (status === 404 ? `the catalog shows no ${check.catalog}` : status === 403 ? `the catalog does not let this hub read for a person: ${why}` : why).slice(0, 300), ...(status === 404 ? { missing: true as const } : {}) };
  }
}

/** What a look at an item's steps answers: what each step it ended was found as, and the connector runs it queued. */
export interface StepsLooked {
  readonly found: readonly string[];
  readonly queued: number;
}

/** How one look at an item's steps is taken. */
export interface LookAt {
  /** When it is taken, for the count. */
  readonly when: LookWhen;
  /** Who asked for it, as a connector's run names them: a person's id, or the event or the clock. */
  readonly who: string;
  /** A connector that ran in the last minute runs again all the same. */
  readonly now?: boolean;
  /** Only these steps, by id. */
  readonly only?: ReadonlySet<string>;
  /** Which places it looks in: only this hub (a save here changed nothing elsewhere), this hub and the catalog (the clock's net; a connector's own runs are its net), or every place. Default every place. */
  readonly places?: 'hub' | 'read';
}

/**
 * Looks at the item's open steps now. An address on this hub is read at
 * once. A connector the steps name is queued to run, and its answers come
 * back with that run; one that ran in the last minute is left, unless the
 * look says now.
 */
export async function lookAtSteps(ctx: AppContext, f: Pick<Found, 'item' | 'kind'>, o: LookAt): Promise<StepsLooked> {
  const open = f.item.questions.filter(checked).filter((q) => !o.only || o.only.has(q.id));
  if (!open.length || f.item.class === 'done') return { found: [], queued: 0 };
  const sources = new Map<string, SourceRow>();
  const seen: { readonly id: string; readonly look: Looked; readonly by: string }[] = [];
  for (const q of open) {
    if (q.check.hub !== undefined) seen.push({ id: q.id, look: await readHub(ctx, q), by: BY_HUB });
    else if (o.places === 'hub') continue;
    else if (q.check.catalog !== undefined && catalogAsk(ctx.config)) {
      // A card that opens twice reads the catalog once; a report, the person's own ask, and the net read it all the same.
      if (o.when === 'opened' && Date.now() - (catalogRead.get(q.id) ?? 0) < RUN_FRESH_MS) continue;
      catalogRead.set(q.id, Date.now());
      seen.push({ id: q.id, look: await readCatalog(ctx, f.item.orgId, q.by, q.check), by: BY_CATALOG });
    } else if (o.places === 'read') continue;
    else if (q.check.connector !== undefined && !(await blind(ctx, f.item, q.check))) {
      const source = await connectorOf(ctx.db, f.item, q.check.connector);
      const ran = source?.last_run ? Date.parse(source.last_run.at) : 0;
      if (source && source.every_minutes !== null && (o.now || Date.now() - ran >= RUN_FRESH_MS)) sources.set(source.id, source);
    } else count(ctx, o.when, 'cannot-see');
  }
  if (catalogRead.size > 5_000) catalogRead.clear();
  let queued = 0;
  for (const source of sources.values()) {
    if (!(await queueConnectorRun(ctx, source, { trigger: 'event', who: o.who }))?.queued) continue;
    queued++;
    count(ctx, o.when, 'queued');
  }
  for (const { look } of seen) count(ctx, o.when, outcomeOf(look));
  if (!seen.length) return { found: [], queued };
  const told: Appended[] = [];
  const def = f.kind.definition;
  const { found, woken } = await itemTransaction(ctx.db, async (tx) => {
    await lockItems(tx, [f.item.id]);
    let s = await stateById(tx, f.item.id, true);
    if (!s || s.discarded) return { found: [], woken: [] };
    const members = await membersOf(tx, s.orgId, def);
    const looks = await looksOf(tx, s.id);
    const done: string[] = [];
    for (const { id, look, by } of seen) {
      const q = s.questions.filter(checked).find((x) => x.id === id);
      if (!q) continue;
      s = await keepLook(tx, s.orgId, s, q, look, looks.get(stepCheckName(id)), by, o.when, (x) => namedBy(def, x, members), told);
      if (look.pass) done.push(q.check.found);
    }
    if (done.length) await rework(tx, s.orgId, [s.id], told);
    return { found: done, woken: await wakeAnswered(tx, told) };
  });
  await tellReworked(ctx, told);
  await turnAnswered(ctx, told);
  await turnWoken(ctx, woken);
  return { found, queued };
}
