/**
 * The go an item's page leads with (VAN-3211): the start that holds it,
 * its own or one on an item above it. It says who started it, when, from
 * where, and in what words, whose move it is now, and, when nothing can
 * start it, why and how its person mends it (go-reach.ts).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { goReach, type Unreached } from '../tracking/go-reach.ts';
import { atWork, goesHolding, type Go, type GoMove } from '../tracking/go.ts';
import { backOf, wakingOf } from '../tracking/waking.ts';
import { backSays, backWhen } from './item-back.ts';
import { inHand } from '../sprout/chat-step.ts';
import { starterNames } from '../tracking/started.ts';
import { asksWho } from '../tracking/start-asks.ts';
import { itemUrl } from './work-page.ts';
import { reachOf, visibleWhere, type Found } from '../tracking/access.ts';
import { maybe } from '../db/db.ts';
import { ASIDE } from '../tracking/zoom-read.ts';

/** An item the line names, as a link. */
export interface Named {
  readonly key: string;
  readonly title: string;
  readonly url: string;
}

export interface GoLead {
  /** The person who started it: you, or their name. */
  readonly by: string;
  /** When, as an instant. */
  readonly at: string;
  /** What they said, in their words. */
  readonly words?: string;
  /** The item above it whose go holds it; none when the go is its own. */
  readonly above?: Named;
  /** The running plan that started it. */
  readonly plan?: Named;
  /** Whose move it is now, as the check keeps it; none before its first pass. */
  readonly move?: GoMove;
  /** Whose move it is, in a sentence. */
  readonly says: string;
  /** It waits for a yes from someone who may start builders here. */
  readonly asks?: true;
  /** It was started past all it waits on, so none of that holds it. */
  readonly past?: true;
  /** Its person paused it. */
  readonly paused?: true;
  /** Nothing can start it: why, and the fix. */
  readonly stuck?: Unreached;
}

const MOVE_SAYS: Readonly<Record<GoMove, (n: { readonly who: string; readonly whose: string }) => string>> = {
  person: (n) => `It waits on ${n.who}, for a step only ${n.who === 'you' ? 'you' : 'they'} can do.`,
  machine: (n) => `It runs on ${n.whose} machine.`,
  run: () => 'An agent works it.',
  proof: () => 'It is built. It finishes on its own once the hub sees it released.',
  held: () => 'It waits for room under a limit. The hub starts it once the limit lets go.',
};

/** SQL: a Start's conversation on the item (aliased `i`) has a turn, or a message that begins one. */
const TURNS = `exists (select 1 from sprout_conversations tc where tc.org_id = i.org_id and tc.item_id = i.id and tc.works = 'start' and ${inHand('tc')}
  and (tc.state = 'working' or exists (select 1 from sprout_queue tq where tq.conversation_id = tc.id and tq.state in ('queued', 'taken'))))`;

/** The go the page leads with, or none for an item nobody started. */
export async function goLeadOf(ctx: AppContext, p: Principal, f: Found): Promise<GoLead | undefined> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const row = (
    await ctx.dbRead.query<{ id: string; key: string; title: string; slug: string; seen: boolean; busy: boolean; go: Go; plan: { key: string; title: string; slug: string } | null }>(
      `select g.id, g.key, g.title, w.slug, g.go, exists (select 1 from items i where i.id = g.id and ${vis.sql}) as seen, (select ${atWork('i')} or ${TURNS} from items i where i.id = $2) as busy,
              (select jsonb_build_object('key', i.key, 'title', i.title, 'slug', pw.slug) from items i join workspaces pw on pw.id = i.workspace_id where i.id = g.go ->> 'plan' and ${vis.sql}) as plan
         from items g join workspaces w on w.id = g.workspace_id
        where g.org_id = $1 and g.id in ${goesHolding('$2')}
        order by g.id = $2 desc limit 1`,
      [p.orgId, f.item.id, ...vis.params],
    )
  )[0];
  if (!row) return undefined;
  const go = row.go;
  // An agent on its way back to it is its move too, before the check hears of it.
  const back = row.busy ? undefined : await backOf(ctx, f.item, p.userId);
  const busy = row.busy || !!back?.soon || !!(await wakingOf(ctx, f.item));
  const you = go.by === p.userId;
  const name = you ? undefined : (await starterNames(ctx, p.orgId)).get(go.by);
  const n = you || !name ? { who: you ? 'you' : 'the person who started it', whose: you ? 'your' : 'their' } : { who: name, whose: `${name}'s` };
  // A builder at it now is its move, whatever the check last kept.
  const move = busy ? 'run' : go.move;
  const paused = go.paused && !busy;
  const asks = go.held === 'right' && !paused && !busy;
  // A start that waits for a yes goes on in the name of whoever says it, so what this person can reach stops nothing.
  const stuck = busy || asks || go.move === 'proof' ? undefined : await goReach(ctx.dbRead, { orgId: p.orgId, scope: f.item.scope, go }, n);
  const says = paused ? `${you ? 'You' : n.who.replace(/^./, (x) => x.toUpperCase())} paused it. It starts again only when started again.` : stuck ? stuck.why : asks ? `It waits for a yes from ${await asksWho({ db: ctx.dbRead }, f.item.workspaceId)}, who may start builders here.` : back ? `${backSays(back)} ${backWhen(back)}` : move ? MOVE_SAYS[move](n) : 'It is about to start.';
  const above = row.id === f.item.id || !row.seen ? undefined : { key: row.key, title: row.title, url: itemUrl(row.slug, row.key) };
  const plan = row.plan ? { key: row.plan.key, title: row.plan.title, url: itemUrl(row.plan.slug, row.plan.key) } : undefined;
  return {
    by: you ? 'you' : (name ?? 'someone'),
    at: go.at,
    ...(go.words ? { words: go.words } : {}),
    ...(above ? { above } : {}),
    ...(plan ? { plan } : {}),
    ...(move ? { move } : {}),
    says,
    ...(asks ? { asks: true as const } : {}),
    ...(go.past ? { past: true as const } : {}),
    ...(paused ? { paused: true as const } : {}),
    ...(stuck ? { stuck } : {}),
  };
}

/** The plan an item is in that nobody has run, when the reader may see it: starting that plan is what puts the item in line. */
export async function draftPlanOf(ctx: AppContext, p: Principal, f: Found): Promise<Named | undefined> {
  if (!f.item.plan) return undefined;
  const vis = visibleWhere(await reachOf(ctx, p), 2);
  const row = await maybe<{ key: string; title: string; slug: string }>(
    ctx.dbRead,
    `select i.key, i.title, w.slug from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where i.id = $1 and i.class = 'not-started' and not ${ASIDE} and ${vis.sql}`,
    [f.item.plan.id, ...vis.params],
  );
  return row ? { key: row.key, title: row.title, url: itemUrl(row.slug, row.key) } : undefined;
}
