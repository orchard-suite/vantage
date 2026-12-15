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
 *
 * A card has three ways out (VAN-0014 point 6), and each says what it
 * does. Answer: the box says it is the answer, beside Send. Explain: one
 * press has the agent working the item, or Sprout, write on the card what
 * this is, what happened since the reader last acted, and what each answer
 * does; the card looks for the words until they are there, and the
 * question stays open. Something
 * else: hands the item to Sprout's conversation, where the reader says what
 * they want in their own words; the question stays open there too.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { AskCard, Explained } from '../../../hub/src/tracking/questions.ts';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { dock as shared, type DockStore } from '../frame/dock-store.ts';
import { Icon } from '../kit/icon.tsx';
import { send as post } from '../lib/api.ts';
import { QuestionPanel } from '../chat/composer/question-panel.tsx';
import type { PendingQuestion } from '../chat/composer/pending-questions.ts';
import { normalizeSelectedOptionValues, setPendingUserInputCustomAnswer, togglePendingUserInputOptionSelection, type PendingUserInputDraftAnswer } from '../chat/composer/pending-user-input.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';

/** How often the card asks whether its explanation is written, and how many times before it stops asking. */
const LOOK_MS = 2_000;
const LOOKS = 90;

/** How the card marks the asker's pick, as the chat's asking tool does. */
const PICK = ' (Recommended)';

export function ItemQuestion({ card, onDone, dock = shared }: { readonly card: AskCard; readonly onDone?: (said: string) => void; readonly dock?: DockStore }) {
  const w = useWrite();
  // What picking a choice starts is on the choice only when the choices differ in it.
  const differ = new Set(card.choices.map((c) => c.then ?? '')).size > 1;
  const question = useMemo<PendingQuestion>(
    () => ({ id: card.id ?? 'question', header: card.step ? 'Step' : card.why ? 'Question' : card.header, question: card.text, multiSelect: card.multi, options: (card.step ? [] : card.choices).map((c) => ({ label: c.pick ? `${c.label}${PICK}` : c.label, description: differ && c.then ? `${c.line} ${c.then}`.trim() : c.line })) }),
    [card, differ],
  );
  const goes = card.outcome?.before ?? card.then;
  const labelOf = useMemo(() => new Map(card.choices.map((c) => [c.pick ? `${c.label}${PICK}` : c.label, c.label])), [card]);
  const [draft, setDraft] = useState<PendingUserInputDraftAnswer | undefined>(undefined);
  const approval = card.kind === 'approval';
  // Explain is a press of its own: it answers nothing, so the card stays as it is and shows what came back.
  const ex = useWrite();
  const [told, setTold] = useState<Explained | undefined>(undefined);
  const explained = told ?? card.explained;
  const ways = card.ways;
  // Whoever writes it does so apart from the press, so the card looks until the words are there, then stops.
  const writing = explained?.writing;
  useEffect(() => {
    if (!writing || !ways) return;
    let looks = 0;
    const timer = setInterval(() => {
      if (++looks >= LOOKS) clearInterval(timer);
      void post<Explained>('GET', `${ways.explain}?card=${encodeURIComponent(card.id ?? '')}`)
        .then((now) => {
          if (now.text || now.failed) setTold(now);
        })
        .catch(() => undefined);
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [writing, ways, card.id]);
  // An approval's words are a note beside its choice; a question's words take the place of a pick, as in the chat.
  const [note, setNote] = useState('');
  const words = (approval ? note : (draft?.customAnswer ?? '')).trim();
  // A step's words go with its one choice as a note; alone, they say why it cannot be done (VAN-3188).
  const step = card.step === true;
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
  // A step ends two ways (VAN-3188): done, with the box as a note, or not done, with the box saying why.
  const did = card.choices[0]?.label;
  const stepDone = (done: boolean): void => {
    if (!done && !words) return;
    const body = { ...(card.id ? { question: card.id } : {}), ...(done && did ? { option: did } : {}), ...(words ? { text: words } : {}) };
    void w.run('POST', card.api, body, onDone ? () => onDone(`${done ? 'Marked as done.' : 'Sent why you cannot.'}${card.outcome ? ` ${card.outcome.after}` : ''}`) : undefined);
  };
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (step) return stepDone(true);
    send(picks, words);
  };
  const box = approval ? (picked?.note === 'needed' ? `Why ${picked.label.toLowerCase()}? Say it here, then Send` : 'A note to go with your choice') : step ? 'A note to go with it, or why you cannot do it' : card.choices.length ? 'Or answer in your own words' : 'Your answer';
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
          <span className="iq-said">
            {approval ? 'This box is a note that goes with your choice.' : step ? 'This box is a note that goes with it. If you cannot do it, say why here.' : 'This box is your answer.'}
            {goes ? ` ${goes}` : ''}
          </span>
          {step ? (
            <span className="iq-acts">
              <button type="button" className="btn sm" disabled={w.busy || !words} onClick={() => stepDone(false)}>
                I cannot
              </button>
              <button className="btn primary sm" disabled={w.busy}>
                {did}
              </button>
            </span>
          ) : (
            <button className="btn primary sm" disabled={w.busy || (approval ? !picked || (picked.note === 'needed' && !words) : !words && !(card.multi && picks.length))}>
              Send
            </button>
          )}
        </div>
        {card.silent ? <p className="iq-silent">{card.silent}</p> : null}
        <WriteError text={w.error} />
      </form>
      {ways ? (
        <div className="iq-ways">
          {explained?.text ? (
            <div className="iq-explained" role="status">
              <b>{explained.by === 'agent' ? 'Explained by the agent that asked' : 'Explained by Sprout'}</b>
              <p>{explained.text}</p>
              <span>The question is still open. Answer above when you are ready.</span>
            </div>
          ) : explained?.writing ? (
            <p className="iq-explained" role="status">
              {explained.writing === 'agent' ? `The agent working on ${ways.item} is writing the explanation.` : 'Sprout is writing the explanation.'} It shows here when it is done, and the question stays open.
            </p>
          ) : explained?.failed ? (
            <p className="iq-explained" role="status">
              Sprout could not write the explanation. Press Explain to try again, or Something else to ask in your own words.
            </p>
          ) : null}
          <div className="iq-out">
            <span>Not ready to answer? Explain writes here what this means. Something else opens a chat about it. The question stays open.</span>
            <button type="button" className="btn sm" disabled={ex.busy || !!explained?.writing} title="Writes here what this is, what happened since you last acted, and what each answer does. The question stays open." onClick={() => void ex.run<Explained>('POST', ways.explain, { card: card.id }, (a) => setTold(a))}>
              {ex.busy || explained?.writing ? 'Explaining' : explained?.text ? 'Explain again' : 'Explain'}
            </button>
            <button
              type="button"
              className="btn sm"
              title="Opens Sprout on this, to say what you want in your own words. The question stays open."
              onClick={() => {
                // Leaving the card for a conversation counts against whoever wrote it; the conversation opens whether or not the count lands.
                void post('POST', ways.back, { card: card.id }).catch(() => undefined);
                dock.handOver(mentionSource(ways.item));
              }}
            >
              <Icon name="chat" size={14} />
              <span className="lbl">Something else</span>
            </button>
          </div>
          <WriteError text={ex.error} />
        </div>
      ) : null}
    </div>
  );
}
