// upstream: t3code timeline.messages@04b3b6b2b9f200239a4b6a443add5031b71d4613
/**
 * The conversation as the rows the timeline draws, in order: what the
 * person said, what Sprout answered, what it did on the way, and the rows
 * that stand for a state: a turn at work, a turn folded, a turn that
 * failed. How many steps show, and what a finished turn folds, are the
 * person's to choose (sprout/chat-view.ts). The rules live here and the drawing in the components, so a row
 * is plain data a test can read.
 */
import { lastFailure, openTurn, type Conversation, type Entry, type EntryOf } from '../state/conversation.ts';
import type { Answer, Ask, Rating, TurnOutcome } from '../../../../hub/src/sprout/contract.ts';
import { deriveActiveWork, isWorkSource, LIVE_ACTIVITY_ROW_ID, workGroupRows, type WorkSource, type WorkTimelineRow } from './work-rows.ts';
import { serverApps } from '../work-log/entry.ts';
import type { PendingSend } from '../thread/chat-view.logic.ts';
import type { ShownFile } from '../composer/attachment-strip.tsx';
import type { GoPoints } from '../../../../hub/src/go/acts.ts';
import { SPROUT_NAME, ATTACHMENT_IMAGE_TYPES, attachmentPath, type SproutAttachment } from '../../../../hub/src/sprout/contract.ts';
import { compactionLine, type CompactionLine } from './compaction.ts';
import { movedLabel } from './moved.ts';
import { deriveTurnFolds, groupEntriesByTurn, keptReplyIds, terminalReplyIndex, type TurnFold, type TurnGroup } from './turn-folds.ts';
import { liveAnswerPreview, stepHidden } from './tool-visibility.ts';
import { DEFAULT_CHAT_VIEW, type ChatView } from '../../../../hub/src/sprout/chat-view.ts';
import { isSubagentCall, isSubagentStep, subagentOf, type Subagent } from './subagents.ts';
import { isShowCall, shownRowOf, type ShownRow } from './shown.ts';
import { madeRowsOf, madeThingsOf, readRowOf, type AsksRow, type MadeRow, type MadeThingsRow, type ReadRow } from './made.ts';
import { foldUpdates, type UpdatesRow } from './update-fold.ts';
import { turnCites, withNumbers, type TurnCites } from './sources.ts';
import { newsRows, standingOf, type Asked, type HubMark, type MarkedRow, type NewsRow, type Standing } from './news-rows.ts';
import { linkPlaces } from '../../../../hub/src/web/places.ts';
import { linkEveryKey } from '../../../../hub/src/text/key-links.ts';
import { isCardCall, type CardEntry } from './tool-card.ts';

/** Where a message of the person's stands: in the conversation, or on its way to the hub. Messages that wait in the queue are the queue's to show. */
export type Delivery = 'sent' | 'sending';

/** A row, and where it stands among the lines of a wake: `under` its line, or the `last` of its lines, `near` the next wake when that comes right below. */
export type TimelineRow = RowBody & { readonly under?: true; readonly last?: true | 'near' };

