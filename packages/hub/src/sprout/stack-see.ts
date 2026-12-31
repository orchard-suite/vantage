/**
 * A stack as a person looks it up: their own conversation's, their chief of
 * staff's, a builder's, or, for an admin, a role's, in any space or area
 * they may open. It is the stack those agents load (stack.ts), so what the
 * page shows and what an agent reads are one thing.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { badRequest, notFound } from '../http.ts';
import { can, requireRoom } from '../roles.ts';
import { shedEntries } from '../toolshed/handed.ts';
import { spaceName } from '../web/library.ts';
import { declaredBuilders } from './named-builders.ts';
import { chiefNow } from './skills/chief.ts';
import { builderStack, entryStack, personStack, type Stack } from './stack.ts';

/** Whose stack it is: nobody named is the person's own; else `chief`, `builder:<name>`, or `role:<entry>`. */
const BUILDER = 'builder:';
const ROLE = 'role:';
export const CHIEF_ASKED = 'chief';

export async function stackAsked(ctx: AppContext, p: Principal, who = '', space = ''): Promise<Stack> {
  const at = space ? { space } : {};
  if (!who) return personStack(ctx, p, at);
  if (who === CHIEF_ASKED) return personStack(ctx, p, { ...at, chief: await chiefNow(ctx, p.orgId) });
  if (who.startsWith(BUILDER)) {
    const name = who.slice(BUILDER.length);
    if (!(await declaredBuilders(ctx, p.orgId)).some((b) => b.name === name)) throw notFound(`builder ${name}`);
    return builderStack(ctx, p, name, at);
  }
  if (who.startsWith(ROLE)) {
    const role = await entryStack(ctx, requireRoom(p, 'sprout', 'read'), who.slice(ROLE.length), at);
    if (!role) throw notFound(`entry ${who.slice(ROLE.length)} of the shed`);
    return role;
  }
  throw badRequest(`who is ${CHIEF_ASKED}, ${BUILDER}<name>, or ${ROLE}<entry of the shed>; leave it out for your own`);
}

/** One choice of a list, under the heading it sits in. */
export interface StackPick {
  readonly value: string;
  readonly label: string;
  readonly group?: 'Builders' | 'Roles';
}

/** What a person may look up: whose stack, and where. */
export async function stackPicks(ctx: AppContext, p: Principal): Promise<{ readonly who: readonly StackPick[]; readonly at: readonly StackPick[] }> {
  const [builders, entries, spaces] = await Promise.all([declaredBuilders(ctx, p.orgId), can(p, 'sprout', 'read') ? shedEntries(ctx, p.orgId) : [], accessibleWorkspaces(ctx.dbRead, p)]);
  const named = new Map(spaces.map((w) => [w.id, spaceName(w, p.userId)]));
  // A person's own space has no layer, and neither has an area of it.
  const shared = spaces.filter((w) => !w.disabled_at && (w.kind === 'team' || (w.area_of !== null && w.owner_user_id === null)));
  const label = (w: (typeof spaces)[number]): string => (w.area_of ? `${named.get(w.area_of) ?? w.slug}: ${w.area_name}` : named.get(w.id)!);
  return {
    who: [
      { value: '', label: 'You' },
      { value: CHIEF_ASKED, label: 'Your chief of staff' },
      ...builders.map((b) => ({ value: `${BUILDER}${b.name}`, label: b.name, group: 'Builders' as const })),
      ...entries.map((e) => ({ value: `${ROLE}${e.name}`, label: e.name, group: 'Roles' as const })),
    ],
    at: [{ value: '', label: 'In no space' }, ...shared.map((w) => ({ value: w.slug, label: label(w) })).sort((a, b) => a.label.localeCompare(b.label))],
  };
}
