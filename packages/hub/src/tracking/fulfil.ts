/**
 * Accepting a request whose type an action fulfils (VAN-3163 point 6). The
 * hub asks Orrery for one run of the action bound to the type, as the
 * person who accepts, with the request's key, its labels, and the accept's
 * own id, and the run is the request's work from the same write that moves
 * it. The id says one accept once: a try whose answer was lost asks with it
 * again and gets the run Orrery already started. A run that ended badly
 * leaves the request open, and accepting it again starts the action once
 * more, under a new id. The hub calls nothing but Orrery, and holds no
 * credential of the system the action changes.
 */
import type { LifecycleMove } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { askRun } from '../catalog/ask.ts';
import { FULFIL_HEAD, queueRunRead } from '../catalog/runs.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { actionFor, boundTo, GIVEN, inputName, orrerySaid, type ActionView } from '../flow/type-actions.ts';
import { personOf } from '../standards/steward.ts';
import { workspaceById } from '../workspace-by-id.ts';
import type { Found } from './access.ts';
import { refuseFenced } from './fence.ts';
import { approvalOf } from './approval-read.ts';
import { checkMove, namedBy, namesWork, type Members } from './gate.ts';
import { groundOf, type Ground } from './ground.ts';
import type { KindDef } from './kinds.ts';
import { byAction, typeNamed, typeTitle } from './request-types.ts';
import { fulfilledBy, isRun } from './run-work.ts';
import type { EventData, ItemState, LabelValue } from './state.ts';
import { commit, type WriteAnswer } from './write.ts';

/** How long an accept waits for Orrery to start the run; one that takes longer is asked again under the same id. */
const START_MS = 10_000;

/** A run the hub asked for, before the write that links it. */
export interface StartedRun {
  readonly id: string;
  readonly target: string;
  readonly title: string;
  readonly state: string;
}

/** The moves that accept a request into a state. */
const accepts = (def: KindDef, to: string): readonly LifecycleMove[] => def.moves.filter((m) => m.to === to && namesWork(m));

/** Whether this move accepts a request an action fulfils, so the hub starts the action with it. */
export const startsAction = (def: KindDef, item: Pick<ItemState, 'state' | 'labels'>, to: string): boolean => byAction(def, item.labels) && accepts(def, to).some((m) => m.from === item.state);

/** The runs a request names as its work. */
const runsOf = (s: Pick<ItemState, 'links'>): string[] => s.links.filter((l) => l.rel === 'proof' && isRun(l.target)).map((l) => l.target);

/** The id of this accept: the item, and how many accepts and ends of a run came before it, so one accept is one run however often it is sent. */
async function eventOf(db: Db, item: Pick<ItemState, 'id'>, to: string): Promise<string> {
  const at = await maybe<{ at: string }>(db, `select coalesce(max(position), 0)::text as at from item_events where item_id = $1 and ((type = 'moved' and data ->> 'to' = $2) or (type = 'waited' and data ->> 'target' like 'run:%'))`, [item.id, to]);
  return `accept:${item.id}:${at?.at ?? '0'}`;
}

/** What the action asks for, from what the request carries; refused, naming what to set, when it needs something the request does not have. */
function inputsFrom(view: ActionView, def: KindDef, carries: Readonly<Record<string, LabelValue>>, key: string): Record<string, unknown> {
  const by = new Map(Object.entries(carries).map(([n, v]) => [inputName(n), v]));
  const out: Record<string, unknown> = {};
  const lacks: string[] = [];
  for (const [name, input] of Object.entries(view.inputs)) {
    if (input.value !== undefined) continue;
    const v = by.get(inputName(name));
    if (v === undefined) {
      if (input.required && input.default === undefined) lacks.push(name);
      continue;
    }
    const one = input.type === 'boolean' ? v === 'yes' || v === 'true' : input.type === 'number' ? Number(v) : String(v);
    out[name] = input.many ? [one] : one;
  }
  if (lacks.length) {
    const labels = lacks.map((n) => def.labels.find((l) => inputName(l.name) === inputName(n))).filter((l) => l !== undefined);
    const words = labels.map((l) => l.title ?? l.name).join(' and ');
    throw new HttpError(409, labels.length === lacks.length ? `${key} did not move: ${view.title} needs ${words}; set ${labels.map((l) => l.name).join(', ')} on the request, then accept it` : `${key} did not move: ${view.title} asks for ${lacks.join(', ')}, which no request of this kind carries; bind another action to its type, or add the label`, { say: labels.length === lacks.length ? `Set ${words} first.` : `${view.title} asks for something this request does not have.` });
  }
  return out;
}

