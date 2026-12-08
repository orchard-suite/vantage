// upstream: t3code timeline.messages@3a9e9d0d643526c50a35f3b52dd281cdcfdf3070
/**
 * The conversation as the rows the timeline draws, in order: what the
 * person said, what Sprout answered, what it did on the way, and the rows
 * that stand for a state: a turn at work, a turn folded, a turn that
 * failed. The rules live here and the drawing in the components, so a row
 * is plain data a test can read.
 */
import { lastFailure, openTurn, type Conversation, type Entry, type EntryOf } from '../state/conversation.ts';
import { deriveActiveWork, isWorkSource, LIVE_ACTIVITY_ROW_ID, workGroupRows, type WorkSource, type WorkTimelineRow } from './work-rows.ts';
import type { PendingSend } from '../thread/chat-view.logic.ts';
import type { ShownFile } from '../composer/attachment-strip.tsx';
import { ATTACHMENT_IMAGE_TYPES, attachmentPath, type SproutAttachment } from '../../../../hub/src/sprout/contract.ts';
import { compactionLine, type CompactionLine } from './compaction.ts';
import { movedLabel } from './moved.ts';
import { deriveTurnFolds, groupEntriesByTurn, terminalReplyIndex, type TurnFold } from './turn-folds.ts';
import { isSubagentCall, isSubagentStep, subagentOf, type Subagent } from './subagents.ts';

/** Where a message of the person's stands: in the conversation, or on its way to the hub. Messages that wait in the queue are the queue's to show. */
export type Delivery = 'sent' | 'sending';

export type TimelineRow =
  | {
      readonly kind: 'message';
      readonly role: 'user';
      readonly id: string;
      readonly text: string;
      /** When it was sent; a message on its way has no time yet. */
      readonly at: string | null;
      readonly delivery: Delivery;
      /** The files sent with it. */
      readonly files?: readonly ShownFile[];
      /** The person's own message sits right before or after: the two read as one group. */
      readonly groupedWithPrevious: boolean;
      readonly groupedWithNext: boolean;
    }
  | {
      readonly kind: 'message';
      readonly role: 'assistant';
      readonly id: string;
      readonly text: string;
      /** When it began, or when its turn ended once it carries the turn's time. */
      readonly at: string;
      /** Its words are still arriving. */
      readonly streaming: boolean;
      /** The turn's last reply, once the turn has ended: it carries the time and the copy button. */
      readonly showMeta: boolean;
      /** The person stopped the turn this reply ends. */
      readonly stopped: boolean;
    }
  | WorkTimelineRow
  | { readonly kind: 'ask'; readonly id: string; readonly entry: EntryOf<'ask'> }
  /** An act held for the person's Send: its card, where the turn made it. */
  | { readonly kind: 'act'; readonly id: string; readonly entry: EntryOf<'act'> }
  | { readonly kind: 'turn-fold'; readonly id: string; readonly turn: string; readonly at: string; readonly label: string; readonly expanded: boolean }
  | ({ readonly kind: 'context-compaction'; readonly id: string; readonly at: string } & CompactionLine)
  /** A fact of the conversation's life drawn on its own: a subagent at work, a session cleared, a turn resumed or moved. */
  | { readonly kind: 'event'; readonly id: string; readonly at: string; readonly event: TimelineEvent }
  /** The card the conversation was opened from: its thing, linked, and what it showed, folded. */
  | { readonly kind: 'about'; readonly id: string; readonly entry: EntryOf<'about'> }
  /** The head of the turn at work: where its fold will be once it ends. */
  | { readonly kind: 'working'; readonly id: string; readonly since: string | null }
  /** Sprout is at work and nothing on the page shows it: no reply arriving, no tool running. After a step that failed, it opens that step's group. */
  | { readonly kind: 'thinking'; readonly id: string; readonly groupId?: string; readonly expanded?: boolean }
  | { readonly kind: 'failure'; readonly id: string; readonly text: string };

export type TimelineEvent =
  /** Subagents Sprout started one after another: one card, or a group that opens to each. */
  | { readonly type: 'subagent'; readonly agents: readonly Subagent[] }
  /** Where the person cleared the session: Sprout sees nothing above it. */
  | { readonly type: 'fresh-session' }
  /** Where the person pressed Resume on a turn the hub cut short: the turn that goes on with it follows. */
  | { readonly type: 'resumed' }
  /** Where the hub's engine was replaced under the turn: what Sprout did about it, in one line. */
  | { readonly type: 'moved'; readonly label: string };

export type TimelineRowOf<K extends TimelineRow['kind']> = Extract<TimelineRow, { readonly kind: K }>;
export type UserMessageRow = Extract<TimelineRow, { readonly role: 'user' }>;
export type AssistantMessageRow = Extract<TimelineRow, { readonly role: 'assistant' }>;

export const WORKING_ROW_ID = 'working-indicator-row';
export { LIVE_ACTIVITY_ROW_ID };

