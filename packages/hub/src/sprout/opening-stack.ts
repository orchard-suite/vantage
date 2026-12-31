/**
 * What a conversation reads as its session opens (ORC-0080 point 7), by
 * what it is: an item's builder its own entry's layers and where the item
 * is, a job its space's, any other its person's, with the chief of staff's
 * brief last in the day's own. The shared host reads it back
 * (shared-back.ts). A person's machine is sent it with the start, for a
 * conversation whose layers are not the ones the machine's own memory file
 * holds: a builder, which reads none of its person's words, and the chief
 * of staff.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import type { Hosted } from './hosted-row.ts';
import { sproutPrincipal } from './principal.ts';
import { chiefOfStaff } from './skills/chief.ts';
import { conversationSkills } from './skills/session.ts';
import { spaceOf } from './space.ts';
import { builderStack, jobStack, personStack, type Stack } from './stack.ts';
import type { Trial } from './watch/trials.ts';

/** What the stack of a conversation turns on, beside who it is for. */
export interface Opened {
  readonly id: string;
  readonly org_id: string;
  readonly works: string | null;
  readonly builder: string | null;
  readonly persona: string | null;
}

export interface OpeningAsk {
  readonly person: Principal | undefined;
  readonly job?: { readonly workspace_id: string; readonly person: string | null } | undefined;
  readonly trials?: readonly Trial[] | undefined;
  readonly chief?: string | undefined;
}

/** The stack a conversation opens with; none for a job whose install is gone. */
export async function openingStack(ctx: AppContext, r: Opened, o: OpeningAsk): Promise<Stack | undefined> {
  if (!o.person) return o.job ? jobStack(ctx, r.org_id, o.job.workspace_id, o.job.person ?? undefined) : undefined;
  // The day's own is in no space: it is the chief of staff's of them all.
  const at = o.chief === undefined ? { workspaceId: (await spaceOf(ctx.db, r.id)) ?? undefined } : {};
  if (r.works === 'start') return builderStack(ctx, o.person, r.builder ?? undefined, at);
  return personStack(ctx, o.person, { ...at, persona: r.persona, chief: o.chief, ...(o.trials ? { trials: o.trials } : {}) });
}

/** The words a person's machine is sent with a start: a builder's stack, or the chief of staff's. None for any other conversation there, which reads the machine's own memory file as its person's sessions do. */
export async function machineStack(ctx: AppContext, tx: Db, at: Hosted): Promise<string | undefined> {
  if (at.works !== 'start' && at.day === null) return undefined;
  const on = { ...ctx, db: tx };
  const person = await sproutPrincipal(tx, at.user_id, at.id);
  if (!person) return undefined;
  const chief = at.day === null ? undefined : await chiefOfStaff(on, at.org_id, at.id, await conversationSkills(on, person, at.id));
  return (await openingStack(on, at, { person, chief }))?.text || undefined;
}