/** Starts the action that fulfils a request, as the person who accepts it: asked again for the same accept, Orrery answers the run it started. Nothing of the item is written. */
export async function startAction(ctx: AppContext, p: Principal, f: Found, item: ItemState, to: string): Promise<StartedRun> {
  const def = f.kind.definition;
  const key = item.key;
  const type = typeNamed(def, item.labels['type'])!;
  const no = (why: string, say: string): HttpError => new HttpError(409, `${key} did not move: ${why}`, { say });
  const setting = catalogAsk(ctx.config);
  if (!setting) throw no('its type is fulfilled by an action, and this hub reads no Orrery catalog; an operator sets CATALOG_ASK', 'This hub is not connected to Orrery, so no action can start.');
  const slug = (await workspaceById(ctx.db, f.item.workspaceId))?.slug ?? '';
  const page = `${ctx.config.PUBLIC_URL}/w/${encodeURIComponent(slug)}/flow/${encodeURIComponent(f.kind.address.slice(f.kind.address.indexOf('/') + 1))}#fl-types`;
  const person = await personOf(ctx.db, p);
  try {
    const bound = await boundTo(ctx, p.orgId, setting, f.kind.address, type.name);
    if (bound.length !== 1) {
      const chooses = `The type's owner or a lead of the space picks ${bound.length ? 'the one it uses' : 'one'} at ${page}`;
      if (!bound.length) throw no(`no action is bound to ${typeTitle(type)}, so nothing would do what it asks. ${chooses}`, `No action is set for ${typeTitle(type)} yet. Its owner picks one on the work type's page.`);
      throw no(`${bound.length} actions are bound to ${typeTitle(type)} (${bound.map((a) => a.title).join(', ')}), so the hub cannot tell which to start. ${chooses}`, `More than one action is set for ${typeTitle(type)}. Its owner picks one on the work type's page.`);
    }
    const action = bound[0]!;
    const view = await actionFor(ctx, p.orgId, setting, action, person);
    const event = await eventOf(ctx.db, item, to);
    const given: Record<(typeof GIVEN)[number], string> = { item: key, event, kind: f.kind.address };
    const inputs = inputsFrom(view, def, { ...item.labels, ...given }, key);
    const run = await askRun(ctx, p.orgId, setting, view, { inputs, for: person, event, work: [key], why: `The request ${key} was accepted: ${item.title}` }, undefined, START_MS);
    ctx.log.info('request.action.started', { item: key, action: action.id, run: run.run, state: run.state, event });
    return { id: run.run, target: `run:orrery#${run.run}`, title: view.title, state: run.state };
  } catch (err) {
    if (err instanceof HttpError && err.status === 409 && err.message.startsWith(`${key} did not move`)) throw err;
    const said = orrerySaid(err);
    ctx.log.warn('request.action.failed', { item: key, error: said });
    if (err instanceof HttpError && err.status < 500) throw new HttpError(err.status, `${key} did not move: ${said}`, { say: `Orrery said no: ${said}` });
    throw new HttpError(502, `${key} did not move: ${said}. Accept it again: a run Orrery already started for this accept is the one it answers with, so nothing runs twice`, { say: 'Orrery did not answer. Accept it again; nothing runs twice.' });
  }
}