export interface TimelineRowsInput {
  readonly conversation: Conversation | undefined;
  /** Where the conversation's files are read from; none for the new chat. */
  readonly conversationId?: string | null;
  /** Sends the hub has not shown yet. */
  readonly pending?: readonly PendingSend[];
  /** The folded turns the reader opened. */
  readonly expandedTurns?: ReadonlySet<string>;
  /** The groups of steps the reader opened. */
  readonly expandedWorkGroups?: ReadonlySet<string>;
}

const isOwnUserMessage = (row: TimelineRow | undefined): row is UserMessageRow => row?.kind === 'message' && row.role === 'user';

const userRow = (id: string, text: string, at: string | null, delivery: Delivery, files?: readonly ShownFile[]): UserMessageRow => ({ kind: 'message', role: 'user', id, text, at, delivery, ...(files?.length ? { files } : {}), groupedWithPrevious: false, groupedWithNext: false });

// One list of shown files per message's files, so a row that did not change keeps the same list.
const shownOf = new WeakMap<readonly SproutAttachment[], readonly ShownFile[]>();

/** A sent message's files, read from the hub. */
function sentFiles(conversationId: string | null | undefined, attachments: readonly SproutAttachment[] | undefined): readonly ShownFile[] | undefined {
  if (!attachments?.length || !conversationId) return undefined;
  let shown = shownOf.get(attachments);
  if (!shown) {
    shown = attachments.map((a) => ({ id: a.id, name: a.name, size: a.size, kind: ATTACHMENT_IMAGE_TYPES.includes(a.mimeType) ? 'image' : 'file', src: attachmentPath(conversationId, a.id) }));
    shownOf.set(attachments, shown);
  }
  return shown;
}

export function deriveTimelineRows({ conversation, conversationId, pending = [], expandedTurns, expandedWorkGroups }: TimelineRowsInput): TimelineRow[] {
  const rows: TimelineRow[] = [];
  if (conversation) {
    // A subagent's steps are its own: its card opens them.
    const entries = conversation.entries.some(isSubagentStep) ? conversation.entries.filter((entry) => !isSubagentStep(entry)) : conversation.entries;
    const groups = groupEntriesByTurn(entries);
    const folds = deriveTurnFolds(conversation, groups);
    const foldOf = new Map<string, TurnFold>();
    for (const fold of folds.values()) for (const id of fold.hiddenEntryIds) foldOf.set(id, fold);
    const turns = new Map(conversation.turns.map((turn) => [turn.id, turn] as const));
    const terminalReplyIds = new Set(groups.flatMap((group) => group.entries[terminalReplyIndex(group)]?.id ?? []));
    const last = entries[entries.length - 1];
    const working = conversation.state === 'working';
    const active = working ? openTurn(conversation) : undefined;
    const activeAnchorId = active ? groups.find((group) => group.turn === active.id)?.entries[0]?.id : undefined;
    const workingRow: TimelineRow = { kind: 'working', id: WORKING_ROW_ID, since: active?.startedAt ?? null };

    const activeWork = deriveActiveWork(entries, active?.id, expandedWorkGroups);
    let showsActivity = activeWork.showsActivity;

    const rowOf = (entry: Exclude<Entry, WorkSource>): TimelineRow | null => {
      switch (entry.kind) {
        case 'message':
          return entry.resumes ? { kind: 'event', id: entry.id, at: entry.at, event: { type: 'resumed' } } : userRow(entry.id, entry.text, entry.at, 'sent', sentFiles(conversationId, entry.attachments));
        case 'text': {
          const ended = turns.get(entry.turn)?.ended;
          // A reply that ended with nothing in it says nothing.
          if (ended && entry.text.trim() === '') return null;
          const showMeta = ended !== undefined && terminalReplyIds.has(entry.id);
          return { kind: 'message', role: 'assistant', id: entry.id, text: entry.text, at: (showMeta ? ended?.at : undefined) ?? entry.at, streaming: !ended && entry === last, showMeta, stopped: showMeta && ended?.outcome === 'stopped' };
        }
        case 'ask':
          return { kind: 'ask', id: entry.id, entry };
        case 'act':
          return { kind: 'act', id: entry.id, entry };
        case 'compacted':
          return { kind: 'context-compaction', id: entry.id, at: entry.at, ...compactionLine(entry) };
        case 'moved':
          return { kind: 'event', id: entry.id, at: entry.at, event: { type: 'moved', label: movedLabel(entry.why) } };
        case 'about':
          return { kind: 'about', id: entry.id, entry };
      }
    };

    const foldedTurns = new Set([...folds.values()].map((fold) => fold.turn));
    /** The steps that follow this one in its turn, on the same side of its fold, and are not the live group's. A step a fold leaves in view (one that failed or never ended) stands alone. */
    const groupFrom = (index: number, first: WorkSource): WorkSource[] => {
      const group = [first];
      if (foldedTurns.has(first.turn) && !foldOf.has(first.id)) return group;
      for (let next = entries[index + group.length]; isWorkSource(next) && !isSubagentCall(next) && next.turn === first.turn && !activeWork.entryIds.has(next.id) && foldOf.get(next.id) === foldOf.get(first.id); next = entries[index + group.length]) group.push(next);
      return group;
    };

    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index] as Entry;
      if (entry.id === activeAnchorId) rows.push(workingRow);
      if (entry.id === activeWork.placementId) rows.push(...activeWork.rows);
      const fold = folds.get(entry.id);
      if (fold) rows.push({ kind: 'turn-fold', id: `turn-fold:${fold.turn}`, turn: fold.turn, at: fold.at, label: fold.label, expanded: expandedTurns?.has(fold.turn) ?? false });
      if (activeWork.entryIds.has(entry.id)) continue;
      const hiddenBy = foldOf.get(entry.id);
      const hidden = hiddenBy !== undefined && !expandedTurns?.has(hiddenBy.turn);
      if (isSubagentCall(entry)) {
        // Subagents started one after another read as one group.
        const calls = [entry];
        for (let next = entries[index + 1]; isSubagentCall(next) && next.turn === entry.turn && foldOf.get(next.id) === hiddenBy; next = entries[index + 1]) {
          calls.push(next);
          index += 1;
        }
        if (hidden) continue;
        const open = turns.get(entry.turn)?.ended === undefined;
        rows.push({ kind: 'event', id: `subagent:${entry.id}`, at: entry.at, event: { type: 'subagent', agents: calls.map((call) => subagentOf(call, conversation, open)) } });
        continue;
      }
      if (isWorkSource(entry)) {
        const group = groupFrom(index, entry);
        index += group.length - 1;
        if (hidden) continue;
        const work = workGroupRows(group, active?.id, last, expandedWorkGroups);
        rows.push(...work.rows);
        showsActivity ||= work.showsActivity;
        continue;
      }
      if (hidden) continue;
      if (entry.kind === 'message' && entry.fresh) rows.push({ kind: 'event', id: `fresh-session:${entry.id}`, at: entry.at, event: { type: 'fresh-session' } });
      const row = rowOf(entry);
      if (row) rows.push(row);
    }

    // A turn that has shown nothing yet, or a message its turn has not started on, still says Sprout is at work.
    if (working && activeAnchorId === undefined && (active !== undefined || last === undefined || last.kind === 'message')) rows.push(workingRow);
    if (active && activeWork.failed) rows.push({ kind: 'thinking', id: LIVE_ACTIVITY_ROW_ID, groupId: activeWork.failed.groupId, expanded: activeWork.failed.expanded }, ...activeWork.failed.rows);
    else if (active && !showsActivity && !activityShows(last, active.id)) rows.push({ kind: 'thinking', id: LIVE_ACTIVITY_ROW_ID });

    const failure = lastFailure(conversation);
    if (failure !== undefined) rows.push({ kind: 'failure', id: `failure:${conversation.turns[conversation.turns.length - 1]?.id ?? ''}`, text: failure });
  }
  for (const send of pending) rows.push(userRow(send.key, send.text, null, 'sending', send.files));

  return rows.map((row, index) => {
    if (!isOwnUserMessage(row)) return row;
    const groupedWithNext = isOwnUserMessage(rows[index + 1]);
    const groupedWithPrevious = isOwnUserMessage(rows[index - 1]);
    return groupedWithNext || groupedWithPrevious ? { ...row, groupedWithNext, groupedWithPrevious } : row;
  });
}

