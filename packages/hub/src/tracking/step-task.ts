/**
 * A step a person must do (VAN-3139). A question asks for words; a task
 * asks for an act. An agent or a plan that finds a step only a person can
 * do files it as a task, in one act: an item of a task kind, owned by that
 * person, with the step as its title, under the work it serves (part-of),
 * and the work waits on it (waits-on). The person finishes it with Done
 * and a note if they like; that closes it and frees the work, as any wait
 * that closes does.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { randomId } from '../crypto.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { findItem, requireNotManaged, requireWorker } from './access.ts';
import { requirePerson } from './apps.ts';
import { refusePersonLines } from './criteria.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindsIn, rootOf, startState, type KindRow } from './kinds.ts';
import { defaultsFor, ownerOf } from './owner.ts';
import { askedOf } from './questions.ts';
import { TASK_LIST } from './projects.ts';
import { WRITTEN_TITLE_MAX, WRITTEN_TITLE_RULE, type EventData, type ItemState, type LabelValue, type Owner } from './state.ts';
import { commit, repeat, saveBody, type Pending, type WriteAnswer } from './write.ts';

export interface StepInput {
  /** The step, in a few words: what the person does. */
  readonly title: string;
  /** How to do it, when the title is not enough. */
  readonly body?: string | undefined;
  /** Who does it: me, a person by email, or team:<slug>; else whoever a question on the item would ask. */
  readonly to?: string | undefined;
  /** The day it may start, YYYY-MM-DD: until then it waits on the date (VAN-3140). */
  readonly start?: string | undefined;
  /** The day it should be done, YYYY-MM-DD. */
  readonly due?: string | undefined;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A step's start and due days as labels, refused when one is no day or it is due before it starts. */
function stepDays(input: Pick<StepInput, 'start' | 'due'>): Record<string, LabelValue> {
  for (const [name, v] of [['start', input.start], ['due', input.due]] as const) if (v !== undefined && !(DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)))) throw badRequest(`${name} ${v} is no day; write it as YYYY-MM-DD`);
  if (input.start && input.due && input.due < input.start) throw badRequest(`due ${input.due} is before start ${input.start}; a step is due on or after the day it starts`);
  return { ...(input.start ? { start: input.start } : {}), ...(input.due ? { due: input.due } : {}) };
}

/** The task kind a space keeps: the one named for the space's task list first, else its first. */
function taskKindIn(kinds: readonly KindRow[]): KindRow | undefined {
  const tasks = kinds.filter((k) => rootOf(k.definition) === 'task');
  return tasks.find((k) => k.name === TASK_LIST) ?? tasks[0];
}

/** The person's own space, when they have one. */
async function personalSpace(db: Db, orgId: string, userId: string): Promise<string | undefined> {
  return (await maybe<{ id: string }>(db, "select id from workspaces where org_id = $1 and kind = 'personal' and owner_user_id = $2 and disabled_at is null", [orgId, userId]))?.id;
}

/**
 * Where a step goes: the task list of the item's own space; else, for a
 * person, the task list of their own space. The caller writes it, or the
 * refusal says where a task list is missing.
 */
async function taskKindFor(ctx: AppContext, p: Principal, item: Pick<ItemState, 'orgId' | 'workspaceId' | 'key'>, owner: Owner): Promise<KindRow> {
  const own = taskKindIn(await kindsIn(ctx.db, item.orgId, [item.workspaceId]));
  const personal = !own && owner.kind === 'user' ? await personalSpace(ctx.db, item.orgId, owner.id) : undefined;
  const kind = own ?? (personal ? taskKindIn(await kindsIn(ctx.db, item.orgId, [personal])) : undefined);
  if (!kind) throw badRequest(`${item.key}'s space keeps no task list, and neither does the person's own space; add a kind built on base: task to ${item.key}'s space (guide#kinds-and-items)`);
  const ws = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === kind.workspace_id);
  if (ws?.role !== 'author') throw forbidden(`a step goes in ${kind.prefix} (${kind.name}), and filing one there needs the author role in its space`);
  return kind;
}

/** An open step under the item with these words already: filing it again changes nothing. */
async function sameStep(db: Db, itemId: string, title: string): Promise<string | undefined> {
  return (await maybe<{ key: string }>(db, "select c.key from items c join item_links l on l.item_id = $1 and l.rel = 'waits-on' and l.target = c.id where c.parent_id = $1 and c.title = $2 and c.class not in ('done', 'parked')", [itemId, title]))?.key;
}

/**
 * Files a step a person must do under the item (VAN-3139): a task owned by
 * that person, part of the item, and the item waits on it, in one write.
 * Any kind, in any state but done. It moves nothing.
 */
export async function fileStep(ctx: AppContext, p: Principal, ref: string, input: StepInput, key: string | undefined): Promise<WriteAnswer> {
  requirePerson(p, 'filing a step for a person');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const title = input.title.trim();
  if (!title || title.length > WRITTEN_TITLE_MAX) throw badRequest(title ? tooLong('step', title.length, WRITTEN_TITLE_RULE) : 'a step has words: what the person does, as its title');
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  requireWorker(f, members);
  if (f.item.class === 'done') throw new HttpError(409, `${f.item.key} is done; file the step under the work that goes on, or reopen it first`);
  const days = stepDays(input);
  const owner = input.to ? await ownerOf(ctx.db, p, input.to) : askedOf(def, f.item, p.userId)[0];
  if (!owner) throw badRequest(`${f.item.key} names nobody to do the step; name them with to (an email, or team:<slug>)`);
  const kind = await taskKindFor(ctx, p, f.item, owner);
  const held = await sameStep(ctx.db, f.item.id, title);
  if (held) return { status: 'unchanged', line: `unchanged: ${f.item.key} already waits on ${held}, the same step`, key: f.item.key };
  const body = input.body?.trim() || undefined;
  if (body) refusePersonLines(`a new ${kind.prefix} item`, '', body);
  const taskDef = kind.definition;
  const taskMembers = await membersOf(ctx.db, p.orgId, taskDef);
  const at = await defaultsFor(ctx.db, p.orgId, kind.workspace_id, null);
  const id = randomId();
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const n = await tx.query<{ number: number }>('update item_kinds set next_number = next_number + 1 where id = $1 returning next_number - 1 as number', [kind.id]);
    const number = Number(n[0]!.number);
    const taskKey = `${kind.prefix}-${number}`;
    const start = startState(taskDef);
    const created: EventData = { type: 'created', key: taskKey, number, kindId: kind.id, workspaceId: kind.workspace_id, ref: null, title, state: start.id, class: start.class, askerId: p.userId, ...(p.agent ? { askerAgent: p.agent.id } : {}), labels: days, revision: null, bodyId: body ? await saveBody(tx, id, body) : null, owner, scope: at.scope };
    const named = (x: ItemState) => namedBy(taskDef, x, taskMembers);
    const events: Pending[] = [
      { id, data: created, named },
      { id, data: { type: 'linked', rel: 'part-of', target: s.id }, named },
      { id: s.id, data: { type: 'linked', rel: 'waits-on', target: id } },
    ];
    return { events, line: `${s.key} waits on ${taskKey}: ${title}, a step for its person to do and mark done; it stays in ${s.state}`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
}
