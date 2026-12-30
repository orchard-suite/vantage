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
 * The last line says what stays stuck with no answer. A picture pasted,
 * dropped, or picked is an answer with no words needed, and goes with a
 * choice pressed while it is there (VAN-3065).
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
 *
 * On a card of steps Explain asks whether each step is still needed: the
 * hub checks each again, then whoever asked says why on the step's row,
 * or takes it back. The card says who is looking, then what was found,
 * what was taken back, and what is left, and reads itself again when that
 * is done.
 *
 * On an item's own page the card is short (VAN-3142 point 4): the page's one card
 * says the question as its sentence, each choice is a button, and one press
 * answers. "Other, in your words or a picture" opens the box. What led here, why now,
 * what each choice starts, what no answer does, Explain, and Something else
 * open with one press of "More about this", on the same card. The Inbox
 * and Today draw the card whole.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AskCard, CardChoice, Explained } from '../../../hub/src/tracking/questions.ts';
import type { Asked } from '../../../hub/src/web/item-acts.ts';
import { PlainWords } from './plain-words.tsx';
import { ChatMarkdown } from '../chat/markdown/chat-markdown.tsx';
import { afterSentence, cardBox } from '../../../hub/src/tracking/card-box.ts';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { dock as shared, type DockStore } from '../frame/dock-store.ts';
import { Icon } from '../kit/icon.tsx';
import { send as post } from '../lib/api.ts';
import { QuestionPanel } from '../chat/composer/question-panel.tsx';
import type { PendingQuestion } from '../chat/composer/pending-questions.ts';
import { normalizeSelectedOptionValues, setPendingUserInputCustomAnswer, togglePendingUserInputOptionSelection, type PendingUserInputDraftAnswer } from '../chat/composer/pending-user-input.ts';
import { PictureButton, PictureRow, usePictures } from '../frame/comments/pictures.tsx';
import { useActs } from '../lib/acts.tsx';
import { useDraft } from '../lib/draft.ts';
import { useWrite } from '../lib/write.ts';
import { askAt } from '../lib/anchor.ts';
import { KeptNote, WriteError } from '../kit/controls.tsx';
import { StepList } from './item-steps.tsx';
import { ItemStartCard } from './item-start-card.tsx';
import { FieldsQuestion } from './item-fields.tsx';
import { CardTop } from './item-card-top.tsx';

/** How often the card asks whether its explanation is written, and how many times before it stops asking. */
const LOOK_MS = 2_000;
const LOOKS = 90;

/** How the card marks the asker's pick, as the chat's asking tool does. */
const PICK = ' (Recommended)';

/** How an item's own page draws the card: short, under the page's one card (VAN-3142 point 4). */
export interface Short {
  /** The rest of the card is open: what led here, why now, what each choice starts, and the other two ways out. */
  readonly more: boolean;
  /** What the page's card says of the question in its own words, so the card does not say it again. */
  readonly said?: Asked | undefined;
  /** Where an approval's choices are drawn: the foot of the page's card. Without one they sit in the card. */
  readonly slot?: Element | null | undefined;
}

/** Whether a card holds anything a short card keeps behind "More about this". */
export function hasMore(card: AskCard): boolean {
  return !!(card.before || card.why || card.silent || card.ways || card.then || card.outcome || card.choices.some((c) => c.because || c.then || (card.kind === 'approval' && (c.line || c.note))));
}

type QuestionProps = { readonly card: AskCard; readonly onDone?: (said: string) => void; readonly dock?: DockStore; readonly short?: Short | undefined; /** What else the card's first line offers, at its end. */ readonly act?: ReactNode };

/** A question on an item, or a Start card, which asks for a press that starts new work rather than an answer. */
export function ItemQuestion(props: QuestionProps) {
  if (props.card.fields?.length) return <FieldsQuestion card={props.card} fields={props.card.fields} onDone={props.onDone} act={props.act} />;
  return props.card.start ? <ItemStartCard card={props.card} start={props.card.start} onDone={props.onDone} act={props.act} /> : <AskQuestion {...props} />;
}

