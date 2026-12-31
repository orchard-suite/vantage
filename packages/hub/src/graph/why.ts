/**
 * Why a thing of the hub is believed, for one reader (VAN-3221): its
 * reasons with their sources, which of them are out of date, what holds it
 * up, and where its chains end. The text door and the pages draw this one
 * answer, so an agent and a person read the same reasons.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { graphUnder, withParts } from './load.ts';
import type { Line } from './lines.ts';
import type { Why } from './moved.ts';
import { asLink, namesOf, sourceName, type Named } from './names.ts';
import { endsOf, outOfDate, roadsOf, staleOf, under, type End, type Graph, type GraphLine, type Road, type Stale } from './shape.ts';
import { sourceOf } from './source.ts';

/** One reason as a reader sees it. */
export interface ShownLine {
  /** What it is, in a word: Measurement, Quote, Assumed. */
  readonly kind: string;
  readonly quote?: string;
  readonly says?: string;
  readonly by?: string;
  readonly field?: string;
  readonly read?: string;
  readonly source?: Named;
  /** Why it is out of date; absent while it holds. */
  readonly stale?: string;
  /** What its source rests on in turn. */
  readonly rests?: readonly ShownLine[];
}

/** One claim, and what holds it up. */
export interface ClaimView {
  readonly claim: Named;
  readonly lines: readonly ShownLine[];
  /** One sentence for each reason that is out of date. */
  readonly stale: readonly string[];
  /** What holds it up, in a sentence worked out from the lines. */
  readonly stands: string;
  /** Why lines count as one, where some do. */
  readonly because: readonly string[];
  /** Where its chains end, in a sentence. */
  readonly ends?: string;
}

export interface WhyView {
  readonly of: Named;
  /** The thing itself, or each part of it that has a reason of its own. */
  readonly claims: readonly ClaimView[];
  /** False when there is more than one answer holds. */
  readonly whole: boolean;
}

/** How far down one answer writes a chain out; a read of what stands there goes on. */
const SHOWN_DEEP = 4;
/** The most reasons one answer writes. */
const SHOWN_MAX = 80;

const KIND_WORDS: Readonly<Record<string, string>> = { proof: 'Proof', measurement: 'Measurement', observation: 'Observation', test: 'Test', quote: 'Quote', inference: 'Inference' };
const LEAF_WORDS: Readonly<Record<string, string>> = { axiom: 'Axiom', observation: 'Anyone could see it', assumption: 'Assumed' };
const MOVED_WORDS: Readonly<Record<Why, string>> = {
  gone: 'is not there any more',
  changed: 'says something else since this was judged',
  out: 'is no longer in force',
  quote: 'no longer says the words quoted from it',
  code: 'changed since the commit this was read at',
};

/** What a line is, as a thing in a sentence. */
const KIND_NOUNS: Readonly<Record<string, string>> = { proof: 'a proof', measurement: 'a measurement', observation: 'an observation', test: 'a test', quote: 'a quote', inference: 'an inference' };
const LEAF_NOUNS: Readonly<Record<string, string>> = { axiom: 'an axiom', observation: 'something anyone could see', assumption: 'an assumption' };
const nounOf = (l: Line): string => (l.slot === 'said' ? "its decision makers' word" : l.slot === 'pin' ? 'what it was approved on' : l.leaf ? (LEAF_NOUNS[l.leaf] ?? l.leaf) : (KIND_NOUNS[l.kind ?? ''] ?? 'a reason'));

export const kindWords = (l: Line): string => (l.slot === 'said' ? 'Decided' : l.slot === 'pin' ? 'Approved on' : l.leaf ? (LEAF_WORDS[l.leaf] ?? l.leaf) : (KIND_WORDS[l.kind ?? ''] ?? 'Reason'));

/** A claim's name is a sentence of its own, so one inside another stands in quotes with no full stop. */
const nameText = (n: Named): string => (n.key ? `${n.key} (${n.name})` : /[.!?]$/.test(n.name) ? `“${n.name.replace(/\.$/, '')}”` : n.name);
/** How a sentence names something: words for a page, a ready link for an agent. */
export type Say = (n: Named) => string;
export const plain: Say = nameText;
export const linked: Say = asLink;

