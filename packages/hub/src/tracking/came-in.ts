/**
 * How an item came in, and how its page says it (VAN-5039): the filing
 * event keeps the way (the app, an agent and the hub tool it called, mail,
 * another product, another hub, a script), and the page names the person
 * who asked before the one it is routed to. An item filed before the way
 * was kept reads it from the event's own actor, so none is without one.
 */
import type { AppContext } from '../context.ts';
import { dayOf, dayText } from '../day.ts';
import { agentLabels } from '../auth/agents.ts';
import { calledTool } from '../areas/mark.ts';
import { askerStanding } from '../filers.ts';
import type { Found } from './access.ts';
import { neverSignedIn } from './asker-read.ts';
import { appOf } from './apps.ts';
import { howText, standsText, type AskedFor, type Came, type Filing, type Way } from './came-words.ts';
import { newestEvent } from './newest-event.ts';
import { people } from './item-turn.ts';
import { onPeopleWork } from './kinds.ts';
import { laneName } from './lanes.ts';
import { isRequest } from './risk.ts';
import { RULE_ACTOR, ruleLabels } from './rules.ts';
import type { Actor, ActorKind } from './store.ts';
import { isInbox } from './triage-states.ts';

/** An actor's way in, from its kind alone. */
const WAY: Readonly<Record<ActorKind, Way>> = { person: 'app', agent: 'agent', token: 'script', import: 'import', app: 'product', system: 'system' };

/** How a filing made now came in: by mail when the product that files it says so, from another hub when its asker was brought from one, else as its actor came. */
export function cameNow(actor: Actor, o: { readonly mailed?: boolean | undefined; readonly brought?: boolean; readonly since?: string | undefined } = {}): Came {
  if (o.mailed) return { way: 'mail', ...(o.since ? { at: o.since } : {}) };
  if (o.brought) return { way: 'hub' };
  const way = WAY[actor.kind];
  const tool = way === 'agent' ? calledTool() : undefined;
  return { way, ...(tool ? { tool } : {}) };
}

interface Filed {
  readonly came: Came | null;
  readonly filed_by: string | null;
  readonly actor_id: string | null;
  readonly actor_kind: ActorKind;
  readonly agent_id: string | null;
  /** A tracker brought it, so its ticket says where it came from. */
  readonly imported: boolean;
  readonly changed: boolean;
}

const APP = 'app:';

/** What filed an item for its asker, by name: a rule of a kind that they pressed or set off, or another product. */
async function throughOf(ctx: AppContext, orgId: string, actorId: string): Promise<string | undefined> {
  if (actorId.startsWith(RULE_ACTOR)) return `the rule "${(await ruleLabels(ctx.dbRead, [actorId])).get(actorId)}"`;
  return actorId.startsWith(APP) ? (await appOf(ctx.dbRead, orgId, actorId.slice(APP.length)))?.name : undefined;
}

/** Who asked for an item and how it came in, for one the reader did not file and for any request; undefined for other work of the reader's own. */
export async function filingOf(ctx: AppContext, f: Found): Promise<Filing | undefined> {
  const { item } = f;
  const def = f.kind.definition;
  const mine = item.askerId === f.caller.userId;
  const request = isRequest(def);
  if (!item.askerId || (mine && !request)) return undefined;
  const [filed, stands] = await Promise.all([newestEvent<Filed>(ctx.dbRead, 'created', item.id), askerStanding(ctx.dbRead, item.workspaceId, item.askerId)]);
  const came = filed?.imported ? undefined : (filed?.came ?? (filed ? { way: WAY[filed.actor_kind] } : undefined));
  const [agent, product] = await Promise.all([
    came?.way === 'agent' && filed?.agent_id ? agentLabels(ctx.dbRead, [filed.agent_id]).then((m) => m.get(filed.agent_id!)) : undefined,
    came?.way === 'product' && filed?.actor_id ? throughOf(ctx, item.orgId, filed.actor_id) : undefined,
  ]);
  const filedBy = filed?.filed_by ?? undefined;
  const [names, unmet] = await Promise.all([filedBy ? people(ctx, [filedBy]) : undefined, mine ? false : neverSignedIn(ctx.dbRead, item.askerId)]);
  const how = came && howText(came, { mine: (filedBy ?? item.askerId) === f.caller.userId, agent, product });
  const undecided = item.class === 'not-started' && (request || isInbox(def, item.state));
  return {
    ...(how ? { how } : {}),
    stands,
    ...(filedBy ? { filedBy: names?.get(filedBy) ?? 'a person' } : {}),
    ...(unmet ? { unmet: true as const } : {}),
    // Words filed for someone are their filer's.
    ...(mine ? { mine: true as const } : filedBy ? {} : { words: filed?.changed ? ('changed' as const) : ('theirs' as const) }),
    // A tracker's kinds keep its words, Assignee and Reporter (VAN-3154).
    ...(onPeopleWork(def) ? {} : undecided ? { routed: 'to-decide' as const } : request ? { routed: 'decided' as const } : {}),
  };
}

/** Who asked for the item a card is about; undefined for the reader's own, and for one nobody asked for. */
export async function askedFor(ctx: AppContext, f: Found): Promise<AskedFor | undefined> {
  const { item } = f;
  if (!item.askerId || item.askerId === f.caller.userId) return undefined;
  const [filing, who, lane] = await Promise.all([filingOf(ctx, f), people(ctx, [item.askerId]), isRequest(f.kind.definition) ? laneName(ctx.db, item.id) : undefined]);
  const name = who.get(item.askerId);
  if (!filing || !name) return undefined;
  return {
    who: name,
    on: dayText(dayOf(item.createdAt)),
    ...(filing.how ? { how: filing.how } : {}),
    ...(filing.how && filing.stands ? { stands: standsText(filing.stands, lane) } : {}),
    ...(filing.words ? { words: filing.words } : {}),
    ...(filing.routed === 'to-decide' ? { routed: item.owner?.kind === 'user' && item.owner.id === f.caller.userId ? ('reader' as const) : ('owner' as const) } : {}),
  };
}