/** Whether the turn's newest row already shows Sprout at work, apart from its steps: a reply arriving, a question waiting. */
function activityShows(last: Entry | undefined, turn: string): boolean {
  if (!last) return false;
  if (last.kind === 'text') return last.turn === turn;
  if (last.kind === 'ask') return last.answer === undefined;
  // A subagent at work shows on its card.
  if (isSubagentCall(last)) return last.turn === turn && last.ended === undefined;
  return false;
}

const isRecord = (value: unknown): value is object => typeof value === 'object' && value !== null;

function sameFields(a: object, b: object, same: (x: unknown, y: unknown) => boolean): boolean {
  const mine = Object.entries(a);
  const theirs = new Map<string, unknown>(Object.entries(b));
  return mine.length === theirs.size && mine.every(([key, value]) => theirs.has(key) && same(value, theirs.get(key)));
}

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((item, index) => Object.is(item, b[index]));

const sameItem = (x: unknown, y: unknown): boolean => Object.is(x, y) || (Array.isArray(x) && Array.isArray(y) && sameList(x, y));

/** Two rows that say the same thing: every field equal, a field that is a small record equal field by field, a list equal item by item. */
function sameRow(a: TimelineRow, b: TimelineRow): boolean {
  return sameFields(a, b, (x, y) => x === y || (Array.isArray(x) && Array.isArray(y) ? sameList(x, y) : isRecord(x) && isRecord(y) && sameFields(x, y, sameItem)));
}

/**
 * The new rows, each one the row it was before when nothing about it
 * changed, so a row that did not change is not drawn again while an
 * answer arrives under it.
 */
export function keepUnchangedRows(before: ReadonlyMap<string, TimelineRow>, rows: readonly TimelineRow[]): TimelineRow[] {
  return rows.map((row) => {
    const was = before.get(row.id);
    return was !== undefined && sameRow(was, row) ? was : row;
  });
}
