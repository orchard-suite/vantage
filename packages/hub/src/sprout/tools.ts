/**
 * The tools one conversation holds while its Claude Code session is open
 * (ORC-0063 point 7, ORC-0067 point 4): the hub's own, behind the person's
 * door, and their outside tools at the runtime's gate. The set is worked
 * out once, when the session opens, and never changes as the person moves
 * between pages. Letting the tools go ends the live session.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { sproutDoor } from '../mcp/index.ts';
import { GATE_SERVER, gateServer, toolName } from '../live/gate.ts';
import { endLive, openLive, type LiveResult } from '../live/session.ts';
import type { Door } from './run.ts';

/** The server Claude Code knows the hub's own tools by. */
export const HUB_SERVER = 'vantage';

/** What Sprout is told of the outside tools this conversation holds, or could not open. */
export function outsideNote(live: LiveResult): string | undefined {
  if (!live) return undefined;
  if ('failed' in live) return `The person's outside tools (mail, calendar, and the like) could not be opened for this conversation: ${live.failed}. Say so when they ask for one; never pretend to hold it.`;
  const { tools, skipped, grant } = live.open;
  const lines = [
    tools.length ? `You also hold outside tools, as the ${GATE_SERVER} tools: ${tools.map((t) => toolName(t.id)).join(', ')}. Each acts as the person at its own product, never past what they may do there.` : undefined,
    skipped.length ? `These are not held now: ${skipped.map((s) => `${s.template} (${s.why})`).join('; ')}.` : undefined,
    tools.length && !grant ? 'The person has not signed in for these tools yet. The first call says how.' : undefined,
  ].filter((l): l is string => l !== undefined);
  return lines.length ? lines.join(' ') : undefined;
}

export async function conversationTools(ctx: AppContext, p: Principal, conversationId: string): Promise<Door> {
  const live = await openLive(ctx, { orgId: p.orgId, userId: p.userId, conversationId });
  const open = live && 'open' in live ? live.open : undefined;
  const hub = sproutDoor(ctx, p, open?.hubWaits);
  const gate = open?.tools.length ? gateServer(ctx, p, open) : undefined;
  return {
    servers: { [HUB_SERVER]: hub.server, ...(gate ? { [GATE_SERVER]: gate } : {}) },
    outside: outsideNote(live),
    close: async () => {
      await hub.close();
      await gate?.close().catch(() => undefined);
      if (open) await endLive(ctx, p.orgId, open.id);
    },
  };
}
