/**
 * What an admin has Sprout say to people (VAN-5021 point 19): a note in
 * each one's own chat of the day, with no model call. The admin says it to
 * a group a page counts (those an act failed for, those who went quiet, one
 * person they help) and is told how many it reached, never who. Whoever has
 * no chat here gets it as a notice instead, on the channel they chose.
 */
import type { AppContext } from '../../context.ts';
import { randomId } from '../../crypto.ts';
import type { Db } from '../../db/db.ts';
import { signInLink } from '../../live/gate.ts';
import { notifyPerson } from '../../notify/notify.ts';
import { today } from '../day.ts';
import { pickModel } from '../model-pick.ts';
import { hasSprout } from '../rollout.ts';
import { placeOfPerson } from '../start.ts';
import { append } from '../store.ts';
import type { Problem } from '../watch/problems.ts';

export interface AdminNote {
  readonly text: string;
  readonly link?: { readonly label: string; readonly href: string };
}

/** Puts a note in a person's chat of the day; false for one who has no chat here now. */
async function inChat(ctx: AppContext, orgId: string, userId: string, note: AdminNote): Promise<boolean> {
  if (!(await hasSprout(ctx.db, orgId, userId)).has) return false;
  const owner = { orgId, userId };
  const at = await placeOfPerson(ctx, owner);
  if (!at) return false;
  const { model } = await pickModel(ctx, owner, { template: at.place.template?.name });
  const { row } = await today(ctx, owner, model, undefined, { host: at.place.host, ...(at.place.template ? { template: at.place.template.name } : {}) });
  await append(ctx.db, row.id, [{ kind: 'note', id: `nte_${randomId()}`, text: note.text, ...(note.link ? { link: note.link } : {}) }]);
  return true;
}

/** Tells one person, in their chat where they have one. Answers whether it reached them. */
export async function tell(ctx: AppContext, orgId: string, userId: string, title: string, note: AdminNote): Promise<boolean> {
  if (await inChat(ctx, orgId, userId, note)) return true;
  const { row } = await notifyPerson(ctx, { orgId, workspaceId: null, userId, kind: 'tools', title, body: note.text, ...(note.link ? { link: note.link.href } : {}) });
  return row !== null;
}

/** Tells each of a group; one that fails never keeps it from the rest. */
export async function tellEach(ctx: AppContext, orgId: string, people: readonly string[], title: string, note: AdminNote): Promise<number> {
  let reached = 0;
  for (const id of people) {
    try {
      if (await tell(ctx, orgId, id, title, note)) reached++;
    } catch (err) {
      ctx.log.warn('sprout.tell.failed', { orgId, userId: id, error: err });
    }
  }
  return reached;
}

/** Everyone a problem failed for in their own chats since it began; a background job's calls are nobody's to hear of. */
export const hitBy = async (db: Db, orgId: string, p: Pick<Problem, 'app' | 'kind' | 'acts' | 'beganAt'>): Promise<string[]> =>
  (await db.query<{ id: string }>('select distinct f.user_id as id from sprout_tool_fails f join users u on u.id = f.user_id and u.disabled_at is null where f.org_id = $1 and f.app = $2 and f.kind = $3 and f.act = any($4::text[]) and not f.job and f.at >= $5', [orgId, p.app, p.kind, p.acts, p.beganAt])).map((r) => r.id);

const HUB_LINK = 'Open Vantage';

/** Where a person mends what Sprout lacks for them: the sign-in for their own tools, or the hub for one who never opened it, or whose hub has no such page. */
export function mendLink(ctx: AppContext, who: { readonly email: string | null; readonly signed: boolean }): { readonly label: string; readonly href: string } {
  const signIn = who.signed && who.email ? signInLink(ctx, who.email) : undefined;
  return signIn ? { label: 'Sign in', href: signIn } : { label: HUB_LINK, href: ctx.config.PUBLIC_URL };
}

/** Sends one person the sign-in, in their chat where they have one. */
export async function sendSignIn(ctx: AppContext, orgId: string, who: { readonly id: string; readonly email: string | null; readonly signed: boolean }): Promise<boolean> {
  const link = mendLink(ctx, who);
  const text = who.signed ? 'Your sign-in for mail and files ran out, so Sprout cannot reach them for you. Sign in once, and it works again.' : 'Sprout is ready for you in Vantage. Open it once with your work sign-in to start.';
  if (!who.signed) return invite(ctx, orgId, who.id, text, link.href);
  return tell(ctx, orgId, who.id, 'Sign in once so Sprout can reach your tools', { text, link });
}

/** Writes to a person who never opened the hub: an admin's own word, by mail. */
async function invite(ctx: AppContext, orgId: string, userId: string, body: string, link: string): Promise<boolean> {
  return (await notifyPerson(ctx, { orgId, workspaceId: null, userId, kind: 'tools', title: 'Sprout is ready for you', body, link, invite: true })).row !== null;
}

/** Sends each person who lacks something what they lack: their own link, and nothing else. */
export async function sendReady(ctx: AppContext, orgId: string, people: readonly { readonly id: string; readonly never: boolean }[]): Promise<number> {
  const rows = new Map((await ctx.db.query<{ id: string; email: string | null }>('select id, lower(email) as email from users where org_id = $1 and id = any($2::text[])', [orgId, people.map((x) => x.id)])).map((r) => [r.id, r.email]));
  let sent = 0;
  for (const x of people) {
    const who = { email: rows.get(x.id) ?? null, signed: !x.never };
    const { href } = mendLink(ctx, who);
    const ok = x.never
      ? await invite(ctx, orgId, x.id, 'You are getting Sprout, your own AI helper at work. Open Vantage once with your work sign-in, so it is ready on your first day.', href)
      : (await notifyPerson(ctx, { orgId, workspaceId: null, userId: x.id, kind: 'tools', title: 'Sign in once so Sprout can reach your tools', body: 'Your sign-in for mail and files is missing or ran out. Sign in once, and Sprout can read them for you.', link: href })).row !== null;
    if (ok) sent++;
  }
  return sent;
}
