/**
 * An agent's write under a standing delegation (VAN-2010). Before an
 * agent's event is appended, the delegations in force that give it the
 * item judge what the event is: a listed act passes and the event names
 * the delegation; any other is refused, the agent is told it may propose,
 * and the grantor hears of it. An item its owner handed to the agent one by
 * one (VAN-3024) is worked under that hand-off, as before.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { notifyPerson } from '../notify/notify.ts';
import { itemLink, workspaceSlug } from '../text/links.ts';
import { clip } from './notices.ts';
import { kindById, type KindDef } from './kinds.ts';
import { actsOf, checkPolicy, underText } from './gate.ts';
import { covering, DELEGATIONS, type Standing } from './standing.ts';
import type { EventData, ItemState } from './state.ts';

/** A refused act, carrying what the grantor is told once the write is undone. */
export class PolicyRefusal extends HttpError {
  constructor(
    message: string,
    readonly notice: { readonly orgId: string; readonly workspaceId: string; readonly grantor: string; readonly item: string | undefined; readonly title: string; readonly text: string },
  ) {
    super(403, message);
  }
}

/** Whether the owner handed this item to this agent one by one: to it by name, or to the agents of an owner it acts for. */
function handedOver(s: ItemState, p: Principal): boolean {
  const d = s.delegate;
  if (!d || !p.agent) return false;
  if (d.agentId) return d.agentId === p.agent.id;
  return s.owner?.kind === 'user' ? s.owner.id === p.userId : !!s.owner && p.teamIds.includes(s.owner.id);
}

const email = async (db: Db, userId: string): Promise<string> => (await maybe<{ label: string }>(db, 'select coalesce(email, display_name, subject) as label from users where id = $1', [userId]))?.label ?? 'a person';

/** Judges each event an agent's write makes, one item at a time, inside the write's transaction. */
export class Underway {
  private readonly defs = new Map<string, KindDef>();
  private readonly covers = new Map<string, Standing[]>();

  constructor(
    private readonly tx: Db,
    private readonly p: Principal,
  ) {}

  /** The delegation the event is made under, undefined when none gives the agent the item; throws a PolicyRefusal when every one refuses it. */
  async judge(itemId: string, prior: ItemState | undefined, data: EventData, write: readonly { id: string; data: EventData }[]): Promise<string | undefined> {
    const agentId = this.p.agent?.id;
    if (!agentId || (prior && handedOver(prior, this.p))) return undefined;
    const at = prior ?? (data.type === 'created' ? { orgId: this.p.orgId, kindId: data.kindId, scope: data.scope ?? null, workspaceId: data.workspaceId } : undefined);
    if (!at) return undefined;
    let cover = this.covers.get(itemId);
    if (!cover) this.covers.set(itemId, (cover = await covering(this.tx, agentId, { orgId: this.p.orgId, kindId: at.kindId, scope: at.scope, workspaceId: at.workspaceId })));
    if (!cover.length) return undefined;
    const def = await this.def(at.kindId);
    const splits = data.type === 'created' && write.some((x) => x.id === itemId && x.data.type === 'linked' && x.data.rel === 'part-of');
    const acts = actsOf(def, prior, data, { userId: this.p.userId, splits });
    let first: { s: Standing; why: string; grantor: string } | undefined;
    for (const s of cover) {
      const grantor = await email(this.tx, s.grantedBy);
      const answer = checkPolicy(acts, s, grantor, prior);
      if (answer.ok) return s.id;
      first ??= { s, why: answer.why, grantor };
    }
    const key = prior?.key ?? (data.type === 'created' ? data.key : undefined);
    const what = key ?? `a new ${def.prefix} item`;
    const agent = this.p.agent?.label ?? 'an agent';
    throw new PolicyRefusal(`${what} was not changed: ${first!.why}`, {
      orgId: this.p.orgId,
      workspaceId: at.workspaceId,
      grantor: first!.s.grantedBy,
      item: prior?.key,
      title: `${agent} was refused under ${DELEGATIONS}/${first!.s.number} on ${what}`,
      text: clip(`${agent} for ${await email(this.tx, this.p.userId)} tried what ${underText(first!.s, first!.grantor)} does not let it do alone: ${first!.why}.`),
    });
  }

  private async def(kindId: string): Promise<KindDef> {
    let d = this.defs.get(kindId);
    if (!d) this.defs.set(kindId, (d = (await kindById(this.tx, kindId))!.definition));
    return d;
  }
}

/** Tells the grantor an agent's act under their delegation failed its policy; never fails the refusal it follows. */
export async function noticeRefusal(ctx: AppContext, r: PolicyRefusal): Promise<void> {
  try {
    const n = r.notice;
    const link = n.item ? itemLink(ctx, await workspaceSlug(ctx, n.workspaceId), n.item) : undefined;
    await notifyPerson(ctx, { orgId: n.orgId, workspaceId: n.workspaceId, userId: n.grantor, kind: 'refused', title: n.title, body: n.text, ...(link ? { link } : {}), ...(n.item ? { item: n.item } : {}) });
  } catch (err) {
    ctx.log.error('delegation.refusal.notice.failed', { error: err as Error });
  }
}

/**
 * Refuses an act that stays with people to an agent working under a
 * standing delegation over the workspace's scope (VAN-2010): nothing in a
 * policy lets it accept a decision there. Outside every delegation an
 * agent records what its person decided, as before (VAN-2009).
 */
export async function peopleOnlyUnder(db: Db, p: Principal, workspaceId: string, what: string): Promise<void> {
  if (!p.agent) return;
  const cover = await covering(db, p.agent.id, { orgId: p.orgId, kindId: '', scope: null, workspaceId });
  if (cover.length) throw new HttpError(403, `${what} stays with people: under ${DELEGATIONS}/${cover[0]!.number} an agent never approves, accepts a proposal, grants an exception, or accepts a decision; write it as proposed for a person to accept`);
}
