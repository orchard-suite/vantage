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
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { AskCard, Explained, StepCard } from '../../../hub/src/tracking/questions.ts';
import { ChatMarkdown } from '../chat/markdown/chat-markdown.tsx';
import { cardBox } from '../../../hub/src/tracking/card-box.ts';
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

/** Why only the person can do a step, as its row says it. */
const NEEDS: Readonly<Record<NonNullable<StepCard['needs']>, string>> = { 'sign-in': 'Needs your sign-in', act: 'The hub keeps this act for people', secret: 'A secret only you hold', hands: 'Only your hands can do it' };

/** Where a step's typed secret is sent: beside where its answer goes. */
const secretApi = (api: string): string => api.replace(/\/answer$/, '/secret');

/**
 * The box a step that asks for a secret takes it in (VAN-2044). The value
 * is read from the box only as it is sent and is cleared after; it goes to
 * a store outside the item, and nothing the page keeps holds it.
 */
function SecretEntry({ busy, onStore }: { readonly busy: boolean; readonly onStore: (value: string) => Promise<boolean> }) {
  const box = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(false);
  const store = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    const el = box.current;
    if (!el?.value) return;
    if (!(await onStore(el.value))) return;
    el.value = '';
    setTyped(false);
  };
  return (
    <form className="iq-secret" onSubmit={(e) => void store(e)}>
      <input ref={box} className="field" type="password" autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" maxLength={20000} aria-label="The secret" placeholder="Type or paste it here" onChange={(e) => setTyped(!!e.currentTarget.value)} />
      <button className="btn primary sm" disabled={busy || !typed}>
        <Icon name="lock" size={14} />
        Store it
      </button>
      <span className="iq-said">It goes to a vault, never into this item, its history, or a conversation. Only the person whose agent asked can read it there, for a short time.</span>
    </form>
  );
}

/**
 * Every step a job needs from its person, as one card (VAN-3188): a row
 * for each, with its words, why only the person can do it, and its own
 * buttons. I did it ends that step, with the box below as its note; I
 * cannot sends the box as why. A step that is an act a person may grant
 * their agents offers that too: the grant, and the step answered so its
 * agent takes the act itself from then on.
 */
function StepList({ card, onDone }: { readonly card: AskCard & { readonly steps: readonly StepCard[] }; readonly onDone?: ((said: string) => void) | undefined }) {
  const w = useWrite();
  const [gone, setGone] = useState<readonly string[]>([]);
  const [note, setNote] = useState('');
  const words = note.trim();
  const did = card.choices[0]?.label ?? 'I did it';
  const open = card.steps.filter((s) => !gone.includes(s.id));
  // A step that is not the last goes from the card; the last ends the card as any answer does.
  const answer = (s: StepCard, body: Record<string, unknown>, said: string, api: string = card.api): Promise<boolean> => {
    const last = open.every((x) => x.id === s.id);
    const after = last ? (onDone ? () => onDone(`${said}${card.outcome ? ` ${card.outcome.after}` : ''}`) : undefined) : () => {
      setNote('');
      setGone((g) => [...g, s.id]);
    };
    return w.run('POST', api, { question: s.id, ...body }, after);
  };
  const grant = async (s: StepCard): Promise<void> => {
    if (!s.act) return;
    const words = s.act.words;
    if (await w.run('POST', '/api/v1/grants', { act: s.act.act }, () => undefined)) await answer(s, { text: `I granted my agents this act once: ${words}. Take it yourself now, and from now on.` }, 'Granted to your agents.');
  };
  return (
    <div className="iq-steps">
      <ol className="iq-list">
        {open.map((s) => (
          <li key={s.id} className="iq-step">
            <ChatMarkdown text={s.text} lineBreaks />
            {s.needs || s.late ? (
              <p className="iq-need">
                {s.needs ? NEEDS[s.needs] : null}
                {s.late ? `${s.needs ? '. ' : ''}New since your last steps: ${s.late}` : null}
              </p>
            ) : null}
            {s.needs === 'secret' ? <SecretEntry busy={w.busy} onStore={(value) => answer(s, { value }, 'Stored where only the asker can read it.', secretApi(card.api))} /> : null}
            <span className="iq-acts">
              {s.act ? (
                <button type="button" className="btn sm" disabled={w.busy} title={`Your agents may ${s.act.words} from now on, and each time is written down. Revoke it in Settings.`} onClick={() => void grant(s)}>
                  Let my agents do this
                </button>
              ) : null}
              <button type="button" className="btn sm" disabled={w.busy || !words} onClick={() => void answer(s, { text: words }, 'Sent why you cannot.')}>
                I cannot
              </button>
              {s.needs === 'secret' ? null : (
                <button type="button" className="btn primary sm" disabled={w.busy} onClick={() => void answer(s, { option: did, ...(words ? { text: words } : {}) }, 'Marked as done.')}>
                  {did}
                </button>
              )}
            </span>
          </li>
        ))}
      </ol>
      <div className="iq-box">
        <textarea className="field" rows={1} maxLength={4000} aria-label={cardBox(card)} placeholder={cardBox(card)} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        <span className="iq-said">This box is a note that goes with the next step you press. If you cannot do one, say why here and press I cannot.</span>
        {card.silent ? <p className="iq-silent">{card.silent}</p> : null}
        <WriteError text={w.error} />
      </div>
    </div>
  );
}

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
  const box = cardBox(card, picked);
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
      {card.steps?.length ? <StepList card={{ ...card, steps: card.steps }} onDone={onDone} /> : null}
      {card.steps?.length ? null : (
        <>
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
                {approval ? (card.choices.some((c) => c.note === 'needed') ? 'This box is a note that goes with your choice.' : 'A choice sends as soon as you pick it. To send a note with it, write the note here first.') : step ? 'This box is a note that goes with it. If you cannot do it, say why here.' : 'This box is your answer.'}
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
        </>
      )}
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
