/**
 * The work behind an item, in one cell a list shows beside it: the pieces
 * its proof names and the work that came from it (VAN-3155), each read as
 * its stage (VAN-3211): in the backlog, in a plan, building, or shipped; a
 * ticket in another tracker in that tracker's words. A request that waits
 * on its work has no status of its own, and reads this stage: the least
 * far along of its pieces. With no piece, its commits stand for it:
 * building until a release carries them. A piece of the hub the reader may
 * not see is left out.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { runPage } from '../catalog/run-page.ts';
import { reachOf, visibleWhere } from './access.ts';
import type { ItemState, LinkRel } from './state.ts';
import { readProof } from './worked.ts';

type Cls = ItemState['class'];

/** Where a piece of work stands on its way to shipped (VAN-3211), and dropped off it. */
export type WorkStage = 'backlog' | 'planned' | 'building' | 'shipped' | 'dropped';

/** Each stage in words, in the order work passes them. */
export const STAGE_WORDS: Readonly<Record<WorkStage, string>> = { backlog: 'Backlog', planned: 'In a plan', building: 'Building', shipped: 'Shipped', dropped: 'Dropped' };
/** The stages work passes on its way to shipped, in order. */
export const WORK_STAGES: readonly WorkStage[] = ['backlog', 'planned', 'building', 'shipped'];
const ORDER = WORK_STAGES;

/** A piece's stage from its class, and whether it is in a plan. */
export const stageOf = (cls: Cls, planned: boolean): WorkStage => (cls === 'done' ? 'shipped' : cls === 'in-progress' ? 'building' : cls === 'parked' ? 'dropped' : planned ? 'planned' : 'backlog');

/** Where several pieces stand together: the least far along of those still live, a dropped piece deciding nothing while another lives. */
export const leastOf = (stages: readonly WorkStage[]): WorkStage => stages.filter((x) => x !== 'dropped').sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0] ?? 'dropped';

export interface WorkBehind {
  /** Where the work stands, as one class. */
  readonly cls: Cls;
  /** Where it stands on its way to shipped: what a request that waits on it reads as its status. None for an action's run, which leaves the request's own word standing (VAN-3163). */
  readonly stage?: WorkStage;
  /** The piece it names first: an item's key, or a ticket's. */
  readonly key?: string;
  /** That ticket's page in its tracker. */
  readonly href?: string;
  /** Its state in words, and how many more pieces there are. */
  readonly text: string;
  /** Every piece, for its hover. */
  readonly title: string;
}

/** Where several pieces stand together: a dropped piece decides nothing while another lives. */
export function standing(classes: readonly Cls[]): Cls {
  const live = classes.filter((c) => c !== 'parked');
  if (!live.length) return 'parked';
  if (live.every((c) => c === 'done')) return 'done';
  if (live.every((c) => c === 'not-started')) return 'not-started';
  return 'in-progress';
}

/** The work behind each item, by key; an item with none named is absent. */
export async function workBehind(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<Map<string, WorkBehind>> {
  const out = new Map<string, WorkBehind>();
  if (!keys.length) return out;
  const items = await ctx.dbRead.query<{ id: string; key: string; links: { rel: LinkRel; target: string }[] }>(
    `select i.id, i.key, coalesce((select jsonb_agg(jsonb_build_object('rel', l.rel, 'target', l.target)) from item_links l where l.item_id = i.id), '[]'::jsonb) as links from items i where i.org_id = $1 and i.key = any($2::text[])`,
    [p.orgId, [...keys]],
  );
  const proofs = await Promise.all(items.map(async (i) => [i.key, await readProof(ctx.dbRead, i, true)] as const));
  const named = [...new Set(proofs.flatMap(([, pr]) => pr.items.filter((x) => !x.ticket).map((x) => x.key)))];
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  // Each piece the reader may see, and whether it is in a plan.
  const seen = new Map(named.length ? (await ctx.dbRead.query<{ key: string; planned: boolean }>(`select i.key, i.plan_id is not null as planned from items i where i.org_id = $1 and i.key = any($2::text[]) and ${vis.sql}`, [p.orgId, named, ...vis.params])).map((r) => [r.key, r.planned] as const) : []);
  for (const [key, pr] of proofs) {
    const pieces = pr.items.filter((x) => x.ticket || seen.has(x.key));
    if (pieces.length) {
      const at = (x: (typeof pieces)[number]): WorkStage => stageOf(x.class, seen.get(x.key) === true);
      const stage = leastOf(pieces.map(at));
      const first = pieces.find((x) => at(x) === stage) ?? pieces[0]!;
      const word = (x: (typeof pieces)[number]): string => x.ticket?.status ?? STAGE_WORDS[at(x)];
      out.set(key, {
        cls: standing(pieces.map((x) => x.class)),
        stage,
        key: first.key,
        ...(first.ticket?.url ? { href: first.ticket.url } : {}),
        text: `${word(first)}${pieces.length > 1 ? `, and ${pieces.length - 1} more` : ''}`,
        title: pieces.map((x) => `${x.key}: ${word(x)}`).join('\n'),
      });
      continue;
    }
    // The run of the action that fulfils it (VAN-3163), in the run's own words.
    const runs = pr.items.flatMap((x) => (x.run ? [{ ...x.run, class: x.class }] : []));
    if (runs.length) {
      const last = runs.at(-1)!;
      const href = runPage(ctx, last);
      out.set(key, { cls: last.class, key: last.title, ...(href ? { href } : {}), text: last.says, title: runs.map((r) => `${r.title}: ${r.says}`).join('\n') });
      continue;
    }
    if (!pr.commits.length) continue;
    const released = pr.commits.filter((c) => pr.releases.some((r) => r.repository === c.repository && r.sha === c.sha)).length;
    const text = `${pr.commits.length} commit${pr.commits.length === 1 ? '' : 's'} landed${released ? `, ${released === pr.commits.length ? '' : `${released} `}released` : ''}`;
    out.set(key, { cls: released ? 'done' : 'in-progress', stage: released ? 'shipped' : 'building', text, title: text });
  }
  return out;
}
