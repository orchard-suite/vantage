/**
 * Sprout's own features: what an office chat needs that T3 Code, a coding
 * chat, never had (VAN-5042 point 20). Each has no upstream files, so it
 * names the record that decided it in their place, and the files here that
 * build it. A feature no record decides yet says so, and waits on one.
 *
 * `bun run t3-sync` reports them beside the upstream features: built when a
 * path it names is here, not built when none is, and wrong when a path it
 * names is gone, so the list is fixed in the same pass as the move.
 */

export interface OwnFeature {
  /** Never holds a slash, and never matches an upstream feature's id. */
  readonly id: string;
  /** What a person sees or does. */
  readonly name: string;
  /** The record that decided it, with its point when it has one; absent while no record decides it. */
  readonly record?: string;
  /** Why it waits, while no record decides it. */
  readonly undecided?: string;
  /** Files in this repository that build it, from its root. None: not built yet. */
  readonly ours: readonly string[];
}

export const AREA = "Sprout's own";

const NO_RECORD = 'No record decides it yet; the owner chooses whether Sprout builds it';

export const OWN: readonly OwnFeature[] = [
  { id: 'own.starters', name: 'Prompts to start from in an empty chat, for the work a person runs', record: 'VAN-5095', ours: ['packages/app/src/chat/thread/starters.tsx', 'packages/app/src/office/starters.ts'] },
  { id: 'own.prompt-block', name: 'A prompt written in a page or an answer has a button that starts a chat with it in a space the reader picks, once the reader has filled in its blanks, and a message of theirs copies as one', record: 'VAN-5099', ours: ['packages/render/src/doc-prompt.ts', 'packages/render/src/prompt-blanks.ts', 'packages/app/src/frame/prompt-run.tsx', 'packages/app/src/frame/prompt-picker.tsx', 'packages/app/src/frame/prompt-form.tsx', 'packages/app/src/frame/prompt-answer.ts', 'packages/app/src/frame/prompt-offers.tsx', 'packages/app/src/frame/prompt-things.tsx', 'packages/app/src/frame/prompt-spaces.ts', 'packages/app/src/chat/timeline/user-message-row.tsx'] },
  { id: 'own.sources', name: 'An answer names what it rests on, each as a link', record: 'VAN-5031', ours: ['packages/hub/src/sprout/instructions.ts'] },
  { id: 'own.share-answer', name: 'Share one answer with someone, without the conversation', undecided: NO_RECORD, ours: [] },
  { id: 'own.file-card', name: 'An office file Sprout opened or saved shows as a card, opens beside the chat, and undoes', record: 'VAN-5028', ours: [] },
  { id: 'own.send-card', name: 'An act that reaches other people waits on a Send card', record: 'ORC-0068', ours: ['packages/app/src/chat/timeline/held-act-row.tsx'] },
  { id: 'own.form-card', name: "An Orrery action's form opens in the chat with what the person said filled in, they finish and submit it there, and its run shows in the same card", record: 'VAN-5109', ours: ['packages/app/src/chat/timeline/form-row.tsx', 'packages/app/src/chat/timeline/form-frame.tsx', 'packages/hub/src/sprout/form.ts', 'packages/hub/src/sprout/form-tool.ts'] },
  { id: 'own.read-line', name: 'Each answer says what it rests on in one line, numbers its facts, and opens each source beside the chat; each key it names reads with its title', record: 'VAN-0005', ours: ['packages/app/src/chat/timeline/made.ts', 'packages/app/src/chat/timeline/sources.ts', 'packages/app/src/chat/timeline/sources-line.tsx', 'packages/app/src/chat/timeline/source-number.tsx', 'packages/app/src/chat/panel/source-pane.tsx', 'packages/hub/src/sprout/sources.ts', 'packages/hub/src/sprout/fact-marks.ts', 'packages/hub/src/sites/icons.ts', 'packages/hub/src/sprout/turn-things.ts', 'packages/hub/src/text/key-links.ts'] },
  { id: 'own.step-apps', name: 'A step wears the logo of the app it worked in, with a badge on one that failed, and a folded run of steps names its apps', record: 'VAN-5103', ours: ['packages/hub/src/sprout/apps.ts', 'packages/hub/src/sprout/watch/act-door.ts', 'packages/hub/src/sites/routes.ts', 'packages/app/src/chat/work-log/act-sentences.ts', 'packages/app/src/chat/timeline/source-icon.tsx', 'packages/app/src/chat/timeline/tool-activity-icon.tsx'] },
  { id: 'own.turn-cards', name: 'A thing an answer names that waits on the person shows its own question card under the answer', record: 'VAN-3142 point 4', ours: ['packages/app/src/chat/timeline/turn-asks-row.tsx', 'packages/hub/src/web/waiting-card.ts', 'packages/hub/src/sprout/turn-things.ts'] },
  { id: 'own.news-lines', name: 'What the hub woke the chief of staff with is one line for each thing, its words folded behind it; two or more between messages share one line, and a new one is named for a few seconds', record: 'VAN-5041 point 15', ours: ['packages/app/src/chat/timeline/news-rows.ts', 'packages/app/src/chat/timeline/update-rows.tsx', 'packages/app/src/chat/timeline/update-fold.ts', 'packages/app/src/chat/timeline/updates-row.tsx', 'packages/app/src/chat/timeline/use-new-update.ts', 'packages/hub/src/tracking/wake-words.ts'] },
  { id: 'own.chat-messages', name: "A message from another of the person's chats is a bubble where their own would be, folded to the sender's title and its first words, and a chat an agent names reads as its title", record: 'VAN-5100', ours: ['packages/app/src/chat/timeline/chat-message-row.tsx', 'packages/hub/src/sprout/chat-links.ts', 'packages/hub/src/sprout/chat-text.ts'] },
  { id: 'own.waiting-strip', name: 'A question its person talked past waits over the message box, and the minimap marks where it was asked', record: 'VAN-5041 point 15', ours: ['packages/app/src/chat/composer/waits-strip.tsx', 'packages/app/src/chat/timeline/use-asked.ts', 'packages/hub/src/sprout/asked.ts'] },
  { id: 'own.snooze-ask', name: 'A question can be put off until a time, and it folds to one line that brings it back', record: 'VAN-5041 point 15', ours: ['packages/app/src/chat/timeline/snooze-ask.tsx', 'packages/hub/src/desk/snooze.ts'] },
  { id: 'own.made-card', name: 'What Sprout made is a chip under the answer to open beside the chat, undo, or keep in a space', record: 'VAN-5042 point 11', ours: ['packages/app/src/chat/timeline/made-row.tsx', 'packages/app/src/chat/timeline/made.ts', 'packages/app/src/lib/thing-drag.ts'] },
  { id: 'own.fold-choice', name: 'Pick what a finished turn folds: its steps and notes, its steps alone, or nothing', record: 'VAN-5086', ours: ['packages/hub/src/sprout/chat-view.ts', 'packages/app/src/chat/timeline/turn-folds.ts', 'packages/app/src/views/prefs-chat.tsx'] },
  { id: 'own.cut-turn', name: 'The turn a limit cut short waits on a card over the message box, through what is said after it, and Keep going goes on with that turn', record: 'VAN-5094', ours: ['packages/app/src/chat/composer/limit-card.tsx', 'packages/hub/src/sprout/cut.ts', 'packages/hub/src/sprout/resume.ts'] },
  { id: 'own.dock', name: 'A dock beside every page, a pill that opens it, and one chat for each thing asked about', record: 'VAN-5042 points 1 to 3', ours: ['packages/app/src/frame/dock.tsx', 'packages/app/src/frame/dock-header.tsx', 'packages/app/src/frame/conversation-menu.tsx', 'packages/app/src/frame/long-press.ts', 'packages/app/src/frame/dock-store.ts', 'packages/app/src/frame/thing-chat.ts'] },
  { id: 'own.chief', name: 'One conversation a day, where Sprout is the chief of staff', record: 'VAN-5042 point 5', ours: ['packages/app/src/frame/dock-store.ts', 'packages/app/src/chat/list/sections.ts', 'packages/app/src/frame/use-chief-news.ts', 'packages/app/src/frame/chief-news.tsx', 'packages/app/src/frame/ask-chief.tsx', 'packages/app/src/widgets/sprout.tsx', 'packages/app/src/chat/hand-in/use-agreed-send.ts', 'packages/hub/src/sprout/chief-news.ts'] },
  { id: 'own.hand-over', name: 'Ask on a card hands its thing to the open conversation; an ask about many goes to the chief of staff', record: 'VAN-5042 point 7', ours: ['packages/app/src/frame/sprout-start.tsx'] },
  { id: 'own.hand-in', name: 'A link from another app asks, as a question card, whether to send the email, page, or item it points at; the message shows it as a card', record: 'VAN-5076', ours: ['packages/app/src/chat/hand-in/hand-in.ts', 'packages/app/src/chat/hand-in/point-tiles.tsx', 'packages/hub/src/go/acts.ts'] },
  { id: 'own.page-acts', name: 'Sprout reads the page beside it and marks, scrolls, or filters it', record: 'VAN-5042 point 10', ours: ['packages/app/src/frame/page-sprout.ts'] },
  { id: 'own.ask-passage', name: 'Select a passage of a page and ask Sprout about it', record: 'VAN-5021', ours: ['packages/app/src/frame/page-cite.tsx'] },
  { id: 'own.comments', name: "A person's comments on a page show as one card: each with its part, a picture of it, and what came of it, down to the work it became", record: 'VAN-5068', ours: ['packages/app/src/frame/comments/sent-message.tsx', 'packages/app/src/frame/comments/rows.tsx', 'packages/hub/src/page-comments/work.ts'] },
  { id: 'own.admin-note', name: 'A note from the people who run Sprout stands in a chat as theirs, with its link', record: 'VAN-5021 point 19', ours: ['packages/app/src/chat/timeline/note-row.tsx', 'packages/hub/src/sprout/admin/tell.ts'] },
  { id: 'own.first-day', name: "A welcome and things to try, the organization's own, the first time a person opens Sprout", record: 'VAN-5021 point 19', ours: ['packages/app/src/chat/thread/first-day.ts'] },
  { id: 'own.ask-more', name: 'A person at a limit asks for more from where it stopped them', record: 'VAN-5021 point 19', ours: ['packages/app/src/chat/thread/ask-more.ts', 'packages/hub/src/sprout/admin/asks.ts'] },
  { id: 'own.about', name: 'A conversation opened from a card shows the card it came from', record: 'VAN-5039', ours: ['packages/app/src/chat/timeline/about-row.tsx'] },
  { id: 'own.mark', name: "A chat opened on an item shows its kind and whose move it is on its row, its job and item on the row's card, in the dock, and on its last line; the item has a line back to it", record: 'VAN-5087', ours: ['packages/hub/src/sprout/marks.ts', 'packages/hub/src/sprout/mark-shape.ts', 'packages/app/src/chat/list/mark.ts', 'packages/app/src/chat/list/turn-mark.tsx', 'packages/app/src/chat/thread/chat-end.tsx', 'packages/app/src/views/item-chats.tsx'] },
  { id: 'own.turns', name: "Each space of the list is ordered by whose move it is, what works by itself folds into one dim line, and one press settles all that is done", record: 'VAN-5087', ours: ['packages/app/src/chat/list/turns.ts', 'packages/app/src/chat/list/use-space-groups.ts'] },
  { id: 'own.moved', name: 'A line where another copy of the engine took over a turn', record: 'VAN-5033 point 7', ours: ['packages/app/src/chat/timeline/moved.ts'] },
  { id: 'own.host', name: "A chat runs on a machine of its person's own, says where it runs, and says when it waits on the machine", record: 'ORC-0077', ours: ['packages/app/src/chat/composer/runs-on.tsx', 'packages/app/src/chat/timeline/status-line.logic.ts'] },
  { id: 'own.tool-card', name: "A slow tool's calls share one live card: the running call in front with its time and Stop, each answer's rows in a grid to keep as Excel", record: 'ORC-0085', ours: ['packages/app/src/chat/timeline/tool-card-row.tsx', 'packages/app/src/chat/timeline/tool-card.ts', 'packages/app/src/chat/timeline/tool-card-grid.tsx', 'packages/app/src/chat/timeline/tool-card-drawer.tsx', 'packages/hub/src/sprout/tool-progress.ts', 'packages/hub/src/sprout/tool-rows.ts'] },
  { id: 'own.run-panel', name: "A started card becomes the run's live panel: its state, each Done when line as it is proven, its questions and Sends to answer there, and a note box; while its builder works, how the work has gone as one lane of stretches, what it does now, and Watch it work, which opens the builder beside the chat; each message a person writes tells Sprout how their runs stand", record: 'ORC-0069', ours: ['packages/app/src/chat/timeline/run-panel.tsx', 'packages/app/src/chat/timeline/builder-now.tsx', 'packages/app/src/chat/timeline/watch-context.ts', 'packages/app/src/chat/work-log/step-words.ts', 'packages/app/src/chat/work-log/own-tool-sentences.ts', 'packages/app/src/views/item-run-waits.tsx', 'packages/hub/src/sprout/run-waits.ts', 'packages/hub/src/sprout/runs-told.ts'] },
  { id: 'own.builder-pulse', name: "A builder's conversation shows how its work has gone under its title: each stretch it worked, each wait folded, and a press that lists them, with no word of money", record: 'VAN-5106', ours: ['packages/app/src/chat/thread/builder-pulse.tsx', 'packages/app/src/kit/stretches.tsx', 'packages/app/src/kit/stretch-words.ts', 'packages/hub/src/sprout/stretches.ts', 'packages/hub/src/api/stretches.ts'] },
  { id: 'own.started-work', name: "A chat's line says when the work it started needs its person, runs, or is done, its hover card names each, and opening it goes to that work's card; the chat's Lineage lists each builder it started", record: 'ORC-0069', ours: ['packages/hub/src/sprout/started-work.ts', 'packages/app/src/chat/timeline/use-work-reveal.ts', 'packages/hub/src/sprout/builders.ts', 'packages/app/src/chat/details/use-builders.ts'] },
  { id: 'own.face', name: "Sprout's face, one drawing for each state", record: 'VAN-5025', ours: ['packages/app/src/frame/sprout-face.tsx'] },
  { id: 'own.tune', name: 'Tune, at the top of every chat, opens the pages where a person shapes their Sprout; a change Sprout made there for them shows as a line with Undo', record: 'VAN-5096', ours: ['packages/app/src/frame/tune-button.tsx', 'packages/app/src/chat/timeline/tuned-row.tsx', 'packages/hub/src/cards/told.ts'] },
  { id: 'own.voice-line', name: 'A draft names the writing voice it used and why, and one press changes it', record: 'VAN-5097', ours: ['packages/app/src/chat/timeline/voice-line.tsx', 'packages/hub/src/voice/message.ts'] },
  { id: 'own.thumbs', name: 'A thumbs up and a thumbs down under each answer, and what people correct Sprout on, kept as kinds with no name and no quote', record: 'ORC-4024', ours: ['packages/app/src/chat/timeline/rating-controls.tsx', 'packages/hub/src/sprout/corrections.ts'] },
  { id: 'own.old-items', name: "The chief of staff brings a person's own old work back up where their message is about it", record: 'VAN-5042 point 5', ours: ['packages/hub/src/sprout/old-items.ts'] },
  { id: 'own.tidy', name: 'The hub puts away a chat once its step is over, chats nobody touched for three days, and each chief of staff chat once its day ends, says so once with Undo, and labels each one it put away', record: 'VAN-5087', ours: ['packages/hub/src/sprout/tidy.ts', 'packages/hub/src/sprout/chat-step.ts', 'packages/hub/src/models/chats.ts', 'packages/app/src/chat/list/put-away.tsx'] },
];

export type OwnState = 'have' | 'missing' | 'undecided';

export interface OwnStatus {
  readonly id: string;
  readonly name: string;
  readonly record?: string;
  readonly state: OwnState;
  readonly why?: string;
  readonly ours: readonly string[];
  /** Paths it names that are not here: the list is wrong until they are fixed. */
  readonly gone: readonly string[];
}

/** Each feature's state, from the paths that are here. */
export function ownStatus(features: readonly OwnFeature[], exists: (path: string) => boolean): OwnStatus[] {
  return features.map((f) => {
    const gone = f.ours.filter((p) => !exists(p));
    const state: OwnState = f.ours.length > gone.length ? 'have' : f.record ? 'missing' : 'undecided';
    return { id: f.id, name: f.name, ...(f.record ? { record: f.record } : {}), state, ...(f.undecided ? { why: f.undecided } : {}), ours: f.ours, gone };
  });
}
