/**
 * The graph as text, for the agents' door (VAN-3221): `why/<address>` for
 * what a thing rests on, `breaks/<address>` for what falls if it is false,
 * and `stale` for every claim whose reason moved. The answers name each
 * thing by its link and its address, so the next read follows from them.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { badRequest, HttpError } from '../http.ts';
import { claimsOver, graphUnder, LINES_MAX, withParts } from './load.ts';
import { asLink, namesOf, type Named } from './names.ts';
import { breaksWith, outOfDate, staleOf, type Fate } from './shape.ts';
import { count, linked, namedIn, staleWords, subjectOf, whyOf, type ClaimView, type Say, type ShownLine } from './why.ts';

const GUIDE = 'guide#claims-and-what-they-rest-on';

export interface GraphThing {
  readonly address: string;
  readonly version: string;
  readonly text: string;
  readonly link?: string;
}

const thing = (address: string, lines: readonly string[], link?: string): GraphThing => ({ address, version: String(Date.now()), text: `${lines.join('\n').trimEnd()}\n`, ...(link ? { link } : {}) });

function lineText(l: ShownLine, deep: number): string[] {
  const facts = [l.by, l.field, l.read ? `read ${l.read}` : undefined].filter(Boolean).join(', ');
  const where = l.source ? `${asLink(l.source)}${l.source.address && l.source.address !== l.source.key ? ` \`${l.source.address}\`` : ''}` : '';
  const words = [l.quote ? `"${l.quote}"` : '', l.says ?? ''].filter(Boolean).join(' ');
  return [`${'  '.repeat(deep)}- **${l.kind}**${facts ? ` (${facts})` : ''}: ${words ? `${words}${where ? ` (from ${where})` : ''}` : where || 'no words'}${l.stale ? ` **Out of date:** ${l.stale}.` : ''}`, ...(l.rests ?? []).flatMap((x) => lineText(x, deep + 1))];
}

const claimText = (c: ClaimView): string[] => [...(c.stale.length ? [`**Out of date.** ${c.stale.map((s) => `${s}.`).join(' ')}`, ''] : []), [c.stands, ...c.because, c.ends ?? ''].filter(Boolean).join(' '), '', ...c.lines.flatMap((l) => lineText(l, 0)), ''];

/** What a thing rests on, and whether it still does. */
export async function whyThing(ctx: AppContext, p: Principal, of: string): Promise<GraphThing> {
  const w = await whyOf(ctx, p, of, linked);
  const one = w.claims.length === 1 && w.claims[0]!.claim.address === w.of.address;
  return thing(
    `why/${of}`,
    [
      `# Why ${asLink(w.of)}`,
      '',
      ...(w.claims.length === 0 ? [`Nothing in it says what it rests on. A box, a page, or a section says so under evidence:, a claim under rests_on:, a record under rests_on: (${GUIDE}).`] : []),
      ...(one ? claimText(w.claims[0]!) : w.claims.flatMap((c) => [`## ${asLink(c.claim)}${c.claim.address && c.claim.address !== c.claim.key ? ` \`${c.claim.address}\`` : ''}`, '', ...claimText(c)])),
      ...(w.whole ? [] : ['More rests here than one answer holds: read why/<address> of a part or a source above.', '']),
      `What falls if it is false: breaks/${of}`,
    ],
    w.of.url,
  );
}

/** One claim that breaks, for a reader who may open it. */
export interface Broken {
  readonly claim: Named;
  readonly fate: Fate['fate'];
  /** What it loses and what is left, in a sentence. */
  readonly says: string;
}

export interface BreaksView {
  readonly of: Named;
  readonly broken: readonly Broken[];
  /** Claims that break and that the reader may not open. */
  readonly hidden: number;
  readonly whole: boolean;
}

/** What breaks if a thing is false: the claims that fall with it, those with other reasons left, and the approvals to look at again. */
export async function breaksOf(ctx: AppContext, p: Principal, of: string): Promise<BreaksView> {
  const { id, named } = await subjectOf(ctx, p, of);
  const wrong = new Set(await withParts(ctx, p.orgId, [id]));
  const over = (await claimsOver(ctx, p.orgId, [...wrong])).filter((x) => !wrong.has(x));
  const g = await graphUnder(ctx, p.orgId, over);
  const fates = breaksWith(g, wrong, over);
  const names = await namesOf(ctx, p, fates.map((f) => f.claim));
  const says = (f: Fate): string => {
    const all = g.lines.get(f.claim)!.length;
    if (f.fate === 'falls') return `${all === 1 ? 'its one reason is' : all === 2 ? 'both its reasons are' : `all ${count(all, 'reason')} are`} gone`;
    if (f.fate === 'asks') return 'its approval rests on it, so its owner looks again';
    return `loses ${count(f.lost.length, 'reason')} of ${count(all, 'reason').replace(/ reasons?$/, '')}, and ${f.left ? `still stands on ${count(f.left, 'independent reason')}` : 'what is left only leads back to it'}`;
  };
  const broken = fates.flatMap((f): Broken[] => (names.has(f.claim) ? [{ claim: names.get(f.claim)!, fate: f.fate, says: says(f) }] : []));
  return { of: named, broken, hidden: fates.length - broken.length, whole: g.whole && over.length < LINES_MAX };
}

export const FATES: readonly [Fate['fate'], string][] = [
  ['falls', 'Falls with it'],
  ['weaker', 'Weaker, and still held up'],
  ['asks', 'Its owner looks again'],
];
/** The most claims one answer lists under each heading. */
const LISTED = 40;

export async function breaksThing(ctx: AppContext, p: Principal, of: string): Promise<GraphThing> {
  const b = await breaksOf(ctx, p, of);
  return thing(
    `breaks/${of}`,
    [
      `# What breaks if ${asLink(b.of)} is false`,
      '',
      ...(b.broken.length || b.hidden ? [] : ['Nothing rests on it.', '']),
      ...FATES.flatMap(([fate, title]) => {
        const mine = b.broken.filter((x) => x.fate === fate);
        return mine.length ? [`## ${title}`, '', ...mine.slice(0, LISTED).map((x) => `- ${asLink(x.claim)}: ${x.says}.`), ...(mine.length > LISTED ? [`- and ${mine.length - LISTED} more; breaks/<address> of one above follows its own`] : []), ''] : [];
      }),
      ...(b.hidden ? [`${count(b.hidden, 'more claim')[0]!.toUpperCase()}${count(b.hidden, 'more claim').slice(1)} that you cannot open ${b.hidden === 1 ? 'rests' : 'rest'} on it.`, ''] : []),
      ...(b.whole ? [] : ['More rests on it than one read weighs, so this is not all of it.', '']),
      `What it rests on itself: why/${of}`,
    ],
    b.of.url,
  );
}

/** One claim out of date, for a reader who may open it. */
export interface StaleClaim {
  readonly claim: Named;
  readonly space: string;
  /** One sentence for each reason that moved. */
  readonly why: readonly string[];
  /** A reason of its own moved, not one further down. */
  readonly own: boolean;
}

/** Every claim out of date in the spaces a reader opens, or in one; those with a reason of their own that moved come first. */
export async function staleClaims(ctx: AppContext, p: Principal, space: string | undefined, say: Say): Promise<{ readonly claims: readonly StaleClaim[]; readonly whole: boolean }> {
  const spaces = (await accessibleWorkspaces(ctx.dbRead, p)).filter((w) => space === undefined || w.slug === space);
  if (space !== undefined && !spaces.length) throw new HttpError(404, `no space ${space}; stale lists every space you open`);
  const held = await ctx.dbRead.query<{ claim: string; space: string }>(
    `select distinct s.claim, h.workspace_id as space from supports s join things h on h.id = s.holder_id
      where s.org_id = $1 and h.workspace_id = any($2::text[]) and h.deleted_at is null and s.slot in ('evidence', 'claim', 'rests_on', 'inherits', 'proposal', 'pin') order by s.claim`,
    [p.orgId, spaces.map((w) => w.id)],
  );
  const g = await graphUnder(ctx, p.orgId, held.map((r) => r.claim));
  const stale = staleOf(g);
  const out = held.filter((r) => stale.has(r.claim) && (g.lines.get(r.claim) ?? []).some((l) => outOfDate(l, stale)));
  const names = await namesOf(ctx, p, namedIn(g, out.map((r) => r.claim)));
  const slug = new Map(spaces.map((w) => [w.id, w.slug]));
  const claims = out.flatMap((r): StaleClaim[] => {
    const claim = names.get(r.claim);
    const lines = g.lines.get(r.claim)!;
    return claim ? [{ claim, space: slug.get(r.space)!, why: lines.flatMap((l) => staleWords(l, stale, names, say) ?? []), own: lines.some((l) => l.why !== undefined) }] : [];
  });
  return { claims: claims.sort((a, b) => Number(b.own) - Number(a.own)), whole: g.whole };
}

export async function staleThing(ctx: AppContext, p: Principal, space: string | undefined, part: string | undefined): Promise<GraphThing> {
  const page = part === undefined ? 1 : Number(part);
  const at = space ? `stale/${space}` : 'stale';
  if (!Number.isInteger(page) || page < 1) throw badRequest(`${at} is read a page at a time: ${at}#2`);
  const { claims, whole } = await staleClaims(ctx, p, space, linked);
  const shown = claims.slice((page - 1) * LISTED, page * LISTED);
  return thing(at, [
    `# Out of date${space ? ` in ${space}` : ''}`,
    '',
    claims.length ? `${claims.length} ${claims.length === 1 ? 'claim rests' : 'claims rest'} on something that moved since it was judged; those whose own reason moved come first. Read the source again, then change the line, or its read: day when it still holds (${GUIDE}).` : 'Every claim still rests on what it was judged on.',
    '',
    ...shown.map((c) => `- ${asLink(c.claim)}${c.claim.address && c.claim.address !== c.claim.key ? ` \`${c.claim.address}\`` : ''}: ${c.why.map((w) => `${w}.`).join(' ')}`),
    '',
    ...(claims.length > page * LISTED ? [`${claims.length - page * LISTED} more: vantage_read ${at}#${page + 1}`] : []),
    ...(whole ? [] : [`More rests here than one read weighs, so this is not all of it${space ? '' : '; read one space at a time: stale/<space>'}.`]),
  ]);
}
