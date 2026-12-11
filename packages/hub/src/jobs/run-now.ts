/**
 * A run asked for by hand (VAN-3112): the one fire that waits for no
 * schedule and checks for no work. A personal job's person asks for
 * their own run, or a Platform admin for a person it serves; a workspace
 * job's owner or a Platform admin asks for the workspace's. It is a fire like
 * any other: the job must be on, a budget still holds it back, the fire
 * is kept with who asked, and the run is held to the same fence.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isWorkspaceOwner, type WorkspaceRow } from '../authz.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { findItem } from '../tracking/access.ts';
import { fireInstall, type Fired } from './fire.ts';
import type { Install } from './install.ts';
import { userByAddress } from './install-write.ts';
import { visibleInstall } from './view.ts';
import { can } from '../roles.ts';

export interface RunNow {
  /** The person a personal job runs for, by address; the caller when left out. */
  readonly person?: string | undefined;
  /** What to do this once, in the asker's words; the job reads it as data. */
  readonly ask?: string | undefined;
  /** For a job that finished work starts: the one done item in its workspace this run is for, by key. */
  readonly item?: string | undefined;
}

/** The item a run by hand is for, by its key: only a job that finished work starts takes one, and only a done item in its own workspace. */
async function itemFor(ctx: AppContext, p: Principal, i: Install, ref: string): Promise<string> {
  if (i.trigger.on !== 'showcase') throw badRequest(`${i.template} is not started by finished work, so a run by hand takes no item; say what you want in ask`);
  const { item } = await findItem(ctx, p, ref);
  if (item.workspaceId !== i.workspaceId || item.class !== 'done') throw badRequest(`${item.key} is not finished work in this job's workspace; its run is for a done item there`);
  return item.key;
}

export async function runNow(ctx: AppContext, p: Principal, id: string, input: RunNow): Promise<Fired> {
  if (p.background) throw forbidden('a run by hand is asked for in a session, never by a background run');
  const i = await visibleInstall(ctx, p, id);
  let person: string | null = null;
  if (i.mode === 'live') throw badRequest(`${i.template} is a live template: Sprout calls its tools for a person who is there, and it has no run to start`);
  if (i.mode === 'personal') {
    person = input.person ? await userByAddress(ctx, p.orgId, input.person) : p.userId;
    if (person !== p.userId && !can(p, 'jobs', 'act')) throw forbidden('only the person a personal job serves runs it for themselves, or whoever acts in the Jobs room');
    if (!i.people.some((x) => x.user === person)) throw forbidden(`${i.template} in this workspace does not name ${input.person ?? 'you'}; a Platform admin names whom it serves`);
  } else {
    if (input.person) throw badRequest('a workspace job runs for the whole workspace; it takes no person');
    const ws = (await ctx.db.query<WorkspaceRow>('select * from workspaces where id = $1', [i.workspaceId]))[0]!;
    if (!isWorkspaceOwner(p, ws) && !can(p, 'jobs', 'act')) throw forbidden(`only ${ws.slug}'s owner or whoever acts in the Jobs room runs its workspace jobs`);
  }
  const ask = input.ask?.trim();
  const item = input.item ? await itemFor(ctx, p, i, input.item) : undefined;
  const fired = await fireInstall(ctx, i, person, { hand: p.userId, ...(ask ? { ask } : {}), ...(item ? { item } : {}) });
  if (fired.skipped) throw new HttpError(409, `${i.template} did not run: ${fired.skipped}`);
  return fired;
}