type RowBody =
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
      /** What a door outside the hub handed in with it (VAN-5076). */
      readonly points?: GoPoints;
      /** The person's own message sits right before or after: the two read as one group. */
      readonly groupedWithPrevious: boolean;
      readonly groupedWithNext: boolean;
      /** The person may go back to before it, and write it again. */
      readonly back?: true;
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
      /** The turn it ends, when the conversation may be forked after it. */
      readonly fork?: string;
      /** The turn whose answer it is, once it ended well, which the person's thumb is for, and the thumb they pressed. */
      readonly answers?: string;
      readonly rating?: Rating;
      /** Its words with a number after each fact that says what it rests on, as they are drawn; `text` is the words alone, as they are copied. */
      readonly drawn?: string;
      /** What those numbers lead to. */
      readonly cites?: TurnCites;
    }
  /** The time, the copy button, and the Stopped mark of a turn's last reply, moved under the steps that followed it. */
  | { readonly kind: 'assistant-meta'; readonly id: string; readonly at: string; readonly text: string; readonly stopped: boolean; readonly fork?: string; readonly answers?: string; readonly rating?: Rating }
  | WorkTimelineRow
  | ShownRow
  /** A thing Sprout made or changed, by the steps that made it while the turn works, and with the rest of them under the answer once it ends. */
  | MadeRow
  | MadeThingsRow
  /** What a turn rests on, in one line under its answer. */
  | ReadRow
  /** The cards of the questions that wait on the person. */
  | AsksRow
  /** What the hub woke the conversation with, one line each, and what a line opens. */
  | NewsRow
  /** The updates between two messages, on one line. */
  | UpdatesRow
  /** Questions Sprout asked, or a secret it waits on. */
  | { readonly kind: 'ask'; readonly id: string; readonly entry: EntryOf<'ask'> & { readonly body: Exclude<Ask, { kind: 'plan' }> } }
  /** A plan Sprout proposed: its card, and what the person made of it. */
  | { readonly kind: 'proposed-plan'; readonly id: string; readonly at: string; readonly plan: string; readonly answer?: Answer }
  /** What Sprout did before the hub lost its engine and Sprout began the answer again, folded. */
  | { readonly kind: 'attempt-fold'; readonly id: string; readonly attempt: string; readonly at: string; readonly label: string; readonly expanded: boolean }
  /** A slow tool's call on its live card (ORC-0085), with how its turn ended once it has. */
  /** One tool's calls made one after another in a turn, on one live card (ORC-0085). */
  | { readonly kind: 'tool-card'; readonly id: string; readonly entries: readonly CardEntry[]; readonly outcome?: TurnOutcome }
  /** An act held for the person's Send: its card, where the turn made it. */
  | { readonly kind: 'act'; readonly id: string; readonly entry: EntryOf<'act'> }
  /** An Orrery action's form (VAN-5109): its card, where Sprout last added to it. */
  | { readonly kind: 'form'; readonly id: string; readonly entry: EntryOf<'form'> }
  | { readonly kind: 'offer'; readonly id: string; readonly entry: EntryOf<'offer'> }
  /** A card of the person's Sprout that Sprout changed for them, with Undo (VAN-5096). */
  | { readonly kind: 'tuned'; readonly id: string; readonly entry: EntryOf<'tuned'> }
  /** What an admin had Sprout tell the person. */
  | { readonly kind: 'note'; readonly id: string; readonly entry: EntryOf<'note'> }
  | { readonly kind: 'turn-fold'; readonly id: string; readonly turn: string; readonly at: string; readonly label: string; readonly expanded: boolean }
  | ({ readonly kind: 'context-compaction'; readonly id: string; readonly at: string } & CompactionLine)
  /** A fact of the conversation's life drawn on its own: a subagent at work, a session cleared, a turn resumed or moved. */
  | { readonly kind: 'event'; readonly id: string; readonly at: string; readonly event: TimelineEvent }
  /** The card the conversation was opened from: its thing, linked, and what it showed, folded. */
  | { readonly kind: 'about'; readonly id: string; readonly entry: EntryOf<'about'> }
  /** The head of the turn at work: where its fold will be once it ends. */
  | { readonly kind: 'working'; readonly id: string; readonly since: string | null }
  /** Sprout is at work and nothing on the page shows it: no reply arriving, no tool running. After a step that failed, it opens that step's group. Where replies wait for the turn to end, it says the newest line. */
  | { readonly kind: 'thinking'; readonly id: string; readonly groupId?: string; readonly expanded?: boolean; readonly label?: string }
  | { readonly kind: 'failure'; readonly id: string; readonly text: string };

