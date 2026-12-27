/**
 * The go an item's page leads with (VAN-3211): the start that holds it,
 * its own or one on an item above it. It says who started it, when, from
 * where, and in what words, whose move it is now, and, when nothing can
 * start it, why and how its person mends it (go-reach.ts).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { goReach, type Unreached } from '../tracking/go-reach.ts';
import { goesHolding, type Go, type GoMove } from '../tracking/go.ts';
import { people } from '../tracking/read.ts';
import { itemUrl } from './work-page.ts';
import type { Found } from '../tracking/access.ts';

/** An item the line names, as a link. */
interface Named {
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

/** The go the page leads with, or none for an item nobody started. */
export async function goLeadOf(ctx: AppContext, p: Principal, f: Found): Promise<GoLead | undefined> {
  const row = (
    await ctx.dbRead.query<{ id: string; key: string; title: string; slug: string; go: Go; plan: { key: string; title: string; slug: string } | null }>(
      `select g.id, g.key, g.title, w.slug, g.go,
              (select jsonb_build_object('key', pl.key, 'title', pl.title, 'slug', pw.slug) from items pl join workspaces pw on pw.id = pl.workspace_id where pl.id = g.go ->> 'plan') as plan
         from items g join workspaces w on w.id = g.workspace_id
        where g.org_id = $1 and g.id in ${goesHolding('$2')}
        order by g.id = $2 desc limit 1`,
      [p.orgId, f.item.id],
    )
  )[0];
  if (!row) return undefined;
  const go = row.go;
  const you = go.by === p.userId;
  const name = you ? undefined : (await people(ctx, [go.by])).get(go.by);
  const n = you || !name ? { who: you ? 'you' : 'the person who started it', whose: you ? 'your' : 'their' } : { who: name, whose: `${name}'s` };
  const stuck = go.move === 'proof' ? undefined : await goReach(ctx.dbRead, { orgId: p.orgId, scope: f.item.scope, go }, n);
  const says = go.paused ? `${you ? 'You' : n.who.replace(/^./, (x) => x.toUpperCase())} paused it. It starts again only when started again.` : stuck ? stuck.why : go.move ? MOVE_SAYS[go.move](n) : 'It is about to start.';
  const above = row.id === f.item.id ? undefined : { key: row.key, title: row.title, url: itemUrl(row.slug, row.key) };
  const plan = row.plan ? { key: row.plan.key, title: row.plan.title, url: itemUrl(row.plan.slug, row.plan.key) } : undefined;
  return {
    by: you ? 'you' : (name ?? 'someone'),
    at: go.at,
    ...(go.words ? { words: go.words } : {}),
    ...(above ? { above } : {}),
    ...(plan ? { plan } : {}),
    ...(go.move ? { move: go.move } : {}),
    says,
    ...(go.paused ? { paused: true as const } : {}),
    ...(stuck ? { stuck } : {}),
  };
}
