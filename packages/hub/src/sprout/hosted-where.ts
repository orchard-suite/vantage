/**
 * What a conversation a host runs still holds of the instructions it heard
 * along the way (stack-where.ts), from what its host says of its context.
 * A compaction took them all. A subagent heard its own in a context its
 * parent never sees, and its tool calls come to the hub as the same
 * conversation's, so what was first said while one worked with the hub's
 * tools is said again to its parent. A session that knows nothing of what
 * was said before holds only what it opened with.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { arrived, newlyIn } from '../mcp/where.ts';
import type { Shows } from './hosted-events.ts';
import { canAt, SHARED_HOST } from './hosts.ts';
import { hostedRun } from './hosted-run.ts';
import type { Principal } from '../auth/principal.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { sproutPrincipal } from './principal.ts';
import { spaceOf } from './space.ts';
import { compacted, heardApart } from './stack-where.ts';

interface At {
  readonly id: string;
  readonly org_id: string;
}

/** A tool call may reach the hub this long before its host says the task that made it began. */
const AHEAD_MS = 5000;

/** Its session begins with nothing of what was said before. */
export const heardNothing = (tx: Db, at: At): Promise<void> => compacted(tx, at.org_id, hostedRun(at.id));

/** Takes in what an event says of the context. `flush` keeps the events before it, which a task's end reads. */
export async function noteContext(tx: Db, at: At, e: Shows, flush: () => Promise<void>): Promise<void> {
  if (e.kind === 'compacted') return heardNothing(tx, at);
  if (e.kind !== 'task.ended') return;
  await flush();
  const began = await maybe<{ at: Date }>(
    tx,
    `select s.at from sprout_events s where s.conversation_id = $1 and s.body ->> 'kind' = 'task.started' and s.body ->> 'task' = $2
       and exists (select 1 from sprout_events t where t.conversation_id = s.conversation_id and t.body ->> 'kind' = 'tool.started' and t.body ->> 'parent' = s.body ->> 'call' and t.body ->> 'name' like '%vantage%')
     order by s.seq desc limit 1`,
    [at.id, e.task],
  );
  if (began) await heardApart(tx, at.org_id, hostedRun(at.id), new Date(began.at.getTime() - AHEAD_MS));
}

/** A session on a person's machine that is a conversation of theirs on the hub. */
export interface SessionChat {
  /** The space the conversation is in. */
  readonly space?: string;
  /** Its machine was sent its whole stack with its start, as a builder's is (opening-stack.ts), so the session holds it already. */
  readonly handed: boolean;
}

/** The person's own conversation whose session on their machine goes by one of these ids: its run, or its desktop app's thread. */
export async function sessionChat(db: Db, p: Pick<Principal, 'orgId' | 'userId'>, sessions: readonly (string | undefined)[]): Promise<SessionChat | undefined> {
  const ids = sessions.filter((x) => x !== undefined && x !== '');
  if (!ids.length) return undefined;
  const at = await maybe<{ id: string; host: string | null; own: boolean }>(db, "select c.id, c.host, (c.works is not distinct from 'start' or c.day is not null) as own from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id where h.session = any($1::text[]) and c.org_id = $2 and c.user_id = $3 order by c.created_at desc limit 1", [ids, p.orgId, p.userId]);
  if (!at) return undefined;
  const id = await spaceOf(db, at.id);
  const space = id ? (await workspaceById(db, id))?.slug : undefined;
  const handed = at.own && at.host !== null && at.host !== SHARED_HOST && (await canAt(db, p, at.host)).includes('stack');
  return { ...(space ? { space } : {}), handed };
}

/** The instructions of a space its person moved the conversation into, where it does not hold them yet. */
export async function movedInto(ctx: AppContext, tx: Db, at: At & { readonly user_id: string }, slug: string): Promise<string | undefined> {
  const p = await sproutPrincipal(tx, at.user_id, at.id);
  const ws = p ? await maybe<{ id: string }>(tx, 'select id from workspaces where org_id = $1 and slug = $2', [at.org_id, slug]) : undefined;
  if (!p || !ws) return undefined;
  const parts = await newlyIn({ ...ctx, db: tx }, p, hostedRun(at.id), [ws.id]);
  return parts.length ? arrived(parts) : undefined;
}
