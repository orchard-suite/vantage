/**
 * Where a conversation stands on its host, as one row (`sprout_hosted`) that
 * every step locks, and the commands the hub puts on their way to the host
 * (`sprout_host_commands`), each a row until the host answers it.
 */
import { fitTo } from '@vantage/host/contract';
import type { Effort } from './contract.ts';
import { maybe, type Db } from '../db/db.ts';
import { canAt } from './hosts.ts';
import type { MarkState } from './fact-marks.ts';
import { cutLeft } from './hosted-cut.ts';
import { hostLine, lineOf, type Order } from './hosted-line.ts';

export interface Hosted {
  readonly id: string;
  readonly org_id: string;
  readonly user_id: string;
  readonly host: string;
  readonly title: string;
  /** The day it is its person's chief of staff for; none for any other. */
  readonly day: string | null;
  readonly template: string | null;
  /** The model picked in it, empty for none, and how hard it thinks where its person picked. */
  readonly model: string;
  readonly effort: Effort | null;
  /** The fired job's run it is, whose turns its install's budget pays for (ORC-0077 point 1). */
  readonly job_run: string | null;
  /** How it works its item: `start` is an item's builder. */
  readonly works: string | null;
  /** The persona its person picked in it (VAN-5046). */
  readonly persona: string | null;
  /** The builder it is, by the name the estate's shed declares. */
  readonly builder: string | null;
  /** Seconds since the ask that opens the conversation on its host, while the hub still times its start. */
  waited: number | null;
  state: 'closed' | 'opening' | 'open';
  /** The most conversations its person holds open on the shared host at once (ORC-0077 point 15). */
  readonly cap: number;
  session: string | null; n: number;
  turn: string | null; held: string | null;
  /** Its session is new to it: the next message it is handed carries what was said before (hosted-recall.ts). */
  recall: boolean;
  /** Its host keeps it in its person's view for the hub, which has yet to say it is through with it (put-away.ts). */
  in_view: boolean;
  /** What the last piece of the agent's words left open for the next (fact-marks.ts); none when nothing is. */
  marks: MarkState | null;
}

/** The conversation's place on its host, held until the transaction ends. Nothing when it runs in the hub, or is gone. */
export async function lock(tx: Db, id: string, cap: number): Promise<Hosted | undefined> {
  return maybe<Hosted>(
    tx,
    `select c.id, c.org_id, c.user_id, c.host, c.title, c.day, c.template, c.model, c.effort, c.job_run, c.works, c.persona, c.builder, extract(epoch from clock_timestamp() - h.asked_at)::float8 as waited, h.state, h.session, h.n, h.turn, h.held, h.recall, h.in_view, h.marks, $2::int as cap
       from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id
      where h.conversation_id = $1 and c.host is not null for update of h`,
    [id, cap],
  );
}

/** Changes the conversation's row, and the copy the step holds. However it closes, nothing runs in it any more: what its agent left running ends with it. */
export async function keep(tx: Db, at: Hosted, change: Partial<Pick<Hosted, 'state' | 'session' | 'n' | 'turn' | 'held' | 'recall' | 'in_view' | 'marks'>>): Promise<void> {
  const keys = Object.keys(change) as (keyof typeof change)[];
  if (keys.length === 0) return;
  Object.assign(at, change);
  await tx.query(`update sprout_hosted set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where conversation_id = $1`, [at.id, ...keys.map((k) => (k === 'marks' && change.marks ? JSON.stringify(change.marks) : change[k]))]);
  if (change.state === 'closed') await cutLeft(tx, at.id);
}

/** Puts a command on its way to the conversation's host, with only what the host named it can do. A send its host holds, and the hub's word that it is through, say whether the host keeps the conversation in view. */
export async function put(tx: Db, at: Pick<Hosted, 'id' | 'org_id' | 'user_id' | 'host'>, order: Order): Promise<void> {
  const fit = fitTo(order, await canAt(tx, { orgId: at.org_id, userId: at.user_id }, at.host));
  await tx.query('insert into sprout_host_commands (org_id, user_id, machine, conversation_id, command) values ($1, $2, $3, $4, $5)', [at.org_id, at.user_id, at.host, at.id, JSON.stringify(fit)]);
  if (fit.do === 'settle' || (fit.do === 'send' && fit.hold)) await tx.query('update sprout_hosted set in_view = $2 where conversation_id = $1', [at.id, fit.do === 'send']);
  await tx.notify(hostLine(lineOf(at)), at.id);
}
