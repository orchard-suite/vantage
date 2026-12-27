/**
 * Who makes a work item (VAN-3201). People, connectors, imports, and the
 * hub make items. An agent in a conversation its person opened acts as
 * that person (VAN-2020), so it files when they tell it to. An agent that
 * works by itself files none: a run that holds an order (one a person or the hub handed it, or a
 * building job on an item) or runs in the background (a delegation job or
 * a routine, VAN-2018). The hub tells them apart by the run the call names.
 * That "when they tell it to" is the agent's rule: the hub cannot read the
 * conversation. Anywhere it may write, any agent still writes what is not
 * work: a request (VAN-3148), a proposal (VAN-3028), an order (VAN-5049),
 * an insight (VAN-3195), a goal, an entry on the agent watchlist, a task
 * on its own person's to-do in their own space, and a stamped copy of a
 * plan a person made (Start one like this).
 * The store calls this for every agent's `created` event, so no path
 * around it makes an item. A plan is filled the same way (VAN-3211): an
 * agent working by itself changes no item's plan, and the store refuses
 * its `planned` event.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import type { BaseKind } from '@vantage/model';
import type { Actor } from './store.ts';

/** The shipped kinds whose items are not work, which any agent may write anywhere it may write. */
const NOT_WORK_AN_AGENT_WRITES: readonly BaseKind[] = ['request', 'proposal', 'order', 'follow-up', 'insight', 'goal'];

/** What an agent working by itself is told when it tries to file work: the one place found work goes instead. */
export const AGENT_FILES_NO_WORK =
  'an agent working by itself files no work item (VAN-3201): this run was handed its work or runs in the background. A line the item you serve still owes is a note on that item. Work the item you serve cannot go on without, which another job owes (a change in a repository your sandbox cannot reach), is a Start card on that item: ask with why and work, and it files nothing until its person presses Start (guide#start-cards). New work nobody asked for is a proposal to its program\'s roadmap, which its owner accepts in one press: {"kind": "<space>/proposals", "title": "...", "body": "```proposal\\nreason: ...\\nchanges:\\n  - { id: a, do: create, kind: <space>/<roadmap>, title: ... }\\n```"} (guide#delegations-and-proposals)';

/** Whether this agent acts in a conversation its person opened: no background kind, and a run that holds no order. */
export async function inPersonsConversation(tx: Db, orgId: string, actor: Actor): Promise<boolean> {
  if (actor.background) return false;
  if (!actor.run) return true;
  const run = await maybe<{ alone: boolean }>(tx, 'select (handout is not null or background is not null) as alone from runs where org_id = $1 and id = $2', [orgId, actor.run]);
  return !run?.alone;
}

/** Refuses a new work item from an agent working by itself; a person's own task list is theirs, kept by any agent of theirs. */
export async function refuseAgentFiling(tx: Db, kindId: string, actor: Actor): Promise<void> {
  const k = await maybe<{ org_id: string; root: string | null; space: string; owner: string | null }>(tx, 'select k.org_id, k.root, w.kind as space, w.owner_user_id as owner from item_kinds k join workspaces w on w.id = k.workspace_id where k.id = $1', [kindId]);
  if (!k) return;
  if (k.root && (NOT_WORK_AN_AGENT_WRITES as readonly string[]).includes(k.root)) return;
  if (k.root === 'task' && k.space === 'personal' && actor.userId !== null && k.owner === actor.userId) return;
  if (await inPersonsConversation(tx, k.org_id, actor)) return;
  throw new HttpError(403, AGENT_FILES_NO_WORK);
}

/** What an agent working by itself is told when it tries to change what a plan holds. */
export const AGENT_FILLS_NO_PLAN = 'an agent working by itself changes no plan (VAN-3211): this run was handed its work or runs in the background, and a plan is filled by a person, or by an agent a person asked in their own conversation. Say what you would plan in a note on the item you serve';

/** Refuses a change to what a plan holds from an agent working by itself. */
export async function refuseAgentPlanning(tx: Db, orgId: string, actor: Actor): Promise<void> {
  if (!(await inPersonsConversation(tx, orgId, actor))) throw new HttpError(403, AGENT_FILLS_NO_PLAN);
}