/** Why a line is out of date, in words: its own source moved, or something further down did. */
export function staleWords(l: GraphLine, stale: ReadonlyMap<string, Stale>, names: ReadonlyMap<string, Named>, say: Say): string | undefined {
  const source = sourceName(l, names);
  const own = source ? say(source) : 'its source';
  if (l.why) return `${own} ${MOVED_WORDS[l.why]}`;
  const below = under(l) ? stale.get(under(l)!) : undefined;
  if (!below) return undefined;
  const deep = sourceName(below.line, names);
  return `${own} rests on a reason that is out of date: ${deep ? say(deep) : 'its source'} ${MOVED_WORDS[below.line.why!]}`;
}

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
export const count = (n: number, one: string, many = `${one}s`): string => `${NUMBERS[n] ?? n} ${n === 1 ? one : many}`;
const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const listed = (xs: readonly string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

const END_WORDS: Readonly<Record<End, readonly [string, string]>> = {
  axiom: ['axiom', 'axioms'],
  observation: ['thing anyone could see', 'things anyone could see'],
  assumption: ['assumption', 'assumptions'],
  said: ["decision maker's word", "decision makers' words"],
  words: ["reason in its writer's own words", "reasons in their writer's own words"],
  web: ['web page', 'web pages'],
  code: ['place in code', 'places in code'],
  entity: ['watched thing', 'watched things'],
  standard: ['standard', 'standards'],
  bare: ['page of the hub that gives no reason of its own', 'pages of the hub that give no reason of their own'],
};

/** What two lines share, in words. */
function sharedWords(road: Road, names: ReadonlyMap<string, Named>, say: Say): string {
  const [kind, ...rest] = road.shared!.split(':');
  const id = rest.join(':');
  if (kind === 'by') return `the author ${road.lines.find((l) => l.by_who?.toLowerCase() === id)?.by_who ?? id}`;
  if (kind === 'own') return "their writer's own word";
  if (kind === 'said') return 'the word of who decided';
  if (kind === 'hub') return say(names.get(id) ?? { name: 'something you cannot open' });
  return id;
}

/** What holds a claim up, said from its lines. */
export function standing(g: Graph, lines: readonly GraphLine[], stale: ReadonlyMap<string, Stale>, names: ReadonlyMap<string, Named>, say: Say): Pick<ClaimView, 'stands' | 'because' | 'ends'> {
  if (!lines.length) return { stands: 'It says nothing it rests on.', because: [] };
  const good = lines.filter((l) => !outOfDate(l, stale));
  const lost = lines.length - good.length;
  const roads = roadsOf(g, good);
  const each = roads.map((r) => {
    const kinds = [...new Set(r.lines.map(nounOf))];
    const fields = [...new Set(r.lines.flatMap((l) => (l.field ? [l.field] : [])))];
    return `${listed(kinds)}${fields.length ? ` (${fields.join(', ')})` : ''}`;
  });
  const tail = lost ? ` ${upper(count(lost, 'reason is', 'reasons are'))} out of date and not counted.` : '';
  const stands =
    roads.length === 0
      ? good.length ? 'Its reasons only lead back to it, so nothing holds it up.' : 'No reason it gives still holds as it was judged.'
      : roads.length === 1
        ? `It stands on one reason: ${each[0]}.`
        : `It stands on ${count(roads.length, 'independent reason')}, which share no source and no author: ${each.join('; ')}.`;
  const because = roads.filter((r) => r.shared).map((r) => `${upper(count(r.lines.length, 'reason'))} count as one, because they share ${sharedWords(r, names, say)}.`);
  const ends = [...endsOf(g, good)].map(([e, n]) => count(n, ...END_WORDS[e]));
  return { stands: `${stands}${tail}`, because, ...(ends.length ? { ends: `Followed all the way down, it rests on ${listed(ends)}.` } : {}) };
}

/** What a caller names, by its id: a thing of the hub they may open, or a web page. Words for one that is hidden are the words for one that is not there. */
export async function subjectOf(ctx: AppContext, p: Principal, of: string): Promise<{ id: string; named: Named }> {
  const nothing = (): HttpError => new HttpError(404, `${of || 'that'} names nothing you can open; give the address of a record, an item, a document, or a part of one: why/SHOP-2001, why/shop/map#orders-api, why/shop/salt#claims.low-salt`);
  const clash = /^conflicts\/(\d+)$/.exec(of);
  if (clash) {
    const [c] = await ctx.dbRead.query<{ why: string }>('select why from standard_conflicts where org_id = $1 and number = $2', [p.orgId, Number(clash[1])]);
    if (!c) throw nothing();
    return { id: `conflict:${clash[1]}`, named: { name: `conflicts/${clash[1]}`, address: of, url: `${ctx.config.PUBLIC_URL}/conflicts/${clash[1]}` } };
  }
  const source = of ? await sourceOf(ctx.db, p.orgId, of, { workspaceId: null }) : undefined;
  if (!source?.source) throw nothing();
  if (source.source_kind === 'web') return { id: source.source, named: { name: source.source, url: source.source } };
  const named = (await namesOf(ctx, p, [source.source])).get(source.source);
  if (!named) throw nothing();
  return { id: source.source, named };
}

/** The ids whose names an answer over these claims says. */
export const namedIn = (g: Graph, claims: Iterable<string>): Set<string> => new Set([...claims, ...[...g.lines.values()].flat().flatMap((l) => (under(l) ? [under(l)!] : []))]);

export async function whyOf(ctx: AppContext, p: Principal, of: string, say: Say): Promise<WhyView> {
  const { id, named } = await subjectOf(ctx, p, of);
  const ids = await withParts(ctx, p.orgId, [id]);
  return viewOf(ctx, p, { id, named }, ids, await graphUnder(ctx, p.orgId, ids), say);
}

/** What one thing its reader has open rests on, for its own page: one read when it says nothing, and undefined. */
export async function whyOpen(ctx: AppContext, p: Principal, on: { readonly id: string; readonly named: Named }, say: Say): Promise<ClaimView | undefined> {
  const g = await graphUnder(ctx, p.orgId, [on.id]);
  return g.lines.has(on.id) ? (await viewOf(ctx, p, on, [on.id], g, say)).claims[0] : undefined;
}

async function viewOf(ctx: AppContext, p: Principal, { id, named }: { readonly id: string; readonly named: Named }, ids: readonly string[], g: Graph, say: Say): Promise<WhyView> {
  const others = namedIn(g, ids);
  others.delete(id);
  const names = new Map([...(await namesOf(ctx, p, others)), [id, named] as const]);
  const stale = staleOf(g);
  let left = SHOWN_MAX;
  let cut = false;
  /** A chain is written out once: where it comes up again, its source's name is enough. */
  const written = new Set<string>();
  const show = (claim: string, deep: number): ShownLine[] => {
    written.add(claim);
    const out: ShownLine[] = [];
    for (const l of g.lines.get(claim) ?? []) {
      if (left-- <= 0) {
        cut = true;
        break;
      }
      const source = sourceName(l, names);
      const moved = staleWords(l, stale, names, say);
      const next = under(l);
      // What a source the reader may not open rests on is as hidden as the source.
      const rests = next && names.has(next) && deep < SHOWN_DEEP && !written.has(next) ? show(next, deep + 1) : [];
      out.push({
        kind: kindWords(l),
        ...(l.quote ? { quote: l.quote } : {}),
        ...(l.slot === 'said' ? { says: 'Its decision makers said so.' } : l.slot === 'tick' ? { says: [l.about, l.says].filter(Boolean).join(': ') } : l.says ? { says: l.slot === 'inherits' ? `It ${l.says} this line.` : l.says } : {}),
        ...(l.by_who ? { by: l.by_who } : {}),
        ...(l.field ? { field: l.field } : {}),
        ...(l.read_on ? { read: l.read_on } : {}),
        ...(source ? { source } : {}),
        ...(moved ? { stale: moved } : {}),
        ...(rests.length ? { rests } : {}),
      });
    }
    return out;
  };
  const claims = ids.filter((x) => names.has(x) && (x === id ? g.lines.has(x) || ids.length === 1 : g.lines.has(x))).flatMap((x): ClaimView[] => {
    if (left <= 0) return (cut = true), [];
    const own = g.lines.get(x) ?? [];
    return [{ claim: names.get(x)!, stale: own.flatMap((l) => staleWords(l, stale, names, say) ?? []), ...standing(g, own, stale, names, say), lines: show(x, 0) }];
  });
  return { of: named, claims, whole: g.whole && !cut };
}
