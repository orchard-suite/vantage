/**
 * The hub an eval case seeds: its people, each calling the hub's own tools
 * as an agent would for them. Sprout's cases and the plugin's cases both
 * seed through it, so a case's world is made by the same calls its run
 * makes, never by rows written beside them.
 */
import { inProcess } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { ensureUser } from '../auth/identity.ts';
import { hubTools } from '../mcp/index.ts';

/** A person of the case's hub, calling the hub's own tools as an agent would for them. */
export interface Caller {
  readonly userId: string;
  readonly email: string;
  /** The person as the hub's stores know them: for what a seed must make where no tool reaches, as the hub's own pages and jobs would. */
  readonly principal: Principal;
  /** Calls one of the hub's tools as this person, and answers its text; a tool error throws. */
  call(tool: string, args: Record<string, unknown>): Promise<string>;
}

/** The case's hub while it is seeded and checked. */
export interface CaseHub {
  readonly ctx: AppContext;
  /** A person of the hub, made on first use: `ada` is ada@example.com. */
  as(subject: string, opts?: { readonly admin?: boolean }): Promise<Caller>;
  /** One working session of an agent of a person's: each call it makes names that agent and its run, as a runtime's or a laptop's session does. */
  session(who: Caller, as: { readonly agent: { readonly id: string; readonly label: string }; readonly run: string }): Caller;
}

/** A case's hub over a context, and the way to close the doors its people opened. */
export function caseHub(ctx: AppContext): CaseHub & { close(): Promise<void> } {
  const callers = new Map<string, Caller>();
  const open: { close(): Promise<void> }[] = [];
  const callerOf = (principal: Principal, email: string): Caller => {
    const tools = inProcess(hubTools(ctx, principal));
    open.push(tools);
    return {
      userId: principal.userId,
      email,
      principal,
      async call(tool, args) {
        const r = await tools.callTool(tool, args);
        const text = r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
        if (r.isError) throw new Error(`${tool} refused: ${text}`);
        return text;
      },
    };
  };
  return {
    ctx,
    async as(subject, opts = {}) {
      const known = callers.get(subject);
      if (known) return known;
      const identity = await ensureUser(ctx.db, ctx.log, DEFAULT_ORG, { subject, email: `${subject}@example.com`, name: subject, objectId: `oid-${subject}` });
      const system = opts.admin ? ('platform' as const) : undefined;
      await ctx.db.query('update users set system_role = $2 where id = $1', [identity.user.id, system ?? null]);
      const caller = callerOf({ userId: identity.user.id, orgId: DEFAULT_ORG, subject, ...(system ? { system } : {}), teamIds: identity.teamIds, surface: 'api', via: 'token' }, identity.user.email ?? `${subject}@example.com`);
      callers.set(subject, caller);
      return caller;
    },
    session: (who, as) => callerOf({ ...who.principal, surface: 'mcp', agent: as.agent, run: as.run }, who.email),
    async close() {
      await Promise.all(open.map((o) => o.close().catch(() => undefined)));
    },
  };
}
