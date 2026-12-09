/**
 * A question on an item, drawn with the chat's question card (VAN-3142):
 * its title and why it is asked now above the card (VAN-3147), then the
 * same card Sprout asks with, its words, its choices with their lines, the
 * asker's pick marked as the chat's asking tool marks it, and the pick's
 * reason under the choices; digits 1 to 9 pick. A single choice sends as soon as it is
 * picked; several picks, or the reader's own words in the box below, send
 * with Send. The box is always open, so a question with no choices asks in
 * words.
 */
import { useMemo, useState, type FormEvent } from 'react';
import type { AskCard } from '../../../hub/src/tracking/questions.ts';
import { QuestionPanel } from '../chat/composer/question-panel.tsx';
import type { PendingQuestion } from '../chat/composer/pending-questions.ts';
import { normalizeSelectedOptionValues, setPendingUserInputCustomAnswer, togglePendingUserInputOptionSelection, type PendingUserInputDraftAnswer } from '../chat/composer/pending-user-input.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';

/** How the card marks the asker's pick, as the chat's asking tool does. */
const PICK = ' (Recommended)';

export function ItemQuestion({ card, onDone }: { readonly card: AskCard; readonly onDone?: (said: string) => void }) {
  const w = useWrite();
  const question = useMemo<PendingQuestion>(
    () => ({ id: card.id ?? 'question', header: card.why ? 'Question' : card.header, question: card.text, multiSelect: card.multi, options: card.choices.map((c) => ({ label: c.pick ? `${c.label}${PICK}` : c.label, description: c.line })) }),
    [card],
  );
  const labelOf = useMemo(() => new Map(card.choices.map((c) => [c.pick ? `${c.label}${PICK}` : c.label, c.label])), [card]);
  const [draft, setDraft] = useState<PendingUserInputDraftAnswer | undefined>(undefined);
  const words = draft?.customAnswer?.trim() ?? '';
  const picks = words ? [] : normalizeSelectedOptionValues(question, draft?.selectedOptionValues).map((v) => labelOf.get(v) ?? v);

  // Words take the place of a pick, as in the chat.
  const send = (chosen: readonly string[], said: string): void => {
    if (!chosen.length && !said) return;
    const body = { ...(card.id ? { question: card.id } : {}), ...(said ? { text: said } : card.multi ? { options: chosen } : { option: chosen[0] }) };
    const text = `${said ? 'Answered in your words.' : `Answered: ${chosen.join(', ')}.`}${card.outcome ? ` ${card.outcome.after}` : ''}`;
    // A page that says what happened reads itself again; else the write reads the page.
    void w.run('POST', card.api, body, onDone ? () => onDone(text) : undefined);
  };
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    send(picks, words);
  };
  const pick = card.choices.find((c) => c.pick && c.because);
  return (
    <div className="iq">
      {card.why ? (
        <div className="iq-head">
          <h2 className="iq-h">{card.header}</h2>
          <p className="iq-why">
            <b>Why now:</b> {card.why}
          </p>
        </div>
      ) : null}
      <QuestionPanel
        questions={[question]}
        answers={draft ? { [question.id]: draft } : {}}
        questionIndex={0}
        responding={w.busy}
        onToggleOption={(_, value) => {
          setDraft((d) => togglePendingUserInputOptionSelection(question, d, value));
          return true;
        }}
        onAdvance={() => send(picks, '')}
      />
      {pick ? (
        <p className="iq-because">
          <b>Why {pick.label}:</b> {pick.because}
        </p>
      ) : null}
      <form className="iq-box" onSubmit={submit}>
        <textarea
          className="field"
          rows={2}
          maxLength={4000}
          aria-label="Or answer in your own words"
          placeholder={card.choices.length ? 'Or answer in your own words' : 'Your answer'}
          value={draft?.customAnswer ?? ''}
          onChange={(e) => {
            // The updater may run after the event, when React has cleared currentTarget.
            const value = e.currentTarget.value;
            setDraft((d) => setPendingUserInputCustomAnswer(question, d, value));
          }}
        />
        <div className="iq-foot">
          {card.outcome ? <span className="iq-said">{card.outcome.before}</span> : null}
          <button className="btn primary sm" disabled={w.busy || (!words && !(card.multi && picks.length))}>
            Send
          </button>
        </div>
        <WriteError text={w.error} />
      </form>
    </div>
  );
}