export type TimelineEvent =
  /** Subagents Sprout started one after another: one card, or a group that opens to each. */
  | { readonly type: 'subagent'; readonly agents: readonly Subagent[] }
  /** Where the person cleared the session: Sprout sees nothing above it. */
  | { readonly type: 'fresh-session' }
  /** Where the person pressed Resume on a turn the hub cut short: the turn that goes on with it follows. */
  | { readonly type: 'resumed' }
  /** Where the hub's engine was replaced under the turn: what Sprout did about it, in one line. */
  | { readonly type: 'moved'; readonly label: string }
  /** Where the conversation was forked from another: what came before is a copy. */
  | { readonly type: 'forked'; readonly from: string; readonly title: string }
  /** Where the conversation began to follow another persona, in one line. */
  | { readonly type: 'persona'; readonly label: string }
  /** Where another model, or another level, began to answer. */
  | { readonly type: 'switched'; readonly label: string };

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
  /** The folds the reader opened: turns, and attempts the hub lost, by their moved line. */
  readonly expandedTurns?: ReadonlySet<string>;
  /** The groups of steps the reader opened. */
  readonly expandedWorkGroups?: ReadonlySet<string>;
  /** How many steps show and what a finished turn folds, as the reader chose. */
  readonly view?: ChatView;
  /** The questions put before the person, once they are read. */
  readonly asked?: Asked | undefined;
  /** The hub wakes this conversation with news of its person's work: it is their chief of staff. */
  readonly chief?: boolean;
  /** Find is open, and reads every word. */
  readonly finding?: boolean;
  /** What the agent goes by in the conversation. */
  readonly agent?: string;
}

const isOwnUserMessage = (row: TimelineRow | undefined): row is UserMessageRow => row?.kind === 'message' && row.role === 'user';

/** The thumb of a turn or a row, where one was pressed. */
const ratingOf = (x: { readonly rating?: Rating } | undefined): { readonly rating?: Rating } => (x?.rating ? { rating: x.rating } : {});

const userRow = (id: string, text: string, at: string | null, delivery: Delivery, files?: readonly ShownFile[], points?: GoPoints): UserMessageRow => ({ kind: 'message', role: 'user', id, text, at, delivery, ...(files?.length ? { files } : {}), ...(points ? { points } : {}), groupedWithPrevious: false, groupedWithNext: false });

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

/** Under a turn's last words, which speak of it: a form it opened, and, once it ends, a card it changed for the person. A form sits there from the start, since a frame that moves loads again. */
function cardsUnder({ turns }: Conversation, entries: readonly Entry[]): readonly Entry[] {
  const ended = new Set(turns.flatMap((t) => (t.ended ? [t.id] : [])));
  const goesUnder = (e: Entry): e is EntryOf<'tuned'> | EntryOf<'form'> => e.kind === 'form' || (e.kind === 'tuned' && ended.has(e.turn));
  if (!entries.some(goesUnder)) return entries;
  const out: Entry[] = entries.filter((e) => !goesUnder(e));
  for (const e of entries) {
    if (!goesUnder(e)) continue;
    const last = out.findLastIndex((x) => 'turn' in x && x.turn === e.turn);
    // With nothing of its turn to sit under, it stands where it came.
    out.splice(last < 0 ? out.filter((x) => x.seq < e.seq).length : last + 1, 0, e);
  }
  return out;
}

