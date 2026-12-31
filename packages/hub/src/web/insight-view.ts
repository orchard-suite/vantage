/**
 * An insight as a person reads it (VAN-3032, VAN-3072): its title and the
 * one line under it that says what to do, with its evidence. The detector,
 * the subject, the fingerprint, the facts, and the edit an agent sends stay
 * in the card's text for agents and never show to a person. A stale
 * reference offers its two acts: update the link, or keep it as is with an
 * optional reason. Every other open card offers the Desk's two choices:
 * follow up in the item it is about, or in a new one where it is about
 * none, or nothing to do, with the reason. A dark spot offers its three:
 * have an agent draft the page, name an owner, or say why it is fine.
 */
import type { AppContext } from '../context.ts';
import type { Found } from '../tracking/access.ts';
import { itemUrl } from './work-views.ts';
import { FOR_AGENTS } from '../insights/raise.ts';
import { isSpotCard, isStaleCard } from '../insights/settle.ts';
import { lackingOf, spotNamed } from '../estate/spots.ts';

/** The labels a detector keeps for itself and for agents. */
export const AGENT_LABELS: ReadonlySet<string> = new Set(['detector', 'subject', 'fingerprint']);

/** A card's body as a person reads it: its first paragraph, the line that says what to do, and the rest up to where the agents' part starts. */
export function personBody(body: string): { lead: string; rest: string } {
  const cut = body.indexOf(`\n${FOR_AGENTS}\n`);
  // An evidence line's address in code is for agents; its keys still link for a person.
  const theirs = (cut < 0 ? body : body.slice(0, cut)).replace(/ \(`[^`\n]+`\)$/gm, '').replace(/^## Evidence$/m, '## What Vantage saw').trim();
  if (theirs.startsWith('#')) return { lead: '', rest: theirs };
  const end = theirs.indexOf('\n\n');
  return end < 0 ? { lead: theirs, rest: '' } : { lead: theirs.slice(0, end).trim(), rest: theirs.slice(end).trim() };
}

/** What updating does, by what the card is about: a name is replaced, a link is pointed or dropped. */
const updateLabel = (subject: string): string => (/^\S+ says /.test(subject) ? 'Use the new name' : 'Update the link');

/** Where the person goes after an act: the next card of its group, when there is one. */
export interface NextCard {
  readonly href: string;
  /** Its place among the open cards of its workspace, from 1. */
  readonly at: number;
  readonly of: number;
}

/** The item a card's subject names, `PER-100` or `PER-100:agent`, else nothing. */
export const subjectKey = (subject: unknown): string | undefined => (typeof subject === 'string' ? /^([A-Z][A-Z0-9]*-\d+)(?::|$)/.exec(subject)?.[1] : undefined);

/** What a dark spot's reader may press: start an agent on the page it lacks, and name who owns the thing (VAN-0004). */
export interface SpotActs {
  /** Where the press that has an agent draft the page goes; absent when only an owner is missing. */
  readonly draft?: string;
  /** Where the owner's name goes; absent for an area, whose steward the tree names. */
  readonly owner?: string;
  /** Whether nobody owns it yet. */
  readonly unowned?: true;
}

export async function spotActs(ctx: AppContext, f: Found): Promise<SpotActs> {
  const spot = await spotNamed(ctx.dbRead, f.item.orgId, String(f.item.labels['subject'] ?? ''));
  if (!spot) return {};
  const at = encodeURIComponent(f.item.key);
  const n = lackingOf(spot.thing);
  return {
    ...(n.page + n.evidence + n.one ? { draft: `/api/v1/items/${at}/start` } : {}),
    ...(spot.thing.kind === 'area' ? {} : { owner: `/api/v1/insights/${at}/settle` }),
    ...(spot.thing.owner ? {} : { unowned: true as const }),
  };
}

/** The acts an open insight offers its reader: a stale reference's two, with its place among the open cards, or the Desk's two choices. */
export type InsightActs =
  | { readonly kind: 'stale'; readonly key: string; readonly subject: string; readonly api: string; readonly update: string; readonly next?: NextCard }
  | ({ readonly kind: 'dark'; readonly key: string; readonly dismiss: string } & SpotActs)
  | { readonly kind: 'other'; readonly key: string; readonly about?: string; readonly work?: { readonly title: string; readonly desc: string }; readonly dismiss: string };

/** An insight's page as a person reads it; a stale reference open to the reader's dismiss offers its two acts and its place among the open cards of its workspace. */
export async function insightView(ctx: AppContext, f: Found, workspace: string, body: string, canKeep: boolean): Promise<{ lead: string; rest: string; acts?: InsightActs }> {
  const { lead, rest } = personBody(body);
  if (!canKeep || f.item.class !== 'not-started') return { lead, rest };
  const key = f.item.key;
  if (isSpotCard(f.item.labels)) return { lead, rest, acts: { kind: 'dark', key, dismiss: `/api/v1/items/${encodeURIComponent(key)}/move`, ...(await spotActs(ctx, f)) } };
  if (!isStaleCard(f.item.labels)) {
    const about = subjectKey(f.item.labels['subject']);
    return { lead, rest, acts: { kind: 'other', key, ...(about ? { about } : { work: { title: f.item.title, desc: `${lead}\n\n${rest}`.trim() } }), dismiss: `/api/v1/items/${encodeURIComponent(key)}/move` } };
  }
  const open = (
    await ctx.db.query<{ key: string }>("select key from items where kind_id = $1 and class = 'not-started' and labels ->> 'detector' = $2 order by number", [f.item.kindId, String(f.item.labels['detector'])])
  ).map((r) => r.key);
  const at = open.indexOf(key);
  const after = open[at + 1] ?? open.find((k) => k !== key);
  const next = after ? { href: itemUrl(workspace, after), at: at + 1, of: open.length } : undefined;
  const subject = String(f.item.labels['subject'] ?? '');
  return { lead, rest, acts: { kind: 'stale', key, subject, api: `/api/v1/insights/${encodeURIComponent(key)}/settle`, update: updateLabel(subject), ...(next ? { next } : {}) } };
}