/** Names a started run as the request's work, in place of any run before it, and keeps its action's title; inside the write that accepts. */
export async function nameRun(tx: Db, s: ItemState, run: StartedRun): Promise<EventData[]> {
  await tx.query("insert into catalog_runs (org_id, run_id, state, title, asked) values ($1, $2, $3, $4, $4) on conflict (org_id, run_id) do update set asked = excluded.asked", [s.orgId, run.id, run.state, run.title]);
  return [...runsOf(s).filter((t) => t !== run.target).map((target): EventData => ({ type: 'unlinked', rel: 'proof', target })), ...(runsOf(s).includes(run.target) ? [] : [{ type: 'linked', rel: 'proof', target: run.target } as const])];
}

/** The hub reads a run it just started at once, so one that already ended is heard now. */
export const readStarted = (ctx: AppContext, orgId: string, run: StartedRun): Promise<unknown> => queueRunRead(ctx.db, orgId, run.id, 'linked');

/** Whether accepting a request again starts its action once more: it stands accepted, and the run that was its work ended without doing what was asked. */
export async function startsAgain(db: Db, def: KindDef, s: ItemState, to: string): Promise<boolean> {
  if (s.state !== to || !byAction(def, s.labels) || !accepts(def, to).length) return false;
  return (await fulfilledBy(db, s))?.class === 'parked';
}

/**
 * Starts the action of an accepted request once more, after its run ended
 * badly. It moves nothing: the request stays under way with the new run as
 * its work. Only who may accept it may, and the question the hub asked
 * about the old run is taken back, unless this is its answer.
 */
export async function startAgain(ctx: AppContext, p: Principal, f: Found, members: Members, given: { readonly ground: Ground; readonly note?: string | undefined; readonly answering?: true }, key: string | undefined): Promise<WriteAnswer> {
  const def = f.kind.definition;
  const to = f.item.state;
  const check = async (db: Db, s: ItemState): Promise<void> => {
    // Its approvers said yes to the words it had: changed since, it waits for their yes again.
    const ground = { ...given.ground, approval: await approvalOf(db, def, s) };
    const tries = accepts(def, to).map((m) => checkMove(def, { ...s, state: m.from }, to, f.caller, members, { ...given, ground, starts: true }));
    const no = tries.find((g) => !g.ok);
    if (no && !no.ok && !tries.some((g) => g.ok)) throw new HttpError(409, `${s.key}'s action did not start again: ${no.reason}`, { say: no.say });
  };
  await check(ctx.db, f.item);
  await refuseFenced(ctx.db, p, f.item);
  const run = await startAction(ctx, p, f, f.item, to);
  const answer = await commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const named = (x: ItemState) => namedBy(def, x, members);
    if (s.state !== to) throw new HttpError(409, `${s.key} is ${s.state} now, so its action was not started again`, { say: 'It moved on, so nothing was started.', moved: true });
    await check(tx, s);
    const links = await nameRun(tx, s, run);
    if (!links.length) return { events: [], line: `unchanged: ${run.title} is already under way for ${s.key}`, key: s.key, named };
    const asked = given.answering ? [] : s.questions.filter((q) => q.by === null && q.header === FULFIL_HEAD);
    const events: EventData[] = [...links, ...asked.map((q): EventData => ({ type: 'withdrawn', asked: q.id, note: `${run.title} was started again.` })), ...(given.note?.trim() ? [{ type: 'noted', text: given.note.trim() } as const] : [])];
    return { events: events.map((data) => ({ id: s.id, data })), line: `${s.key}: ${run.title} was started again; it stays under way`, key: s.key, named };
  });
  await readStarted(ctx, p.orgId, run);
  return answer;
}

/** A person answers the hub's question about a run that failed with the choice to start the action again: started before the answer is kept, unless it is under way already. */
export async function startedByAnswer(ctx: AppContext, p: Principal, f: Found, members: Members, question: string | undefined): Promise<void> {
  const q = f.item.questions.find((x) => x.by === null && x.header === FULFIL_HEAD && (!question || x.id === question));
  if (!q || !(await startsAgain(ctx.db, f.kind.definition, f.item, f.item.state))) return;
  await startAgain(ctx, p, f, members, { ground: await groundOf(ctx, f.item), answering: true }, undefined);
}