export function deriveTimelineRows({ conversation, conversationId, pending = [], expandedTurns, expandedWorkGroups, view = DEFAULT_CHAT_VIEW, asked, chief = false, finding, agent = SPROUT_NAME }: TimelineRowsInput): TimelineRow[] {
  const rows: MarkedRow[] = [];
  if (conversation) {
    // A subagent's steps are its own: its card opens them.
    const entries = cardsUnder(conversation, conversation.entries.some((entry) => entry.kind === 'news' || isSubagentStep(entry)) ? conversation.entries.filter((entry) => entry.kind !== 'news' && !isSubagentStep(entry)) : conversation.entries);
    // What shipped while an answer ran stands after the whole of it, so it never parts the answer's words.
    const shipped = conversation.entries.filter((entry) => entry.kind === 'news');
    const shippedBefore = (seq: number): HubMark[] => shipped.splice(0, shipped.findLastIndex((entry) => entry.seq < seq) + 1).map((entry) => ({ kind: 'hub-mark', id: entry.id, at: entry.at, news: entry.news, aside: true }));
    const groups = groupEntriesByTurn(entries);
    const answersOnly = view.tools === 'zen';
    const quiet = (entry: Entry): boolean => stepHidden(entry, view.tools);
    // A fold holds only what would show when it opens.
    const shownEntries = view.tools === 'showAll' ? entries : entries.filter((entry) => !quiet(entry));
    const folds = answersOnly ? new Map<string, TurnFold>() : deriveTurnFolds(conversation, shownEntries === entries ? groups : groupEntriesByTurn(shownEntries), view.fold);
    const foldOf = new Map<string, TurnFold>();
    for (const fold of folds.values()) for (const id of fold.hiddenEntryIds) foldOf.set(id, fold);
    const turns = new Map(conversation.turns.map((turn) => [turn.id, turn] as const));
    const terminalReplyIds = new Set(groups.flatMap((group) => group.entries[terminalReplyIndex(group)]?.id ?? []));
    const last = entries.findLast((entry) => entry.kind !== 'form');
    const working = conversation.state === 'working';
    const active = working ? openTurn(conversation) : undefined;
    const activeAnchorId = active ? groups.find((group) => group.turn === active.id)?.entries[0]?.id : undefined;
    const workingRow: TimelineRow = { kind: 'working', id: WORKING_ROW_ID, since: active?.startedAt ?? null };

    const apps = serverApps(entries);
    const activeWork = deriveActiveWork(shownEntries, active?.id, expandedWorkGroups, apps);
    // With answers only, a reply shows once its turn has ended, and only the replies the turn keeps in view.
    const answers = answersOnly ? new Set(groups.flatMap((group) => (turns.get(group.turn)?.ended ? [...keptReplyIds(group, view.fold)] : []))) : undefined;
    let showsActivity = activeWork.showsActivity;

    const rowOf = (entry: Exclude<Entry, WorkSource>): TimelineRow | null => {
      switch (entry.kind) {
        case 'message':
          // The hub's own messages are marked before this: none is the person's.
          if (entry.hub) return null;
          if (entry.resumes) return { kind: 'event', id: entry.id, at: entry.at, event: { type: 'resumed' } };
          return { ...userRow(entry.id, entry.text, entry.at, 'sent', sentFiles(conversationId, entry.attachments), entry.points), ...(entry.back && !working ? { back: true } : {}) };
        case 'text': {
          const ended = turns.get(entry.turn)?.ended;
          // A reply that ended with nothing in it says nothing.
          if (ended && entry.text.trim() === '') return null;
          const showMeta = ended !== undefined && terminalReplyIds.has(entry.id);
          // Each key the reply names reads as its title and opens its page, as the hub resolved it when the turn ended (VAN-0005).
          const things = turns.get(entry.turn)?.things;
          const links = things?.links;
          const linked = (words: string): string => {
            const keyed = links ? linkEveryKey(words, { get: (key) => links[key] }) : words;
            // A place in Vantage links once the reply is whole, so words still coming in are not read again at each one.
            return ended ? linkPlaces(keyed) : keyed;
          };
          const text = linked(entry.text);
          const cites = things && entry.marks ? turnCites(entry.turn, things) : undefined;
          const numbered = cites && entry.marks ? withNumbers(entry.text, entry.marks, cites) : entry.text;
          return { kind: 'message', role: 'assistant', id: entry.id, text, ...(cites && numbered !== entry.text ? { drawn: linked(numbered), cites } : {}), at: (showMeta ? ended?.at : undefined) ?? entry.at, streaming: !ended && entry === last, showMeta, stopped: showMeta && ended?.outcome === 'stopped', ...(showMeta && ended?.point ? { fork: entry.turn } : {}), ...(showMeta && ended?.outcome === 'done' ? { answers: entry.turn, ...ratingOf(turns.get(entry.turn)) } : {}) };
        }
        case 'ask': {
          const { body } = entry;
          return body.kind === 'plan' ? { kind: 'proposed-plan', id: entry.id, at: entry.at, plan: body.plan, ...(entry.answer ? { answer: entry.answer } : {}) } : { kind: 'ask', id: entry.id, entry: { ...entry, body } };
        }
        case 'act':
          return { kind: 'act', id: entry.id, entry };
        case 'form':
          return { kind: 'form', id: entry.id, entry };
        case 'offer':
          return { kind: 'offer', id: entry.id, entry };
        case 'tuned':
          return { kind: 'tuned', id: entry.id, entry };
        case 'note':
          return { kind: 'note', id: entry.id, entry };
        case 'news':
          return null;
        case 'compacted':
          // What the hub did while nobody was there is in the details panel (details-usage.tsx).
          if (entry.quiet) return null;
          return { kind: 'context-compaction', id: entry.id, at: entry.at, ...compactionLine(entry) };
        case 'moved':
          return { kind: 'event', id: entry.id, at: entry.at, event: { type: 'moved', label: movedLabel(entry.why, agent) } };
        case 'about':
          return { kind: 'about', id: entry.id, entry };
        case 'forked':
          return { kind: 'event', id: entry.id, at: entry.at, event: { type: 'forked', from: entry.from, title: entry.title } };
        case 'persona':
          return { kind: 'event', id: entry.id, at: entry.at, event: { type: 'persona', label: entry.line } };
        case 'switched':
          return { kind: 'event', id: entry.id, at: entry.at, event: { type: 'switched', label: entry.line } };
      }
    };

    const attemptOf = supersededAttempts(groups);
    // An attempt's fold goes before its first row.
    const anchorOf = new Map<string, string>();
    const anchored = new Set<string>();
    for (const [id, attempt] of attemptOf) if (!anchored.has(attempt)) anchored.add(attempt) && anchorOf.set(id, attempt);
    const foldedTurns = new Set([...folds.values()].map((fold) => fold.turn));
    /** The steps that follow this one in its turn, on the same side of its fold, and are not the live group's. A step a fold leaves in view (one that failed or never ended) stands alone. A step the reader hides belongs to no fold, and joins the group around it. */
    const groupFrom = (index: number, first: WorkSource): WorkSource[] => {
      const group = [first];
      if (foldedTurns.has(first.turn) && !foldOf.has(first.id)) return group;
      for (let next = entries[index + group.length]; isWorkSource(next) && !isSubagentCall(next) && !isShowCall(next) && !isCardCall(next) && next.turn === first.turn && !activeWork.entryIds.has(next.id) && (foldOf.get(next.id) === foldOf.get(first.id) || quiet(next)) && attemptOf.get(next.id) === attemptOf.get(first.id); next = entries[index + group.length]) group.push(next);
      return group;
    };

    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index] as Entry;
      if (entry.kind === 'message') {
        rows.push(...shippedBefore(entry.seq));
        // The person sees what a wake is about, never its words; the hub's own /compact says what it did in the line under it.
        if (entry.hub) rows.push({ kind: 'hub-mark', id: entry.id, at: entry.at, ...(entry.news ? { news: entry.news } : {}) });
      }
      if (entry.id === activeAnchorId) rows.push(workingRow);
      if (entry.id === activeWork.placementId) rows.push(...activeWork.rows);
      const fold = folds.get(entry.id);
      if (fold) rows.push({ kind: 'turn-fold', id: `turn-fold:${fold.turn}`, turn: fold.turn, at: fold.at, label: fold.label, expanded: expandedTurns?.has(fold.turn) ?? false });
      if (activeWork.entryIds.has(entry.id)) continue;
      const hiddenBy = foldOf.get(entry.id);
      const folded = hiddenBy !== undefined && !expandedTurns?.has(hiddenBy.turn);
      const opens = anchorOf.get(entry.id);
      if (opens && !folded) rows.push({ kind: 'attempt-fold', id: `attempt-fold:${opens}`, attempt: opens, at: entry.at, label: 'Earlier try', expanded: expandedTurns?.has(opens) ?? false });
      const attempt = attemptOf.get(entry.id);
      const hidden = folded || (attempt !== undefined && !expandedTurns?.has(attempt));
      const shown = shownRowOf(entry);
      if (shown) {
        if (!hidden) rows.push(shown);
        continue;
      }
      // A slow tool's calls made one after another share one live card: a step, so a fold and the person's choice of steps hide it as any step. Anything between two calls starts a new card, so the one that runs stays at the bottom.
      if (isCardCall(entry)) {
        const calls = [entry];
        for (let next = entries[index + 1]; isCardCall(next) && next.live.card.tool === entry.live.card.tool && next.turn === entry.turn && foldOf.get(next.id) === hiddenBy && attemptOf.get(next.id) === attempt && !activeWork.entryIds.has(next.id); next = entries[index + 1]) {
          calls.push(next);
          index += 1;
        }
        if (hidden || quiet(entry)) continue;
        const outcome = turns.get(entry.turn)?.ended?.outcome;
        rows.push({ kind: 'tool-card', id: entry.id, entries: calls, ...(outcome ? { outcome } : {}) });
        if (entry.turn === active?.id && calls.some((call) => call.ended === undefined)) showsActivity = true;
        continue;
      }
      if (isSubagentCall(entry)) {
        // Subagents started one after another read as one group.
        const calls = [entry];
        for (let next = entries[index + 1]; isSubagentCall(next) && next.turn === entry.turn && foldOf.get(next.id) === hiddenBy && attemptOf.get(next.id) === attempt; next = entries[index + 1]) {
          calls.push(next);
          index += 1;
        }
        if (hidden || quiet(entry)) continue;
        const open = turns.get(entry.turn)?.ended === undefined;
        rows.push({ kind: 'event', id: `subagent:${entry.id}`, at: entry.at, event: { type: 'subagent', agents: calls.map((call) => subagentOf(call, conversation, open)) } });
        continue;
      }
      if (isWorkSource(entry)) {
        const group = groupFrom(index, entry);
        index += group.length - 1;
        // What the steps made is the turn's result, not a step: its card stays when a settled turn folds its steps away (VAN-5042 point 11), and when the reader hides steps.
        if (hidden) {
          if (!(attempt !== undefined && !expandedTurns?.has(attempt))) rows.push(...madeRowsOf(group));
          continue;
        }
        const steps = group.filter((step) => !quiet(step));
        if (steps.length > 0) {
          const work = workGroupRows(steps, active?.id, last, expandedWorkGroups, apps);
          rows.push(...work.rows);
          showsActivity ||= work.showsActivity;
        }
        rows.push(...madeRowsOf(group));
        continue;
      }
      if (hidden) continue;
      if (answers && entry.kind === 'text' && !answers.has(entry.id)) continue;
      if (entry.kind === 'message' && entry.fresh) rows.push({ kind: 'event', id: `fresh-session:${entry.id}`, at: entry.at, event: { type: 'fresh-session' } });
      const row = rowOf(entry);
      if (row) rows.push(row);
    }

    // A turn that has shown nothing yet, or a message its turn has not started on, still says Sprout is at work; while its host opens, the line under the conversation says that instead.
    if (working && conversation.opening === undefined && activeAnchorId === undefined && (active !== undefined || last === undefined || last.kind === 'message')) rows.push(workingRow);
    if (active && activeWork.failed) rows.push({ kind: 'thinking', id: LIVE_ACTIVITY_ROW_ID, groupId: activeWork.failed.groupId, expanded: activeWork.failed.expanded }, ...activeWork.failed.rows);
    else if (active && answersOnly) {
      // Its replies wait for the turn to end, so the turn's newest line stands in for them, unless a question waits on the person.
      const preview = liveAnswerPreview(entries, active.id);
      if (!(last?.kind === 'ask' && last.answer === undefined)) rows.push({ kind: 'thinking', id: LIVE_ACTIVITY_ROW_ID, ...(preview ? { label: preview } : {}) });
    } else if (active && !showsActivity && !activityShows(last, active.id)) rows.push({ kind: 'thinking', id: LIVE_ACTIVITY_ROW_ID });

    const failure = lastFailure(conversation, agent);
    if (failure !== undefined) rows.push({ kind: 'failure', id: `failure:${conversation.turns[conversation.turns.length - 1]?.id ?? ''}`, text: failure });
    rows.push(...shippedBefore(Infinity));
  }
  for (const send of pending) rows.push(userRow(send.key, send.text, null, 'sending', send.files, send.points));

  const standing = conversation && standingOf(conversation, asked, chief, pending.length > 0);
  const under = thingsUnderAnswers(metaAfterTrailingWork(rows), conversation, standing);
  const laid = standing ? newsRows(under, { standing, opened: expandedTurns, finding }) : under.filter((row) => row.kind !== 'hub-mark');
  const talk = foldUpdates(laid, (fold) => finding === true || (expandedTurns?.has(fold) ?? false));
  return talk.map((row, index) => {
    if (!isOwnUserMessage(row)) return row;
    const groupedWithNext = isOwnUserMessage(talk[index + 1]);
    const groupedWithPrevious = isOwnUserMessage(talk[index - 1]);
    return groupedWithNext || groupedWithPrevious ? { ...row, groupedWithNext, groupedWithPrevious } : row;
  });
}

