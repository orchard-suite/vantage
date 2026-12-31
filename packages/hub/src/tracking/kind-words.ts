/** What kinds read as to a person: pure, so a page in the browser names them as the hub does. */
import type { BaseKind } from '@vantage/model';

/**
 * The jobs a space keeps one kind for (VAN-3103): its front door and its
 * inboxes, by the shipped kind each builds on, with what the job reads as
 * inside its own space.
 */
export const ONE_PER_SPACE: Readonly<Partial<Record<BaseKind, string>>> = { request: 'Requests', risk: 'Risks', insight: 'Insights', proposal: 'Proposals', goal: 'Goals', 'follow-up': 'Agent watchlist', order: 'Orders', plan: 'Plans' };

/**
 * What a kind reads as to a person inside its own space: its job's word
 * where the space keeps one kind for the job, else its own name. A
 * follow-up is a wait the person's agents keep for them (VAN-3116), so it
 * reads as their agents' watchlist, never as work of their own.
 */
export const kindWord = (name: string, job: BaseKind | undefined): string => (job && ONE_PER_SPACE[job]) ?? name;

/** How one thing of a job reads, where its list's name is no plural of it: one follow-up on the Agent watchlist is an agent watch. */
export const ONE_OF_JOB: Readonly<Partial<Record<BaseKind, { readonly one: string; readonly many: string }>>> = { 'follow-up': { one: 'Agent watch', many: 'Agent watches' } };

/** What a kind reads as on a row and in a sentence: its job's word where it has one, else its own name. `common` marks a word a sentence writes in lower case; a kind's own name keeps its case. */
export function kindWords(name: string, job: BaseKind | undefined): { readonly one: string; readonly many: string; readonly common?: true } {
  const own = job ? ONE_OF_JOB[job] : undefined;
  if (own) return { ...own, common: true };
  const plural = job ? ONE_PER_SPACE[job] : undefined;
  if (plural && plural.endsWith('s')) return { one: plural.slice(0, -1), many: plural, common: true };
  if (/^work$/i.test(name)) return { one: 'Work item', many: 'Work items', common: true };
  return { one: name, many: /s$/i.test(name) ? name : `${name}s` };
}

/** The words for the hub's own types whose names are not how a person says them: a story, and the change or the problem a request asks about. A tracker's Story, with its capital, keeps its tracker's word. */
const TYPE_WORD: Readonly<Record<string, string>> = { story: 'Feature', change: 'Feature', problem: 'Bug' };

/** A type's own word as a person reads it: a name the hub made (`report-a-broken-till`) as words, and a tracker's as it is written there. */
export function typeSaid(type: string): string {
  const t = /^[a-z][a-z0-9_-]*$/.test(type.trim()) ? type.trim().replace(/[-_]+/g, ' ') : type.trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** What a piece of work is, as a person reads it: a feature, a bug, or its type's own word. */
export const typeWord = (type: string): string => TYPE_WORD[type.trim()] ?? typeSaid(type);
