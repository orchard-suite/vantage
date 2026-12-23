/** What Sprout's tests share. */
import type { AppContext } from '../context.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { CARRIED } from './abilities.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';
import { putSecret } from '../secrets.ts';
import { noNetwork } from '../scratch.ts';
import type { TestOptions } from '../testing.ts';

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

/** The agent template every person holds in a hub opened with `chatsOn`: each chat that names no place runs on it, on the shared host (ORC-0080). */
export const TEMPLATE = 'helper';

const CATALOG_URL = 'https://catalog.example.com';

/** The catalog's answer for `TEMPLATE`, which lets everyone in; any other call goes to `rest`. */
function catalogBeside(rest: typeof fetch): typeof fetch {
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.startsWith(CATALOG_URL)) return rest(input, init);
      if (url.endsWith('/v1/access/lets-in')) return Response.json({ letsIn: true });
      return Response.json({ entities: [{ blueprint: 'agent_template', key: TEMPLATE, title: 'Helper', fields: { version: 1, discipline: 'work', tested: 'passed' } }], total: 1 });
    },
    { preconnect: () => undefined },
  );
}

/** A test hub's options with a catalog that lets everyone hold `TEMPLATE`; `placeChats` then gives every chat its place. */
export function chatsOn(over: TestOptions = {}): TestOptions {
  return { ...over, env: { ...(over.env ?? {}), CATALOG_ASK: JSON.stringify({ url: CATALOG_URL, token: 'catalog-ask' }) }, fetch: catalogBeside(over.fetch ?? noNetwork()) };
}

/** Turns the shared host on in an organization, with `TEMPLATE` as the default every chat that names no place runs on, and a shared host that said hello naming every ability the hub carries. */
export async function placeChats(ctx: Pick<AppContext, 'db' | 'config'>, orgId = DEFAULT_ORG): Promise<void> {
  await setOrgSetting(ctx.db, orgId, 'sprout', { ...(((await orgSetting(ctx.db, orgId, 'sprout')) as object | undefined) ?? {}), hosts: { own_machines: false, shared: true, template: TEMPLATE } });
  await putSecret(ctx.db, ctx.config.SECRETS_KEY, orgId, 'catalog-ask', 'ask-token');
  await ctx.db.query("insert into sprout_shared_hosts (org_id, agent, can) values ($1, 'claude-code', $2) on conflict (org_id) do update set can = excluded.can", [orgId, [...CARRIED]]);
}