/**
 * Each answer the hub lost and Sprout began again: the steps and words of
 * its turn before the line that says so, by the id of that line. What the
 * person said or did there (an answer, a Send) stays in view.
 */
function supersededAttempts(groups: readonly TurnGroup[]): ReadonlyMap<string, string> {
  const attemptOf = new Map<string, string>();
  for (const group of groups) {
    let tried: string[] = [];
    for (const entry of group.entries) {
      if (entry.kind === 'moved') {
        if (entry.why === 'lost') for (const id of tried) attemptOf.set(id, entry.id);
        tried = [];
        // What Sprout showed the person was shown: it stays in view.
      } else if (entry.kind === 'text' || entry.kind === 'thinking' || (entry.kind === 'tool' && !isShowCall(entry))) tried.push(entry.id);
    }
  }
  return attemptOf;
}

const isTrailingWork = (row: MarkedRow): boolean => row.kind === 'work' || row.kind === 'tool-card' || row.kind === 'work-toggle' || row.kind === 'viewed-images' || (row.kind === 'event' && row.event.type === 'subagent');

/**
 * A turn's last reply keeps its time and copy button where the turn ends:
 * when steps followed the reply in its turn, they move to their own row
 * under those steps.
 */
function metaAfterTrailingWork(rows: readonly MarkedRow[]): MarkedRow[] {
  const metaAfter = new Map<number, TimelineRow>();
  const moved = new Set<string>();
  rows.forEach((row, at) => {
    if (row.kind !== 'message' || row.role !== 'assistant' || !row.showMeta) return;
    let last = -1;
    for (let index = at + 1; index < rows.length; index += 1) {
      const next = rows[index]!;
      if (next.kind === 'message' || next.kind === 'hub-mark' || (next.kind === 'event' && next.event.type !== 'subagent')) break;
      if (isTrailingWork(next)) last = index;
    }
    if (last < 0) return;
    moved.add(row.id);
    metaAfter.set(last, { kind: 'assistant-meta', id: `assistant-meta:${row.id}`, at: row.at, text: row.text, stopped: row.stopped, ...(row.fork ? { fork: row.fork } : {}), ...(row.answers ? { answers: row.answers, ...ratingOf(row) } : {}) });
  });
  if (moved.size === 0) return [...rows];
  return rows.flatMap((row, index) => {
    const here = row.kind === 'message' && moved.has(row.id) ? { ...row, showMeta: false, stopped: false } : row;
    const meta = metaAfter.get(index);
    return meta ? [here, meta] : [here];
  });
}

