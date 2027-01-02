/**
 * Where one piece of work sits, as its card draws it: the rest of its epic
 * and the other work on each feature it names, one small square for each
 * item, and what comes before and after it while either is open. Only what
 * the reader may open is named; a part of its epic in an area they are not
 * cleared for shows by its state alone, and any other is a count.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import type { Card } from '../tracking/read.ts';
import type { ItemState } from '../tracking/state.ts';
import type { Related } from '../tracking/related.ts';
import { FEATURE_STATUS_WORDS, featureDoors, lastPart, type FeatureDoors, type Sited } from '../catalog/features.ts';
import { shippedFeatureKey, shippedFeatures } from '../guide/shipped.ts';
import { itemLink } from '../text/links.ts';
import { featuresIn } from '../tracking/feature-keys.ts';

/** Where a square stands, in the three states a reader tells apart at a glance. */
export type SquareAt = 'shipped' | 'working' | 'later';

/** One item as a square; one with no title is work the reader may not open. */
export interface Square {
  readonly at: SquareAt;
  readonly title?: string;
  readonly url?: string;
}

/** The work around one item on one line: what shipped, oldest first, then what has not, work under way first. */
export interface Around {
  readonly shipped: readonly Square[];
  readonly rest: readonly Square[];
  readonly count: Readonly<Record<SquareAt, number>>;
}

export interface FeatureRow extends Around {
  readonly key: string;
  readonly title: string;
  /** Its page in the catalog. */
  readonly href?: string;
  /** The product it is a part of, by name. */
  readonly product?: string;
  /** Where it stands in the product: Released, Planned. */
  readonly status?: string;
  /** Where a person uses it. */
  readonly open?: string;
  readonly guide?: string;
}

/** One thing the item waits on, or one that waits on it. */
export interface Neighbour extends Square {
  readonly title: string;
  /** Its next move is the reader's. */
  readonly yours?: true;
  /** Where its builder is, as far as the item that waits on it knows: at it now, or gone with nobody in its place. */
  readonly is?: 'now' | 'stopped';
}

/** Where the item itself stands: as any square, or begun and waiting on other work. */
export type HereAt = SquareAt | 'waiting';

export interface Crossing {
  readonly at: HereAt;
  /** What the item is, inside a sentence: "feature", "bug". */
  readonly word: string;
  /** What it is a part of, and the other parts of that: an epic, or a part of one that has parts of its own. */
  readonly parent?: Around & { /** What that is, inside a sentence: "epic", "feature". */ readonly word: string; /** Its parts the reader may not see. */ readonly hidden: number };
  readonly features: readonly FeatureRow[];
  /** While something before or after it is open: each open one, and how many it waited on are over. */
  readonly waits?: { readonly before: readonly Neighbour[]; readonly over: number; readonly after: readonly Neighbour[] };
}

/** The most squares one side of a line draws; its count says the rest. */
const DRAWN = 240;

type Cls = ItemState['class'];
const AT: Readonly<Record<Cls, SquareAt | undefined>> = { done: 'shipped', 'in-progress': 'working', 'not-started': 'later', parked: undefined };

/** One line of squares from items in the order they finished; dropped work is no part of it. */
export function around(rows: readonly { readonly cls: Cls; readonly title?: string; readonly url?: string }[]): Around {
  const of = (at: SquareAt): Square[] => rows.flatMap((r) => (AT[r.cls] === at ? [{ at, ...(r.title ? { title: r.title } : {}), ...(r.url ? { url: r.url } : {}) }] : []));
  const [shipped, working, later] = [of('shipped'), of('working'), of('later')];
  return { shipped: shipped.slice(-DRAWN), rest: [...working, ...later].slice(0, DRAWN), count: { shipped: shipped.length, working: working.length, later: later.length } };
}

interface OnFeature {
  readonly title: string;
  readonly cls: Cls;
  readonly url: string;
  readonly features: readonly string[];
}

/** Every item the reader may open that names one of these features, in the order each finished, but the one they stand on. */
async function onFeatures(ctx: AppContext, p: Principal, keys: readonly string[], but: string): Promise<OnFeature[]> {
  const seen = visibleWhere(await reachOf(ctx, p), 4);
  const rows = await ctx.dbRead.query<{ key: string; title: string; class: Cls; slug: string; feature: string }>(
    `select i.key, i.title, i.class, w.slug, i.labels ->> 'feature' as feature
       from items i join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.labels ? 'feature' and ${featuresIn('i.labels')} && $2::text[] and i.key <> $3 and i.class <> 'parked' and ${seen.sql}
      order by i.state_since, i.key`,
    [p.orgId, [...keys], but, ...seen.params],
  );
  return rows.map((r) => ({ title: r.title, cls: r.class, url: itemLink(ctx, r.slug, r.key), features: r.feature.split(',').map((x) => x.trim()) }));
}

