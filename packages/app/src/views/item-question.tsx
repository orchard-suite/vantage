/**
 * A question on an item, drawn with the chat's question card (VAN-3142):
 * its title, what led to it, and why it is asked now above the card
 * (VAN-3147, VAN-0014), then the
 * same card Sprout asks with, its words, its choices with their lines, the
 * asker's pick marked as the chat's asking tool marks it, and the pick's
 * reason under the choices; digits 1 to 9 pick. A single choice sends as soon as it is
 * picked; several picks, or the reader's own words in the box below, send
 * with Send. The box is always open, so a question with no choices asks in
 * words. A choice says what picking it starts where the choices differ in
 * that; where they all start the same thing, the line by Send says it once.
 * The last line says what stays stuck with no answer.
 *
 * An approval is the same card (VAN-0014 point 11): a choice is the
 * answer, words alone decide nothing and go with a choice as its note, a
 * choice that needs words waits for them, and a choice only the owning
 * system can take opens it there.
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
  // What picking a choice starts is on the choice only when the choices differ in it.
  const differ = new Set(card.choices.map((c) => c.then ?? '')).size > 1;
  const question = useMemo<PendingQuestion>(
    () => ({ id: card.id ?? 'question', header: card.why ? 'Question' : card.header, question: card.text, multiSelect: card.multi, options: card.choices.map((c) => ({ label: c.pick ? `${c.label}${PICK}` : c.label, description: differ && c.then ? `${c.line} ${c.then}`.trim() : c.line })) }),
    [card, differ],
  );
  const goes = card.outcome?.before ?? card.then;
  const labelOf = useMemo(() => new Map(card.choices.map((c) => [c.pick ? `${c.label}${PICK}` : c.label, c.label])), [card]);
  const [draft, setDraft] = useState<PendingUserInputDraftAnswer | undefined>(undefined);
  const approval = card.kind === 'approval';
  // An approval's words are a note beside its choice; a question's words take the place of a pick, as in the chat.
  const [note, setNote] = useState('');
  const words = (approval ? note : (draft?.customAnswer ?? '')).trim();
  const picks = words && !approval ? [] : normalizeSelectedOptionValues(question, draft?.selectedOptionValues).map((v) => labelOf.get(v) ?? v);
  const picked = approval ? card.choices.find((c) => c.label === picks[0]) : undefined;
  const send = (chosen: readonly string[], said: string): void => {
    if (approval) {
      const c = card.choices.find((x) => x.label === chosen[0]);
      if (!c) return;
      if (c.href) return void window.open(c.href, '_blank', 'noopener');
      // A choice that needs words waits for them: Send takes both.
      if (c.note === 'needed' && !said) return;
      return void w.run('POST', card.api, { question: card.id, option: c.label, ...(said ? { text: said } : {}) }, onDone ? () => onDone(`${c.label}.`) : undefined);
    }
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
  const box = approval ? (picked?.note === 'needed' ? `Why ${picked.label.toLowerCase()}? Say it here, then Send` : 'A note to go with your choice') : card.choices.length ? 'Or answer in your own words' : 'Your answer';
  const pick = card.choices.find((c) => c.pick && c.because);
  return (
    <div className="iq">
      {card.why || card.before ? (
        <div className="iq-head">
          {card.why ? <h2 className="iq-h">{card.header}</h2> : null}
          {card.before ? (
            <p className="iq-why iq-led">
              <b>What led here:</b> {card.before}
            </p>
          ) : null}
          {card.why ? (
            <p className="iq-why">
              <b>Why now:</b> {card.why}
            </p>
          ) : null}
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
        onAdvance={() => send(picks, words)}
      />
      {pick ? (
        <p className="iq-because">
          <b>Why {pick.label}:</b> {pick.because}
        </p>
      ) : null}
      <form className="iq-box" onSubmit={submit}>
        <textarea
          className="field"
          rows={1}
          maxLength={4000}
          aria-label={box}
          placeholder={box}
          value={approval ? note : (draft?.customAnswer ?? '')}
          onChange={(e) => {
            // The updater may run after the event, when React has cleared currentTarget.
            const value = e.currentTarget.value;
            if (approval) return setNote(value);
            setDraft((d) => setPendingUserInputCustomAnswer(question, d, value));
          }}
        />
        <div className="iq-foot">
          {goes ? <span className="iq-said">{goes}</span> : null}
          <button className="btn primary sm" disabled={w.busy || (approval ? !picked || (picked.note === 'needed' && !words) : !words && !(card.multi && picks.length))}>
            Send
          </button>
        </div>
        {card.silent ? <p className="iq-silent">{card.silent}</p> : null}
        <WriteError text={w.error} />
      </form>
    </div>
  );
}
