/**
 * Upstream commits a person judged, once each, under VAN-5042 point 20: a
 * fix that applies to a feature Sprout has (with the work item that ports
 * it), a change that helps every user (an idea to weigh), or not ours. A
 * judgment overrules the report's guess. A commit drops out of the report
 * when the headers of the files it touched move past it, so a judged fix
 * shows until it is ported.
 */
import type { Sort } from './sort.ts';

export interface Judgment {
  /** The start of the upstream commit's sha, eight characters or more. */
  readonly sha: string;
  readonly sort: Sort;
  /** Why, in a few words a person reads. */
  readonly why: string;
  /** The work item that ports a fix. */
  readonly work?: string;
}

/** Judged 2026-12-09: every commit that waited on 2026-12-08, under the new rule. */
export const JUDGED: readonly Judgment[] = [
  { sha: '04b3b6b2', sort: 'fix', why: 'The subagent card and tooltip still show raw Markdown', work: 'VANW-888' },
  { sha: '04746d9d', sort: 'not-ours', why: 'Read aloud, which Sprout does not have' },
  { sha: '03fbf6a0', sort: 'fix', why: 'Our page scroll controller has no guard on a negative first frame', work: 'VANW-888' },
  { sha: 'db982ed7', sort: 'every-user', why: 'A panel of the agents a turn started; weigh it beside the dock\'s work log' },
  { sha: '2d4fe890', sort: 'fix', why: 'Our quote link length cap refuses a long CJK quote', work: 'VANW-888' },
  { sha: '1dec48e1', sort: 'fix', why: 'Our quote selection still takes the code block\'s label', work: 'VANW-888' },
  { sha: 'bb3d32f7', sort: 'fix', why: 'Our stash store wipes or rewrites entries when storage cannot be read', work: 'VANW-888' },
  { sha: '685b2416', sort: 'fix', why: 'A disabled menu item hides the tooltip that says why', work: 'VANW-888' },
  { sha: '6d09e1cd', sort: 'not-ours', why: 'A floating browser preview Sprout does not have' },
  { sha: '7b916313', sort: 'fix', why: 'Our list selection keeps a deselected row as the anchor', work: 'VANW-888' },
  { sha: 'c3c0c17b', sort: 'not-ours', why: 'Our row actions are plain buttons with no touch target that overflows' },
  { sha: '6026e70d', sort: 'not-ours', why: 'Already in our timeline viewport' },
  { sha: '80b3674e', sort: 'not-ours', why: 'Pull request links in folder projects' },
  { sha: '194c0fba', sort: 'not-ours', why: 'Desktop windows, behind Labs' },
  { sha: '7d506d4d', sort: 'not-ours', why: 'Already in our side chat' },
  { sha: '6bf0941c', sort: 'fix', why: 'Our minimap takes a blank later reply over the turn\'s real one', work: 'VANW-888' },
  { sha: 'dc31290b', sort: 'fix', why: 'Escape throws away a quote\'s comment without asking', work: 'VANW-888' },
  { sha: 'da1696bc', sort: 'fix', why: 'An answer draws HTML now, so a block opened mid-line must stay whole while it streams; ported' },
  { sha: '2d9f43eb', sort: 'not-ours', why: 'File links, which Sprout does not have' },
  { sha: '10e01ce3', sort: 'not-ours', why: 'Diff comments, which Sprout does not have' },
  { sha: '378973a2', sort: 'not-ours', why: 'An answer to Sprout\'s question takes no pictures' },
  { sha: '241f26d0', sort: 'not-ours', why: 'A pasted picture goes to the strip, never an inline chip' },
  { sha: '0aa73de7', sort: 'fix', why: 'No key picks a question\'s option from the answer box', work: 'VANW-888' },
  { sha: '3fcb5a5d', sort: 'fix', why: 'Our model search weighs fields by position, so a provider search reorders models', work: 'VANW-888' },
  { sha: 'c91e9483', sort: 'not-ours', why: 'Sprout has one provider' },
  { sha: 'aa42f5d2', sort: 'not-ours', why: 'Provider badges, and Sprout has one provider' },
  { sha: '710c9af0', sort: 'not-ours', why: 'T3\'s first thread and its installed agents' },
  { sha: 'ab22318c', sort: 'not-ours', why: 'Switching agents after a clear; Sprout has one agent' },
  { sha: '67ca94f8', sort: 'not-ours', why: 'Thread groups, skipped' },
  { sha: '60e30d52', sort: 'not-ours', why: 'Thread groups across projects and machines, skipped' },
  { sha: '95baa499', sort: 'not-ours', why: 'No search result opens find with its words' },
  { sha: 'bb6bb947', sort: 'not-ours', why: 'No search result opens find with its words' },
  { sha: 'ecfe604b', sort: 'not-ours', why: 'A dragged browser preview Sprout does not have' },
  { sha: 'be3879c8', sort: 'not-ours', why: 'Thread groups, skipped' },
  { sha: 'f69601c9', sort: 'not-ours', why: 'T3\'s client runtime; Sprout\'s list reads the hub by page' },
  { sha: 'fa678e87', sort: 'not-ours', why: 'Thread groups, skipped' },
  { sha: '076b92f6', sort: 'not-ours', why: 'Thread groups, skipped' },
  { sha: '08573b2f', sort: 'not-ours', why: 'Shelves beside a collapsed group, skipped' },
  { sha: '5c5a28e1', sort: 'not-ours', why: 'Read aloud, which Sprout does not have' },
  { sha: '3a9e9d0d', sort: 'not-ours', why: 'Already true: each highlight rule paints only while in use' },
  { sha: '12606b25', sort: 'not-ours', why: 'Windows file paths' },
  { sha: '71d4bd4c', sort: 'not-ours', why: 'The desktop app' },
  { sha: '0e82795b', sort: 'not-ours', why: 'Read aloud after a file path' },
  { sha: '66ff3db8', sort: 'every-user', why: 'Read aloud; the owner may weigh it for a person who listens' },
];
