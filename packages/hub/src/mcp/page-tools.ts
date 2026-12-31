/**
 * Sprout's act on the page beside the chat (VAN-5021 point 10), for an
 * agent the hub's own server of Sprout tools does not reach: one on its
 * person's own machine, which holds the hub's tools alone. It answers from
 * the page the person's newest message was written on, so an act that page
 * does not offer is refused with those it does. The person's browser runs
 * the act as the call shows in the conversation (sprout/hosted-events.ts).
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { PAGE_DOOR, type PageRef } from '../sprout/contract.ts';
import { ACT, asked, type ActInput } from '../sprout/show.ts';
import { guardFor } from './run.ts';

/** The page the person's newest message in the conversation was written on. */
async function pageBeside(ctx: AppContext, conversation: string): Promise<PageRef | undefined> {
  const r = await maybe<{ page: PageRef | null }>(ctx.db, "select page from sprout_queue where conversation_id = $1 and state <> 'queued' order by created_at desc limit 1", [conversation]);
  return r?.page ?? undefined;
}

export function registerPageTools(server: McpServer, ctx: AppContext, p: Principal): void {
  const guarded = guardFor(ctx.log.child({ surface: 'mcp', userId: p.userId }));
  server.registerTool(
    PAGE_DOOR,
    ACT,
    guarded<ActInput>(PAGE_DOOR, async (i) => {
      const page = p.conversation ? await pageBeside(ctx, p.conversation) : undefined;
      if (!page) throw badRequest('no page is open beside this conversation; link the thing in your answer instead');
      const offered = page.acts ?? [];
      if (!offered.some((a) => a.act === i.act)) throw badRequest(`the page "${page.title}" ${offered.length ? `offers ${offered.map((a) => a.act).join(', ')}, not ${i.act}` : 'offers no acts'}; link the thing in your answer instead`);
      return asked(i);
    }),
  );
}
