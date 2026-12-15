/**
 * Start, from an item's page (ORC-0077 points 1, 4, 10, 11): a run on an
 * item is a conversation whose first message is its item. Its person picks
 * the agent and where it runs, as on their own machine: an agent template
 * they may use, on the shared host, or a machine of their own. With no
 * pick, the item's kind names the program's default template. The run acts
 * from go: the hub sends its first message, and nothing waits on the
 * person.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { badRequest, forbidden } from '../http.ts';
import { usableTemplates } from '../catalog/templates.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { isOwner } from '../tracking/owner.ts';
import { isOrder } from '../tracking/order.ts';
import { workspaceSlug } from '../text/links.ts';
import { RUN_STARTED } from './about.ts';
import { hostsOf, SHARED_HOST, sharedHost } from './hosts.ts';
import { defaultModel, startConversation } from './start.ts';
import { ownConversation, type ConversationRow, type Owner } from './store.ts';

/** One place a run may go: an agent template on the shared host, or a machine of the person's own with the agent it has. */
export interface StartPick {
  /** `sandbox`, or the machine's name. */
  readonly host: string;
  /** The template, on the shared host. */
  readonly template?: string;
  /** How a person reads it: the template's title, or the machine. */
  readonly title: string;
}

/** What Start offers on an item's page: every place the run may go, the one it takes with no pick, and why there is none when there is none. */
export interface StartOffer {
  readonly picks: readonly StartPick[];
  /** The pick a press with no choice takes. */
  readonly default?: StartPick;
  /** Why Start offers nothing here, or why the catalog did not answer. */
  readonly says?: string;
}

/** Why the reader may not start the item now, if they may not: only its owner starts it, while it is open, and not an order. */
function barred(p: Principal, f: Found): string | undefined {
  if (isOrder(f.kind.definition)) return 'an order is worked by its chief of staff, not started from its page';
  if (f.item.class === 'done' || f.item.class === 'parked') return `${f.item.key} is closed`;
  if (!isOwner(f.item.owner, p)) return `only ${f.item.key}'s owner starts it`;
  if (f.locked || f.managed || f.bundled) return `${f.item.key} is read only here`;
  return undefined;
}

/** Every place the reader's run may go, and the default: the kind's template on the shared host, else the first machine of theirs. */
async function picksFor(ctx: AppContext, p: Principal, f: Found): Promise<StartOffer> {
  const o: Owner = { orgId: p.orgId, userId: p.userId };
  const shared = await sharedHost(ctx.db, p.orgId);
  const usable = shared ? await usableTemplates(ctx, p) : undefined;
  const templates: StartPick[] = (usable?.templates ?? []).map((t) => ({ host: SHARED_HOST, template: t.name, title: t.title }));
  const machines: StartPick[] = (await hostsOf(ctx.db, o)).map((h) => ({ host: h.machine, title: `Your machine, ${h.machine}${h.agent ? ` (${h.agent})` : ''}` }));
  const picks = [...templates, ...machines];
  const named = f.kind.definition.template;
  const preferred = (named ? templates.find((t) => t.template === named) : undefined) ?? machines[0] ?? templates[0];
  const says = usable?.error
    ? `The catalog did not answer for the agent templates: ${usable.error}`
    : !picks.length
      ? shared
        ? 'No agent template is yours to use, and you named no machine of your own as a host.'
        : 'This hub runs no shared host, and you named no machine of your own as a host.'
      : named && !templates.some((t) => t.template === named)
        ? `This kind of item runs on ${named} by default, which is not yours to use here.`
        : undefined;
  return { picks, ...(preferred ? { default: preferred } : {}), ...(says ? { says } : {}) };
}

/** What Start offers the reader on the item's page; none when they may not start it. */
export async function startOffer(ctx: AppContext, p: Principal, f: Found): Promise<StartOffer | undefined> {
  if (p.module || barred(p, f)) return undefined;
  return picksFor(ctx, p, f);
}

/** The run of this item its person started that still works, if one does: its first message not yet answered, or a turn of it under way or waiting on them. A second press answers it rather than start another. */
async function working(ctx: AppContext, o: Owner, href: string): Promise<ConversationRow | undefined> {
  const r = await maybe<{ id: string }>(
    ctx.db,
    `select c.id from sprout_conversations c
      where c.org_id = $1 and c.user_id = $2
        and exists (select 1 from sprout_events a where a.conversation_id = c.id and a.body->>'kind' = 'about' and a.body->'about'->>'href' = $3)
        and exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.scheduled and q.text = $4 and (q.state <> 'done' or c.state in ('working', 'waiting')))
      order by c.created_at desc limit 1`,
    [o.orgId, o.userId, href, RUN_STARTED],
  );
  return r ? ownConversation(ctx.db, o, r.id) : undefined;
}

/**
 * Starts a run on the item for its owner: a conversation about it, on the
 * place picked, else the default, whose first message the hub sends. A run
 * of it that still works is answered as it stands.
 */
export async function startOnItem(ctx: AppContext, p: Principal, ref: string, pick: { readonly host?: string | undefined; readonly template?: string | undefined }): Promise<{ readonly row: ConversationRow; readonly started: boolean; readonly line: string }> {
  const f = await findItem(ctx, p, ref);
  const why = barred(p, f);
  if (why) throw why.startsWith('only') ? forbidden(why) : badRequest(why);
  const o: Owner = { orgId: p.orgId, userId: p.userId };
  const href = `/w/${encodeURIComponent(await workspaceSlug(ctx, f.item.workspaceId))}/work/${encodeURIComponent(f.item.key)}`;
  const running = await working(ctx, o, href);
  if (running) return { row: running, started: false, line: `${f.item.key} runs already in ${running.title || running.id}` };
  const offer = await picksFor(ctx, p, f);
  const asked = pick.host !== undefined || pick.template !== undefined;
  const at = asked ? offer.picks.find((x) => (pick.template !== undefined ? x.template === pick.template : x.host === pick.host && x.template === undefined) && (pick.host === undefined || x.host === pick.host)) : offer.default;
  if (!at) {
    const open = offer.picks.map((x) => x.template ?? x.host).join(', ');
    throw badRequest(asked ? `${pick.template ?? pick.host} is not a place ${f.item.key} may run for you; ${open ? `it may run on ${open}` : offer.says ?? 'it may run nowhere'}` : (offer.says ?? `${f.item.key} may run nowhere for you`));
  }
  const { row } = await startConversation(ctx, p, o, { model: defaultModel(ctx), about: { item: f.item.key, start: true }, host: at.host, ...(at.template ? { template: at.template } : {}) });
  ctx.log.info('sprout.item.started', { item: f.item.key, conversationId: row.id, host: at.host, ...(at.template ? { template: at.template } : {}), picked: asked });
  return { row, started: true, line: `${f.item.key} runs on ${at.title}` };
}
