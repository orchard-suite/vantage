/**
 * An Orrery action's form in the chat (VAN-5109), for an agent the hub's own
 * server of Sprout tools does not reach: one on its person's own machine,
 * which holds the hub's tools alone. It is the tool Sprout holds
 * (sprout/form-tool.ts), opened in the conversation the call comes from.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { FORM_DOOR } from '../sprout/contract.ts';
import type { FormInput } from '../sprout/form.ts';
import { FORM, shownForm } from '../sprout/form-tool.ts';
import { guardFor, text } from './run.ts';

export function registerFormTools(server: McpServer, ctx: AppContext, p: Principal): void {
  const guarded = guardFor(ctx.log.child({ surface: 'mcp', userId: p.userId }));
  server.registerTool(
    FORM_DOOR,
    FORM,
    guarded<FormInput>(FORM_DOOR, async (i) => {
      if (!p.conversation) throw badRequest('this is not a chat your person reads in Vantage, so no form can show in it; run the action with Orrery\'s own tools, or link its page');
      return text(await shownForm(ctx, p, p.conversation, i));
    }),
  );
}