/** Where a turn's rows end: the next row that is the person's or the hub's, a fold, a line of the conversation's own, or Sprout at work. */
const endsTurn = (row: MarkedRow): boolean => row.kind === 'message' ? row.role === 'user' : row.kind === 'hub-mark' || row.kind === 'turn-fold' || row.kind === 'working' || row.kind === 'thinking' || row.kind === 'failure' || (row.kind === 'event' && row.event.type !== 'subagent');

/**
 * What each ended turn made, what it rests on, and the questions it put
 * before the person, under the turn's last reply and whatever followed it in the
 * turn, so they read as the answer's own (VANW-151).
 */
function thingsUnderAnswers(rows: readonly MarkedRow[], conversation: Conversation | undefined, standing: Standing | undefined): MarkedRow[] {
  const replyTurn = new Map<string, string>();
  for (const e of conversation?.entries ?? []) if (e.kind === 'text') replyTurn.set(e.id, e.turn);
  // A turn with no answer keeps what it made where it was made.
  const answered = new Set(rows.flatMap((r) => (r.kind === 'message' && r.role === 'assistant' && r.showMeta ? [replyTurn.get(r.id)] : r.kind === 'assistant-meta' ? [replyTurn.get(r.id.slice('assistant-meta:'.length))] : [])));
  const gathers = (row: MarkedRow): row is MadeRow => row.kind === 'made' && row.thing.says === undefined && answered.has(row.turn);
  const made = new Map<string, MadeRow[]>();
  for (const row of rows) if (gathers(row)) made.set(row.turn, [...(made.get(row.turn) ?? []), row]);
  const things = new Map<string, readonly TimelineRow[]>();
  for (const turn of conversation?.turns ?? []) {
    if (!turn.ended) continue;
    const chips = madeThingsOf(turn.id, made.get(turn.id) ?? []);
    const after = turn.things ? [...readRowOf(turn.id, turn.ended.at, turn.things), ...(standing?.under(turn.id) ?? [])] : [];
    // Chips with nothing under them close the answer, so what comes next stands clear of them.
    things.set(turn.id, [...chips.map((row) => (after.length ? row : { ...row, last: true as const })), ...after]);
  }
  if (!things.size) return [...rows];
  const out: MarkedRow[] = [];
  let owed: readonly TimelineRow[] = [];
  for (const row of rows) {
    if (gathers(row)) continue;
    if (owed.length && endsTurn(row)) {
      out.push(...owed);
      owed = [];
    }
    out.push(row);
    if (row.kind === 'message' && row.role === 'assistant' && row.showMeta) owed = things.get(replyTurn.get(row.id) ?? '') ?? [];
    if (row.kind === 'assistant-meta') {
      const turn = replyTurn.get(row.id.slice('assistant-meta:'.length));
      if (turn && !owed.length) owed = things.get(turn) ?? [];
    }
  }
  return [...out, ...owed];
}

