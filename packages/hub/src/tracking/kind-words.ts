/** What kinds read as to a person: pure, so a page in the browser names them as the hub does. */
import type { BaseKind } from '@vantage/model';

/**
 * The jobs a space keeps one kind for (VAN-3103): its front door and its
 * inboxes, by the shipped kind each builds on, with what the job reads as
 * inside its own space.
 */
export const ONE_PER_SPACE: Readonly<Partial<Record<BaseKind, string>>> = { request: 'Requests', risk: 'Risks', insight: 'Insights', proposal: 'Proposals', goal: 'Goals', unknown: 'Unknowns', 'follow-up': 'Agent watchlist', order: 'Orders' };

/**
 * What a kind reads as to a person inside its own space: its job's word
 * where the space keeps one kind for the job, else its own name. A
 * follow-up is a wait the person's agents keep for them (VAN-3116), so it
 * reads as their agents' watchlist, never as work of their own.
 */
export const kindWord = (name: string, job: BaseKind | undefined): string => (job && ONE_PER_SPACE[job]) ?? name;
