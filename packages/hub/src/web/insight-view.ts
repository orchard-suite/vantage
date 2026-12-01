/**
 * An insight as a person reads it (VAN-3032, VAN-3072): its title and the
 * one line under it that says what to do, with its evidence. The detector,
 * the subject, the fingerprint, the facts, and the edit an agent sends stay
 * in the card's text for agents and never show to a person. A stale
 * reference offers its two acts, on its row and in the pane: update the
 * link, or keep it as is with an optional reason.
 */
import type { AppContext } from '../context.ts';
import type { Found } from '../tracking/access.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { itemUrl } from './work-views.ts';
import { FOR_AGENTS } from '../insights/raise.ts';
import { isStaleCard } from '../insights/settle.ts';

/** The labels a detector keeps for itself and for agents. */
export const AGENT_LABELS: ReadonlySet<string> = new Set(['detector', 'subject', 'fingerprint']);

/** A card's body as a person reads it: its first paragraph, the line that says what to do, and the rest up to where the agents' part starts. */
export function personBody(body: string): { lead: string; rest: string } {
  const cut = body.indexOf(`\n${FOR_AGENTS}\n`);
  // An evidence line's address in code is for agents; its keys still link for a person.
  const theirs = (cut < 0 ? body : body.slice(0, cut)).replace(/ \(`[^`\n]+`\)$/gm, '').trim();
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

/** The two acts on a stale-reference card, as forms the rule script posts: under its row in a list, or in its pane. */
export function staleActs(key: string, subject: string, next?: NextCard, row = false): string {
  const api = escapeHtml(`/api/v1/insights/${encodeURIComponent(key)}/settle`);
  const then = next ? ` data-next="${escapeHtml(next.href)}"` : '';
  return `<div class="work-actions dec-rule ${row ? 'dec-row-rule' : 'ins-acts'}" aria-label="End ${escapeHtml(key)}"><form class="dec-ruling" data-api="${api}" data-rule="settle" data-body='{"update":true}'${then}><button class="btn sm primary" data-act="accept">${ico('check', 14)}${updateLabel(subject)}</button></form><details class="dec-decline"><summary class="btn sm" data-act="decline">Keep as is</summary><form class="dec-ruling" data-api="${api}" data-rule="settle" data-body='{"keep":""}' data-note="keep"${then}><input class="field" name="note" maxlength="500" placeholder="Why it stays (optional)" aria-label="Why ${escapeHtml(key)} stays as it is"><button class="btn sm">Keep it</button></form></details><p class="work-error" role="alert" hidden></p></div>`;
}

/** Where a card sits among the open cards of its workspace, and the link to the next. */
export function placeLine(next: NextCard): string {
  return `<p class="ins-place">${escapeHtml(`Old link ${next.at} of ${next.of} in this workspace`)} <a class="link" href="${escapeHtml(next.href)}" data-pane-link>Next</a></p>`;
}

/** An insight's page as a person reads it; a stale reference open to the reader's dismiss offers its two acts and its place among the open cards of its workspace. */
export async function insightView(ctx: AppContext, f: Found, workspace: string, body: string, canKeep: boolean): Promise<{ lead: string; rest: string; acts: string }> {
  const { lead, rest } = personBody(body);
  if (!canKeep || f.item.class !== 'not-started' || !isStaleCard(f.item.labels)) return { lead, rest, acts: '' };
  const open = (
    await ctx.db.query<{ key: string }>("select key from items where kind_id = $1 and class = 'not-started' and labels ->> 'detector' = $2 order by number", [f.item.kindId, String(f.item.labels['detector'])])
  ).map((r) => r.key);
  const at = open.indexOf(f.item.key);
  const after = open[at + 1] ?? open.find((k) => k !== f.item.key);
  const next = after ? { href: itemUrl(workspace, after), at: at + 1, of: open.length } : undefined;
  return { lead, rest, acts: `${staleActs(f.item.key, String(f.item.labels['subject'] ?? ''), next)}${next ? placeLine(next) : ''}` };
}
