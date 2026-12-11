/**
 * The tools one conversation holds while its Claude Code session is open
 * (ORC-0063 point 7, ORC-0067 point 4): the hub's own, behind the person's
 * door, and their outside tools at the runtime's gate. The set is worked
 * out once, when the session opens, and never changes as the person moves
 * between pages. Letting the tools go ends the live session. A call that
 * reaches other people is kept for the person's Send (ORC-0068): the
 * conversation hears of it through `held`, and Sprout reads that it waits.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { sproutDoor } from '../mcp/index.ts';
import { GATE_SERVER, gateServer, toolName } from '../live/gate.ts';
import { HELD, type Hold } from '../live/held.ts';
import { waitsAlone } from '../live/hub-tools.ts';
import { templateOf } from '../live/check.ts';
import { endLive, openLive, type LiveResult } from '../live/session.ts';
import { keepAct, MAX_WAITING } from './acts.ts';
import type { Door, Held } from './session.ts';
import { sproutServer, SPROUT_SERVER } from './tool-asks.ts';
import { conversationSkills } from './skills/session.ts';
import { sproutSettings } from './settings.ts';
import { webDoor, webRoute } from './web.ts';
import { countAct } from './measures.ts';
import { overrides } from '../roles.ts';

/** The server Claude Code knows the hub's own tools by. */
export const HUB_SERVER = 'vantage';

/** What Sprout reads when a conversation already holds as many cards as it may. */
export const TOO_MANY = `This reaches other people, so it would wait for the person's own Send, but ${MAX_WAITING} acts already wait on them in this conversation. It was not kept and nothing has gone. Tell the person to send or cancel what waits first.`;

/** The tools held, under the template each came from. */
function byTemplate(tools: readonly { readonly id: string }[]): string {
  const groups = new Map<string, string[]>();
  for (const t of tools) {
    const template = templateOf(t.id);
    groups.set(template, [...(groups.get(template) ?? []), toolName(t.id)]);
  }
  return [...groups].map(([template, names]) => `${template} (${names.join(', ')})`).join('; ');
}

/** What Sprout is told of the outside tools this conversation holds, or could not open. */
export function outsideNote(live: LiveResult): string | undefined {
  if (!live) return undefined;
  if ('failed' in live) return `The person's outside tools (mail, calendar, and the like) could not be opened for this conversation: ${live.failed}. Say so when they ask for one; never pretend to hold it.`;
  const { tools, skipped, grant } = live.open;
  const lines = [
    tools.length ? `You also hold outside tools, as the ${GATE_SERVER} tools, from ${byTemplate(tools)}. Each acts as the person at its own product, never past what they may do there.` : undefined,
    skipped.length ? `These are not held now: ${skipped.map((s) => `${s.template} (${s.why})`).join('; ')}.` : undefined,
    tools.length && !grant ? 'The person has not signed in for these tools yet. The first call says how.' : undefined,
  ].filter((l): l is string => l !== undefined);
  return lines.length ? lines.join(' ') : undefined;
}

export async function conversationTools(ctx: AppContext, p: Principal, conversationId: string, held: Held): Promise<Door> {
  const live = await openLive(ctx, { orgId: p.orgId, userId: p.userId, conversationId });
  const open = live && 'open' in live ? live.open : undefined;
  const hold: Hold = async (h) => {
    const kept = await keepAct(ctx.db, { conversationId, orgId: p.orgId, userId: p.userId }, h);
    if (kept === 'full') return TOO_MANY;
    if (kept.fresh) {
      await held({ act: kept.id, tool: h.tool, body: h.body });
      ctx.metrics.sproutActs.add(1, { outcome: 'held', via: h.via });
      await countAct(ctx.db, { orgId: p.orgId, userId: p.userId, via: h.via, outcome: 'held' });
      ctx.log.info('sprout.act.held', { conversationId, userId: p.userId, act: kept.id, tool: h.tool, via: h.via });
    }
    return HELD;
  };
  // The runtime names the hub tools that wait when it checked the whole set; with no session it checked nothing, and the hub's own set decides.
  const hub = sproutDoor(ctx, p, open ? open.hubWaits : waitsAlone(), hold);
  const gate = open?.tools.length ? gateServer(ctx, p, open, hold) : undefined;
  return {
    // Sprout's own tools: only a Platform admin may store a secret, so only their conversation can ask for one.
    servers: { [HUB_SERVER]: hub.server, ...(gate ? { [GATE_SERVER]: gate } : {}), [SPROUT_SERVER]: sproutServer(overrides(p)) },
    outside: outsideNote(live),
    skills: await conversationSkills(ctx, p, conversationId),
    // The web only where the estate turned it on and the model's route has Claude's web tools.
    web: webRoute(ctx.config) ? undefined : webDoor((await sproutSettings(ctx.db, p.orgId)).web),
    close: async () => {
      await hub.close();
      await gate?.close().catch(() => undefined);
      if (open) await endLive(ctx, p.orgId, open.id);
    },
  };
}
