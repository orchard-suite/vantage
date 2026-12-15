/**
 * The pass that retires the step task (VAN-3188). An open task an agent
 * filed as a person's step, under the work that waits on it, becomes a
 * step card on that work, in the same words and for the same person. The
 * work stops waiting on the task, and the task is discarded with a note
 * that names the work. The hub runs it with its migrations; once no such
 * task is open it finds nothing, so a second run changes nothing.
 */
import type { Db } from '../db/db.ts';
import { askLabels } from './checkpoint-read.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import { stepShape } from './question-shape.ts';
import { askedEvent } from './questions.ts';
import { QUESTION_MAX, type ItemState } from './state.ts';
import { stepText } from './step-ask.ts';
import { append, HUB, stateById } from './store.ts';

/** Moves one step task onto its work as a card. Answers whether it did. */
async function retireIn(tx: Db, orgId: string, taskId: string, workId: string): Promise<boolean> {
  await lockItems(tx, [taskId, workId]);
  const task = await stateById(tx, taskId, true);
  const work = await stateById(tx, workId, true);
  if (!task || !work || task.discarded || task.class === 'done' || task.class === 'parked' || work.class === 'done') return false;
  // A checkpoint's ask is its person's pack, and nobody to do the step leaves it as it is.
  if (askLabels(task.labels) || !task.owner || !work.links.some((l) => l.rel === 'waits-on' && l.target === task.id)) return false;
  const [taskKind, workKind] = [await kindById(tx, task.kindId), await kindById(tx, work.kindId)];
  if (!taskKind || !workKind) return false;
  const body = task.bodyId ? ((await tx.query<{ text: string }>('select text from item_bodies where id = $1', [task.bodyId]))[0]?.text.trim() ?? '') : '';
  // A card is short: how to do a long step goes on the work as a note, and the card says so.
  const whole = stepText(task.title, body || undefined);
  const long = whole.length > QUESTION_MAX;
  const text = long ? stepText(task.title, 'How to do it is in the newest note on this item.') : whole;
  const asker = task.askerId ? { userId: task.askerId, ...(task.askerAgent ? { agent: { id: task.askerAgent, label: '' } } : {}) } : null;
  const workMembers = await membersOf(tx, orgId, workKind.definition);
  const workNamed = (x: ItemState) => namedBy(workKind.definition, x, workMembers);
  const freed = await append(tx, { orgId, itemId: work.id, before: work, data: { type: 'unlinked', rel: 'waits-on', target: task.id }, actor: HUB, key: undefined, answer: `${work.key}: its step is a card on it now, not ${task.key}`, named: workNamed });
  const told = long ? await append(tx, { orgId, itemId: work.id, before: freed, data: { type: 'noted', text: `How to do the step "${task.title}":\n\n${body}` }, actor: HUB, key: undefined, answer: `${work.key}: kept how to do its step`, named: workNamed }) : freed;
  await append(tx, { orgId, itemId: work.id, before: told, data: askedEvent(asker, text, [task.owner], stepShape(work.key)), actor: HUB, key: undefined, answer: `${work.key}: asked its person to do the step`, named: workNamed });
  const taskMembers = await membersOf(tx, orgId, taskKind.definition);
  await append(tx, { orgId, itemId: task.id, before: task, data: { type: 'discarded', by: task.askerId ?? task.owner.id, note: `This step is a card on ${work.key} now: what waits on a person is on the work it blocks, never an item of its own (VAN-3188).`, to: work.id }, actor: HUB, key: undefined, answer: `${task.key} discarded; see ${work.key}`, named: (x) => namedBy(taskKind.definition, x, taskMembers) });
  return true;
}

/** Retires every open step task on the hub. Answers how many became cards. */
export async function retireStepTasks(db: Db): Promise<number> {
  const rows = await db.query<{ id: string; org_id: string; work: string }>(
    `select t.id, t.org_id, w.id as work from items t join item_kinds k on k.id = t.kind_id join items w on w.id = t.parent_id
      where coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'task' and t.class not in ('done', 'parked') and t.asker_agent is not null and w.class <> 'done'
        and exists (select 1 from item_links l where l.item_id = w.id and l.rel = 'waits-on' and l.target = t.id)
      order by t.org_id, t.number`,
  );
  let moved = 0;
  for (const r of rows) if (await itemTransaction(db, (tx) => retireIn(tx, r.org_id, r.id, r.work))) moved++;
  return moved;
}