function AskQuestion({ card, onDone, dock = shared, short, act }: QuestionProps) {
  const w = useWrite({ once: true });
  const bare = !!short;
  // What picking a choice starts is on the choice only when the choices differ in it.
  const differ = new Set(card.choices.map((c) => c.then ?? '')).size > 1;
  const question = useMemo<PendingQuestion>(
    () => ({ id: card.id ?? 'question', header: card.step ? 'Step' : card.why || bare ? 'Question' : card.header, question: card.text, multiSelect: card.multi, options: (card.step ? [] : card.choices).map((c) => ({ label: c.pick ? `${c.label}${PICK}` : c.label, description: differ && c.then ? `${c.line} ${c.then}`.trim() : c.line })) }),
    [card, differ, bare],
  );
  const goes = card.outcome?.before ?? card.then;
  const labelOf = useMemo(() => new Map(card.choices.map((c) => [c.pick ? `${c.label}${PICK}` : c.label, c.label])), [card]);
  const approval = card.kind === 'approval';
  // The words in the box are kept in this tab until they are sent, so a reload never takes them.
  const [typed, setTyped] = useDraft(`answer:${card.api}:${card.id ?? ''}`);
  const [draft, setDraft] = useState<PendingUserInputDraftAnswer | undefined>(() => (typed && !approval ? setPendingUserInputCustomAnswer(question, undefined, typed) : undefined));
  // Explain is a press of its own: it answers nothing, so the card stays as it is and shows what came back.
  const ex = useWrite();
  const [told, setTold] = useState<Explained | undefined>(undefined);
  const explained = told ?? card.explained;
  const ways = card.ways;
  const acts = useActs();
  const live = useRef(acts);
  live.current = acts;
  // A press on a card of steps changes its rows: once nobody is still writing, the card reads itself again and shows what it read.
  const shown = (now: Explained): void => {
    setTold(now);
    if (now.steps?.done) void live.current.refresh().then(() => setTold(undefined));
  };
  // Whoever writes it does so apart from the press, so the card looks until the words are there, then stops.
  const writing = explained?.writing;
  useEffect(() => {
    if (!writing || !ways) return;
    let looks = 0;
    const timer = setInterval(() => {
      if (++looks >= LOOKS) clearInterval(timer);
      void post<Explained>('GET', `${ways.explain}?card=${encodeURIComponent(card.id ?? '')}`)
        .then((now) => {
          if (now.steps) shown(now);
          else if (now.text || now.failed) setTold(now);
        })
        .catch(() => undefined);
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [writing, ways, card.id]);
  // An approval's words are a note beside its choice; a question's words take the place of a pick, as in the chat.
  const note = approval ? typed : '';
  const pics = usePictures('An answer');
  // An approval another system owns takes words alone.
  const takes = !approval || card.pictures === true;
  const showing = pics.all.length > 0;
  const withPics = showing ? { pictures: pics.all } : {};
  const busy = w.busy || pics.adding > 0;
  const words = (approval ? note : (draft?.customAnswer ?? '')).trim();
  // A step's words go with its one choice as a note; alone, they say why it cannot be done (VAN-3188).
  const step = card.step === true;
  const picks = words && !approval ? [] : normalizeSelectedOptionValues(question, draft?.selectedOptionValues).map((v) => labelOf.get(v) ?? v);
  const picked = approval ? card.choices.find((c) => c.label === picks[0]) : undefined;
  const answer = (body: Readonly<Record<string, unknown>>, after?: () => void): Promise<unknown> => w.run('POST', card.api, body, after).then((ok) => ok && setTyped(''));
  const send = (chosen: readonly string[], said: string): void => {
    if (approval) {
      const c = card.choices.find((x) => x.label === chosen[0]);
      if (!c) return;
      if (c.href) return void window.open(c.href, '_blank', 'noopener');
      // A choice that needs words waits for them: Send takes both.
      if (c.note === 'needed' && !said && !showing) return;
      return void answer( { question: card.id, option: c.label, ...(said ? { text: said } : {}), ...withPics }, onDone ? () => onDone(`${c.label}.`) : undefined);
    }
    if (!chosen.length && !said && !showing) return;
    const body = { ...(card.id ? { question: card.id } : {}), ...(said ? { text: said } : !chosen.length ? {} : card.multi ? { options: chosen } : { option: chosen[0] }), ...withPics };
    const text = `${said ? 'Answered in your words.' : !chosen.length ? 'Answered with your picture.' : `Answered: ${chosen.join(', ')}.`}${card.outcome ? ` ${card.outcome.after}` : ''}`;
    // A page that says what happened reads itself again; else the write reads the page.
    void answer( body, onDone ? () => onDone(text) : undefined);
  };
  // A step ends two ways (VAN-3188): done, with the box as a note, or not done, with the box saying why.
  const did = card.choices[0]?.label;
  const stepDone = (done: boolean): void => {
    if (!done && !words && !showing) return;
    const body = { ...(card.id ? { question: card.id } : {}), ...(done && did ? { option: did } : {}), ...(words || !done ? { text: words || 'I cannot do this. The picture shows why.' } : {}), ...withPics };
    void answer( body, onDone ? () => onDone(`${done ? 'Marked as done.' : 'Sent why you cannot.'}${card.outcome ? ` ${card.outcome.after}` : ''}`) : undefined);
  };
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (step) return stepDone(true);
    send(picks, words);
  };
  const box = cardBox(card, picked);
  const pick = card.choices.find((c) => c.pick && c.because);
  const valueOf = (c: CardChoice): string => (c.pick ? `${c.label}${PICK}` : c.label);
  const toggle = (c: CardChoice): void => setDraft((d) => togglePendingUserInputOptionSelection(question, d, valueOf(c)));
  // A short card's box opens when the reader asks for it, when a choice needs words, or when words are the only answer.
  const [other, setOther] = useState(typed !== '');
  const field = useRef<HTMLTextAreaElement>(null);
  const boxOpen = !short || (approval ? picked?.note === 'needed' || (short.more && card.choices.some((c) => c.note)) || typed !== '' : other || card.multi || !card.choices.length);
  const asked = approval ? picked?.label : other;
  useEffect(() => {
    if (short && asked) field.current?.focus();
  }, [short, asked]);
  // One press answers (VAN-3142 point 4): a choice that needs words opens the box for them first, and several picks wait for Send.
  const choose = (c: CardChoice): void => {
    if (approval && c.note === 'needed' && !c.href && !words && !showing) return picked === c ? undefined : toggle(c);
    if (!approval && card.multi) return toggle(c);
    send([c.label], approval ? words : '');
  };
  const said = short?.said ?? {};
  const led = (
    <>
      {card.before ? (
        <p className="iq-why iq-led">
          <b>What led here:</b> {card.before}
        </p>
      ) : null}
      {card.why && !said.why ? (
        <p className="iq-why">
          <b>Why now:</b> {card.why}
        </p>
      ) : null}
    </>
  );
  const answerBox = (
    <form className="iq-box" onSubmit={submit}>
      <textarea
        ref={field}
        className="field"
        rows={1}
        maxLength={4000}
        aria-label={box}
        placeholder={box}
        value={approval ? note : (draft?.customAnswer ?? '')}
        onChange={(e) => {
          // The updater may run after the event, when React has cleared currentTarget.
          const value = e.currentTarget.value;
          setTyped(value);
          if (approval) return;
          setDraft((d) => setPendingUserInputCustomAnswer(question, d, value));
        }}
      />
      {takes ? <PictureRow pics={pics} on="this answer" /> : null}
      <div className="iq-foot">
        {short ? null : (
          <span className="iq-said">
            {approval ? (card.choices.some((c) => c.note === 'needed') ? 'This box is a note that goes with your choice.' : 'A choice sends as soon as you pick it. To send a note with it, write the note here first.') : step ? 'This box is a note that goes with it. A picture alone is enough. If you cannot do it, say or show why here.' : 'This box is your answer. A picture alone is enough.'}
            {goes ? ` ${goes}` : ''}
          </span>
        )}
        {takes ? <PictureButton pics={pics} /> : null}
        {step ? (
          <span className="iq-acts">
            <button type="button" className="btn sm" disabled={busy || (!words && !showing)} onClick={() => stepDone(false)}>
              I cannot
            </button>
            <button className="btn primary sm" disabled={busy}>
              {did}
            </button>
          </span>
        ) : short && approval && !picked ? (
          <span className="iq-said">It goes with the choice you press.</span>
        ) : (
          <button className="btn primary sm" disabled={busy || (approval ? !picked || (picked.note === 'needed' && !words && !showing) : !words && !showing && !(card.multi && picks.length))}>
            Send
          </button>
        )}
      </div>
      {card.silent && !short ? <p className="iq-silent">{card.silent}</p> : null}
      <KeptNote error={w.error} text={typed} />
      <WriteError text={w.error} />
    </form>
  );
  const pressed = explained?.steps;
  const told2 = pressed?.body ? (
    <div className="iq-explained" role="status">
      {pressed.head ? <b>{pressed.head}</b> : null}
      <p>{pressed.body}</p>
      {pressed.foot ? <span>{pressed.foot}</span> : null}
    </div>
  ) : explained?.text ? (
    <div className="iq-explained" role="status">
      <b>{explained.by === 'agent' ? 'Explained by the agent that asked' : 'Explained by Sprout'}</b>
      <PlainWords text={explained.text} />
      <span>The question is still open. Answer {short ? 'when' : 'above when'} you are ready.</span>
    </div>
  ) : explained?.writing && ways ? (
    <p className="iq-explained" role="status">
      {explained.writing === 'agent' ? `The agent working on ${ways.item} is writing the explanation.` : 'Sprout is writing the explanation.'} It shows here when it is done, and the question stays open.
    </p>
  ) : explained?.failed ? (
    <p className="iq-explained" role="status">
      Sprout could not write the explanation. Press Explain to try again, or Something else to ask in your own words.
    </p>
  ) : null;
  const out = ways ? (
    <>
      <div className="iq-out">
        <span>{card.steps?.length ? 'Not sure what a step means, or if it is still needed? Explain says in plain words what it is, what you do, and what is left. Something else opens a chat about it.' : 'Not ready to answer? Explain writes here what this means. Something else opens a chat about it. The question stays open.'}</span>
        <button
          type="button"
          className="btn sm"
          disabled={ex.busy || !!explained?.writing}
          title={card.steps?.length ? 'Checks each step again, then says in plain words what it is, what you do, and what is left.' : 'Says here in plain words what this is, what you do, and what is left. The question stays open.'}
          onClick={() => void ex.run<Explained>('POST', ways.explain, { card: card.id }, (a) => (a.steps ? shown(a) : setTold(a)))}
        >
          {ex.busy || explained?.writing ? 'Explaining' : explained?.text || pressed?.done ? 'Explain again' : 'Explain'}
        </button>
        <button
          type="button"
          className="btn sm"
          title="Opens Sprout on this, to say what you want in your own words. The question stays open."
          onClick={() => {
            // Leaving the card for a conversation counts against whoever wrote it; the conversation opens whether or not the count lands.
            void post('POST', ways.back, { card: card.id }).catch(() => undefined);
            dock.ask(ways.item, mentionSource(ways.item));
          }}
        >
          <Icon name="chat" size={14} />
          <span className="lbl">Something else</span>
        </button>
      </div>
      <WriteError text={ex.error} />
    </>
  ) : null;
  if (short) {
    const rest = said.ask ? afterSentence(card.text) : '';
    // What each choice does is on its button for a question; an approval's buttons say only their names, so the rest is here.
    const does = card.choices.map((c) => ({ label: c.label, says: [approval ? c.line : '', differ || approval ? (c.then ?? '') : ''].filter(Boolean).join(' ') })).filter((c) => c.says);
    const buttons = card.choices.map((c, i) => (
      <button key={c.label} type="button" className={(card.choices.some((x) => x.pick) ? c.pick : i === 0) ? 'btn primary' : 'btn sm'} disabled={busy} aria-pressed={picked === c ? true : undefined} title={[c.line, c.then].filter(Boolean).join(' ')} onClick={() => choose(c)}>
        {c.label}
      </button>
    ));
    return (
      <div className={`iq iq-short ${takes ? pics.over : ''}`} {...askAt(card.id)} {...(takes && boxOpen ? pics.target : {})}>
        {short.more ? (
          <div className="iq-more">
            {rest ? (
              <div className="iq-text">
                <ChatMarkdown text={rest} lineBreaks />
              </div>
            ) : null}
            {led}
            {does.length ? (
              <ul className="iq-does">
                {does.map((c) => (
                  <li key={c.label}>
                    <b>{c.label}:</b> {c.says}
                  </li>
                ))}
              </ul>
            ) : null}
            {pick && !said.because ? (
              <p className="iq-why">
                <b>Why {pick.label}:</b> {pick.because}
              </p>
            ) : null}
            {goes && !differ && !approval ? <p className="iq-why">{goes}</p> : null}
            {card.silent ? <p className="iq-why">{card.silent}</p> : null}
            {out}
          </div>
        ) : null}
        {told2}
        {said.ask || card.steps?.length ? null : (
          <div className="iq-text">
            <ChatMarkdown text={card.text} lineBreaks />
          </div>
        )}
        {card.steps?.length ? (
          <StepList card={{ ...card, steps: card.steps }} onDone={onDone} back={pressed?.back} pressed={!!pressed?.body} />
        ) : approval ? (
          <>
            {short.slot ? createPortal(buttons, short.slot) : short.slot === undefined ? <div className="iq-go">{buttons}</div> : null}
            {boxOpen ? answerBox : <WriteError text={w.error} />}
          </>
        ) : (
          <>
            {step || !card.choices.length ? null : (
              <div className="iq-opts" role="group" aria-label="Choices">
                {card.choices.map((c) => (
                  <button key={c.label} type="button" className="iq-opt" disabled={busy} aria-pressed={card.multi ? picks.includes(c.label) : undefined} onClick={() => choose(c)}>
                    <b>{c.label}</b>
                    {c.pick ? <span className="iq-rec">Recommended</span> : null}
                    {c.line ? <span className="iq-line">{c.line}</span> : null}
                  </button>
                ))}
                {boxOpen ? null : (
                  <button type="button" className="iq-other" onClick={() => setOther(true)}>
                    Other, in your words or a picture
                  </button>
                )}
              </div>
            )}
            {boxOpen || step ? answerBox : <WriteError text={w.error} />}
          </>
        )}
      </div>
    );
  }
  return (
    <div className={`iq ${takes ? pics.over : ''}`} {...askAt(card.id)} {...(takes && !card.steps?.length ? pics.target : {})}>
      {card.why || card.before || act ? (
        <div className="iq-head">
          <CardTop act={act}>{card.why ? <h2 className="iq-h">{card.header}</h2> : null}</CardTop>
          {led}
        </div>
      ) : null}
      {card.steps?.length ? <StepList card={{ ...card, steps: card.steps }} onDone={onDone} back={pressed?.back} pressed={!!pressed?.body} /> : null}
      {card.steps?.length ? null : (
        <>
          <QuestionPanel
            questions={[question]}
            answers={draft ? { [question.id]: draft } : {}}
            questionIndex={0}
            responding={busy}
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
          {answerBox}
        </>
      )}
      {ways ? (
        <div className="iq-ways">
          {told2}
          {out}
        </div>
      ) : null}
    </div>
  );
}
