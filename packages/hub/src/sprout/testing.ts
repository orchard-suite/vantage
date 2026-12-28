/** What Sprout's tests share. */
import type { AppContext } from '../context.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { CARRIED } from './abilities.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';
import { tell } from '../templates/fixture.ts';

/** Waits for a condition the run reaches on its own, failing after a while. */
export async function until<T>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`waited ${ms}ms; last saw ${JSON.stringify(v)}`);
    await Bun.sleep(5);
  }
}

/** The agent template a hub `placeChats` set up runs its chats on: each chat that names no place runs on it, on the shared host (ORC-0080). */
export const TEMPLATE = 'helper';

/** Turns the shared host on in an organization, with `TEMPLATE` as the default every chat that names no place runs on, and a shared host that said hello naming every ability the hub carries. */
export async function placeChats(ctx: AppContext, orgId = DEFAULT_ORG): Promise<void> {
  await setOrgSetting(ctx.db, orgId, 'sprout', { ...(((await orgSetting(ctx.db, orgId, 'sprout')) as object | undefined) ?? {}), hosts: { own_machines: false, shared: true, template: TEMPLATE } });
  await tell(ctx, orgId, { name: TEMPLATE, title: 'Helper' });
  await ctx.db.query("insert into sprout_shared_hosts (org_id, agent, can) values ($1, 'claude-code', $2) on conflict (org_id) do update set can = excluded.can", [orgId, [...CARRIED]]);
}
