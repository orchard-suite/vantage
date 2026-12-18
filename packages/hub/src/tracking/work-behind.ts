/**
 * The work behind an item, in one cell a list shows beside it: the pieces
 * its proof names and the work that came from it (VAN-3155), each read as
 * its own state, a ticket in another tracker in that tracker's words. With
 * no piece, its commits stand for it: under way until a release carries
 * them. A piece of the hub the reader may not see is left out.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from './access.ts';
import type { ItemState, LinkRel } from './state.ts';
import { readProof } from './worked.ts';

type Cls = ItemState['class'];

export interface WorkBehind {
  /** Where the work stands, as one class. */
  readonly cls: Cls;
  /** The piece it names first: an item's key, or a ticket's. */
  readonly key?: string;
  /** That ticket's page in its tracker. */
  readonly href?: string;
  /** Its state in words, and how many more pieces there are. */
  readonly text: string;
  /** Every piece, for its hover. */
  readonly title: string;
}

const WORDS: Readonly<Record<Cls, string>> = { 'not-started': 'Not started', 'in-progress': 'Under way', done: 'Done', parked: 'Dropped' };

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
  const seen = new Set(named.length ? (await ctx.dbRead.query<{ key: string }>(`select i.key from items i where i.org_id = $1 and i.key = any($2::text[]) and ${vis.sql}`, [p.orgId, named, ...vis.params])).map((r) => r.key) : []);
  for (const [key, pr] of proofs) {
    const pieces = pr.items.filter((x) => x.ticket || seen.has(x.key));
    if (pieces.length) {
      const first = pieces.find((x) => x.class !== 'parked') ?? pieces[0]!;
      const word = (x: (typeof pieces)[number]): string => x.ticket?.status ?? WORDS[x.class];
      out.set(key, {
        cls: standing(pieces.map((x) => x.class)),
        key: first.key,
        ...(first.ticket?.url ? { href: first.ticket.url } : {}),
        text: `${word(first)}${pieces.length > 1 ? `, and ${pieces.length - 1} more` : ''}`,
        title: pieces.map((x) => `${x.key}: ${word(x)}`).join('\n'),
      });
      continue;
    }
    if (!pr.commits.length) continue;
    const released = pr.commits.filter((c) => pr.releases.some((r) => r.repository === c.repository && r.sha === c.sha)).length;
    const text = `${pr.commits.length} commit${pr.commits.length === 1 ? '' : 's'} landed${released ? `, ${released === pr.commits.length ? '' : `${released} `}released` : ''}`;
    out.set(key, { cls: released ? 'done' : 'in-progress', text, title: text });
  }
  return out;
}
