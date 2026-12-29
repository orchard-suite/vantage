/**
 * How Sprout's chat draws a conversation: the steps it shows, what a
 * finished turn folds, and what a screen reader hears. A person's own is on Your Sprout, under Engine and
 * tools; an admin sets the default for everyone on General.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { CHAT_ALOUD_WORDS, CHAT_FOLDS_WORDS, CHAT_TOOLS_WORDS } from '../../../hub/src/sprout/chat-view.ts';
import { Row, Sec } from '../kit/settings.tsx';
import { Mark, Radios, type Choice, type Saver } from './prefs-kit.tsx';

type Prefs = Pick<ViewOf<'prefs'>, 'prefs' | 'sources' | 'tier'>;

const TOOL_CHOICES: readonly Choice[] = [
  ['showAll', CHAT_TOOLS_WORDS.showAll, 'Every step. Once the turn ends, they fold into one line.'],
  ['hideSuccessful', CHAT_TOOLS_WORDS.hideSuccessful, 'Only the steps that failed.'],
  ['hideAll', CHAT_TOOLS_WORDS.hideAll, "No steps. Sprout's notes along the way still show."],
  ['zen', CHAT_TOOLS_WORDS.zen, "Your messages and Sprout's answers. While Sprout works, its newest line shows."],
];

const FOLD_CHOICES: readonly Choice[] = [
  ['notes', CHAT_FOLDS_WORDS.notes, "The steps, and Sprout's short notes between them. Answers stay in view."],
  ['steps', CHAT_FOLDS_WORDS.steps, 'The steps. Every reply stays in view.'],
  ['off', CHAT_FOLDS_WORDS.off, 'The whole turn stays open.'],
];

const ALOUD_CHOICES: readonly Choice[] = [
  ['status', CHAT_ALOUD_WORDS.status, 'When Sprout starts, needs you, and ends: "Working", "Needs your input", "Done".'],
  ['messages', CHAT_ALOUD_WORDS.messages, 'Also each message Sprout finishes on its way to the answer.'],
  ['everything', CHAT_ALOUD_WORDS.everything, 'Also each step as Sprout takes it, such as a search or a read.'],
];

/** How Sprout's chat draws a conversation, in the dock and on Sprout's page. */
export function Chat({ m, s }: { readonly m: Prefs; readonly s: Saver }) {
  return (
    <Sec id="chat" title="Chat" lead="How Sprout's conversations show, in the dock and on Sprout's page.">
      <Row label="Steps in the chat" small="The searches, reads, and changes Sprout makes on its way to an answer. Questions, approvals, what Sprout made, and errors always show." mark={<Mark m={m} s={s} name="sprout.tools" />}>
        <Radios s={s} name="sprout.tools" label="Steps in the chat" choices={TOOL_CHOICES} current={m.prefs['sprout.tools']} />
      </Row>
      <Row label="When a turn ends" small="What folds behind the line that says how long Sprout worked. One press opens it." mark={<Mark m={m} s={s} name="sprout.fold" />}>
        <Radios s={s} name="sprout.fold" label="When a turn ends" choices={FOLD_CHOICES} current={m.prefs['sprout.fold']} />
      </Row>
      <Row label="What a screen reader hears" small="How much is read aloud while Sprout works. The final answer is not read out: you find it in the conversation." mark={<Mark m={m} s={s} name="sprout.aloud" />}>
        <Radios s={s} name="sprout.aloud" label="What a screen reader hears" choices={ALOUD_CHOICES} current={m.prefs['sprout.aloud']} />
      </Row>
    </Sec>
  );
}