/** The first page of one of this hub's own features that opens with no more than the item's own space filled in. */
function pageOf(key: string, space: string): string | undefined {
  const f = shippedFeatures().features.find((x) => shippedFeatureKey(x.id) === key);
  return f?.surfaces?.pages?.map((x) => x.replace(':workspace', encodeURIComponent(space))).find((x) => x.startsWith('/') && !/[:*{]/.test(x));
}

const over = (c: Cls | undefined): boolean => c === 'done' || c === 'parked';

/** What is open before it and after it; nothing once both sides are over. */
export function waitsOf(links: Related['links'], yours: ReadonlySet<string> = new Set(), back?: Card['back']): Crossing['waits'] {
  const targets = (label: string) => links.find((g) => g.label === label)?.targets ?? [];
  const open = (label: string): Neighbour[] =>
    targets(label).flatMap((t) => {
      const at = t.state ? AT[t.state.cls] : 'later';
      return at && at !== 'shipped' ? [{ at, title: t.title ?? t.text, ...(t.url ? { url: t.url } : {}), ...(t.yours || yours.has(t.text) ? { yours: true as const } : {}), ...(back?.now?.includes(t.text) ? { is: 'now' as const } : back?.stopped?.includes(t.text) ? { is: 'stopped' as const } : {}) }] : [];
    });
  const [before, after] = [open('Waits on'), open('Frees')];
  if (!before.length && !after.length) return undefined;
  return { before, over: targets('Waits on').filter((t) => over(t.state?.cls)).length, after };
}

/** What the parent's read already holds of its parts (item-parent.ts). */
export type ParentParts = Pick<Related, 'parts' | 'partsSealed' | 'partsHidden'>;

/** Whether its page is the page of one piece of work: it has no parts, and it is no goal, proposal, or insight. */
export const oneWork = (c: Card, insight: boolean): boolean => !insight && !c.goal && !c.proposal && !c.related.partsTotal && !c.related.partsSealed.length && !c.related.partsHidden;

/** The work on each feature it names, with that feature's doors: read beside the page's other reads. */
export async function featureRows(ctx: AppContext, p: Principal, c: Card): Promise<readonly FeatureRow[]> {
  const sited: Sited | undefined = c.sited;
  if (!sited?.features.length || c.class === 'parked') return [];
  const keys = sited.features.map((f) => f.key);
  const [items, doors] = await Promise.all([onFeatures(ctx, p, keys, c.key), featureDoors(ctx, p, keys)]);
  return sited.features.map((f) => {
    const d: FeatureDoors = doors.get(f.key) ?? {};
    const open = pageOf(f.key, c.related.workspace);
    return {
      key: f.key,
      title: f.title || lastPart(f.key),
      ...(f.href ? { href: f.href } : {}),
      ...(d.product ? { product: d.product } : {}),
      ...(f.status ? { status: FEATURE_STATUS_WORDS[f.status] } : {}),
      ...(open ? { open } : {}),
      ...(d.guide ? { guide: d.guide } : {}),
      ...around(items.filter((i) => i.features.includes(f.key))),
    };
  });
}

/** Where it sits, laid out for its card. Work set aside has no place among what ships, so it says none. */
export function crossingOf(c: Card, word: string, read: { readonly features: readonly FeatureRow[]; readonly parent?: { readonly word: string; readonly around: ParentParts } | undefined; readonly yours?: ReadonlySet<string> }): Crossing {
  const at = AT[c.class];
  const said = word.toLowerCase();
  if (!at) return { at: 'later', word: said, features: [] };
  const e = read.parent?.around;
  const waits = waitsOf(c.related.links, read.yours, c.back);
  return {
    at: at === 'working' && c.back && !c.back.soon ? 'waiting' : at,
    word: said,
    ...(e
      ? {
          parent: {
            word: read.parent!.word.toLowerCase(),
            ...around([...e.parts.filter((x) => x.key !== c.key).sort((a, b) => a.since.localeCompare(b.since)).map((x) => ({ cls: x.class, title: x.title, url: x.url })), ...e.partsSealed.map((x) => ({ cls: x.class }))]),
            hidden: e.partsHidden,
          },
        }
      : {}),
    features: read.features,
    ...(waits ? { waits } : {}),
  };
}