/** Whether the turn's newest row already shows Sprout at work, apart from its steps: a reply arriving, a question waiting. */
function activityShows(last: Entry | undefined, turn: string): boolean {
  if (!last) return false;
  if (last.kind === 'text') return last.turn === turn;
  if (last.kind === 'ask') return last.answer === undefined;
  // A subagent at work, and a slow call, show on their cards.
  if (isSubagentCall(last) || isCardCall(last)) return last.turn === turn && last.ended === undefined;
  return false;
}

const isRecord = (value: unknown): value is object => typeof value === 'object' && value !== null;

function sameFields(a: object, b: object, same: (x: unknown, y: unknown) => boolean): boolean {
  const mine = Object.entries(a);
  const theirs = new Map<string, unknown>(Object.entries(b));
  return mine.length === theirs.size && mine.every(([key, value]) => theirs.has(key) && same(value, theirs.get(key)));
}

/** An item of a list, and a small record in it, field by field. */
const sameEntry = (x: unknown, y: unknown): boolean => Object.is(x, y) || (isRecord(x) && isRecord(y) && sameFields(x, y, (p, q) => Object.is(p, q) || (isRecord(p) && isRecord(q) && sameFields(p, q, Object.is))));

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((item, index) => sameEntry(item, b[index]));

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
