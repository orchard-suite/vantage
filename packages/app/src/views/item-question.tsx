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
 *
 * On an item's own page the card is short (VAN-3142 point 4): the page's one card
 * says the question as its sentence, each choice is a button, and one press
 * answers. "Other, in your words" opens the box. What led here, why now,
 * what each choice starts, what no answer does, Explain, and Something else
 * open with one press of "More about this", on the same card. The Inbox
 * and Today draw the card whole.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type { AskCard, CardChoice, Explained, StepCard } from '../../../hub/src/tracking/questions.ts';
import type { Asked } from '../../../hub/src/web/item-acts.ts';
import { ChatMarkdown } from '../chat/markdown/chat-markdown.tsx';
import { afterSentence, cardBox } from '../../../hub/src/tracking/card-box.ts';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { dock as shared, type DockStore } from '../frame/dock-store.ts';
import { Icon } from '../kit/icon.tsx';
import { send as post } from '../lib/api.ts';
import { QuestionPanel } from '../chat/composer/question-panel.tsx';
import type { PendingQuestion } from '../chat/composer/pending-questions.ts';
import { normalizeSelectedOptionValues, setPendingUserInputCustomAnswer, togglePendingUserInputOptionSelection, type PendingUserInputDraftAnswer } from '../chat/composer/pending-user-input.ts';
import { useActs } from '../lib/acts.tsx';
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

/** Where the card asks the hub to check its steps: beside where an answer goes. */
const lookApi = (api: string): string => api.replace(/\/answer$/, '/steps/look');

/** Why the hub cannot check a step, so its person's word ends it; nothing when the hub checks it, or the step says no way to tell. */
const blindTo = (s: StepCard): string | undefined => s.unseen ?? (s.look?.state === 'cannot-see' ? s.look.why : undefined);

/** Whether the hub checks the step by itself, so nobody is asked if it is done. */
const checked = (s: StepCard): boolean => !!s.look && s.look.state !== 'cannot-see';

/**
 * Has the hub check the card's steps (VAN-3188): as the card opens, when
 * its person comes back to the page, and when they ask. A check that fails
 * leaves the card as it is. `again` is the person's own ask, which checks
 * even what was checked a moment ago.
 */
function useStepChecks(api: string, watched: boolean): { readonly checking: boolean; readonly again: () => void } {
  const acts = useActs();
  const live = useRef(acts);
  live.current = acts;
  const flying = useRef(false);
  const [checking, setChecking] = useState(false);
  const check = useCallback(
    async (now: boolean): Promise<void> => {
      if (flying.current) return;
      flying.current = true;
      if (now) setChecking(true);
      try {
        const a = await post<{ readonly found: readonly string[]; readonly queued: number }>('POST', lookApi(api), now ? { now: true } : {});
        if (a.found.length) live.current.say(`The hub found it done. ${a.found.join(' ')}`);
        else if (now) live.current.say(a.queued ? 'The hub is checking. This card changes when it has an answer.' : 'Not done yet.');
        if (a.found.length || now) await live.current.refresh();
      } catch {
        if (now) live.current.say('The hub could not check just now.');
      } finally {
        flying.current = false;
        setChecking(false);
      }
    },
    [api],
  );
  useEffect(() => {
    if (!watched) return;
    void check(false);
    const back = (): void => {
      if (document.visibilityState === 'visible') void check(false);
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
    };
  }, [watched, check]);
  return { checking, again: () => void check(true) };
}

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
 * buttons. A step the hub checks by itself says what the hub last saw and
 * offers Check again, never I did it: the hub ends it when it finds it
 * done. I did it ends a step the hub cannot check, with the box below as
 * its note; I cannot sends the box as why. A step that is an act a person
 * may grant their agents offers that too: the grant, and the step answered
 * so its agent takes the act itself from then on. What the hub found done
 * among the steps asked beside these folds under the list.
 */
function StepList({ card, onDone }: { readonly card: AskCard & { readonly steps: readonly StepCard[] }; readonly onDone?: ((said: string) => void) | undefined }) {
  const w = useWrite();
  const [gone, setGone] = useState<readonly string[]>([]);
  const [note, setNote] = useState('');
  const words = note.trim();
  const did = card.choices[0]?.label ?? 'I did it';
  const open = card.steps.filter((s) => !gone.includes(s.id));
  const hub = useStepChecks(card.api, card.steps.some((s) => s.look));
  const found = card.found ?? [];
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
            {checked(s) ? <p className="iq-look">{s.look?.state === 'looking' ? 'The hub is checking this.' : 'Not done yet. The hub checks each time you open this card.'}</p> : null}
            {blindTo(s) ? <p className="iq-look">The hub cannot check this. {blindTo(s)}</p> : null}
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
              {checked(s) ? (
                <button type="button" className="btn sm" disabled={w.busy || hub.checking} onClick={hub.again}>
                  <Icon name="refresh" size={14} />
                  {hub.checking ? 'Checking' : 'Check again'}
                </button>
              ) : s.needs === 'secret' ? null : (
                <button type="button" className="btn primary sm" disabled={w.busy} onClick={() => void answer(s, { option: did, ...(words ? { text: words } : {}) }, 'Marked as done.')}>
                  {did}
                </button>
              )}
            </span>
          </li>
        ))}
      </ol>
      {found.length ? (
        <details className="iq-found">
          <summary>
            <Icon name="check" size={14} />
            The hub found {found.length === 1 ? 'one other step' : `${found.length} other steps`} already done
          </summary>
          <ul>
            {found.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="iq-box">
        <textarea className="field" rows={1} maxLength={4000} aria-label={cardBox(card)} placeholder={cardBox(card)} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        <span className="iq-said">This box is a note that goes with the next step you press. If you cannot do one, say why here and press I cannot.</span>
        {card.silent ? <p className="iq-silent">{card.silent}</p> : null}
        <WriteError text={w.error} />
      </div>
    </div>
  );
}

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

export function ItemQuestion({ card, onDone, dock = shared, short }: { readonly card: AskCard; readonly onDone?: (said: string) => void; readonly dock?: DockStore; readonly short?: Short | undefined }) {
  const w = useWrite();
  const bare = !!short;
  // What picking a choice starts is on the choice only when the choices differ in it.
  const differ = new Set(card.choices.map((c) => c.then ?? '')).size > 1;
  const question = useMemo<PendingQuestion>(
    () => ({ id: card.id ?? 'question', header: card.step ? 'Step' : card.why || bare ? 'Question' : card.header, question: card.text, multiSelect: card.multi, options: (card.step ? [] : card.choices).map((c) => ({ label: c.pick ? `${c.label}${PICK}` : c.label, description: differ && c.then ? `${c.line} ${c.then}`.trim() : c.line })) }),
    [card, differ, bare],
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
  const valueOf = (c: CardChoice): string => (c.pick ? `${c.label}${PICK}` : c.label);
  const toggle = (c: CardChoice): void => setDraft((d) => togglePendingUserInputOptionSelection(question, d, valueOf(c)));
  // A short card's box opens when the reader asks for it, when a choice needs words, or when words are the only answer.
  const [other, setOther] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const boxOpen = !short || (approval ? picked?.note === 'needed' || (short.more && card.choices.some((c) => c.note)) : other || card.multi || !card.choices.length);
  const asked = approval ? picked?.label : other;
  useEffect(() => {
    if (short && asked) field.current?.focus();
  }, [short, asked]);
  // One press answers (VAN-3142 point 4): a choice that needs words opens the box for them first, and several picks wait for Send.
  const choose = (c: CardChoice): void => {
    if (approval && c.note === 'needed' && !c.href && !words) return picked === c ? undefined : toggle(c);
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
          if (approval) return setNote(value);
          setDraft((d) => setPendingUserInputCustomAnswer(question, d, value));
        }}
      />
      <div className="iq-foot">
        {short ? null : (
          <span className="iq-said">
            {approval ? (card.choices.some((c) => c.note === 'needed') ? 'This box is a note that goes with your choice.' : 'A choice sends as soon as you pick it. To send a note with it, write the note here first.') : step ? 'This box is a note that goes with it. If you cannot do it, say why here.' : 'This box is your answer.'}
            {goes ? ` ${goes}` : ''}
          </span>
        )}
        {step ? (
          <span className="iq-acts">
            <button type="button" className="btn sm" disabled={w.busy || !words} onClick={() => stepDone(false)}>
              I cannot
            </button>
            <button className="btn primary sm" disabled={w.busy}>
              {did}
            </button>
          </span>
        ) : short && approval && !picked ? (
          <span className="iq-said">It goes with the choice you press.</span>
        ) : (
          <button className="btn primary sm" disabled={w.busy || (approval ? !picked || (picked.note === 'needed' && !words) : !words && !(card.multi && picks.length))}>
            Send
          </button>
        )}
      </div>
      {card.silent && !short ? <p className="iq-silent">{card.silent}</p> : null}
      <WriteError text={w.error} />
    </form>
  );
  const told2 = explained?.text ? (
    <div className="iq-explained" role="status">
      <b>{explained.by === 'agent' ? 'Explained by the agent that asked' : 'Explained by Sprout'}</b>
      <p>{explained.text}</p>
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
    </>
  ) : null;
  if (short) {
    const rest = said.ask ? afterSentence(card.text) : '';
    // What each choice does is on its button for a question; an approval's buttons say only their names, so the rest is here.
    const does = card.choices.map((c) => ({ label: c.label, says: [approval ? c.line : '', differ || approval ? (c.then ?? '') : ''].filter(Boolean).join(' ') })).filter((c) => c.says);
    const buttons = card.choices.map((c, i) => (
      <button key={c.label} type="button" className={(card.choices.some((x) => x.pick) ? c.pick : i === 0) ? 'btn primary' : 'btn sm'} disabled={w.busy} aria-pressed={picked === c ? true : undefined} title={[c.line, c.then].filter(Boolean).join(' ')} onClick={() => choose(c)}>
        {c.label}
      </button>
    ));
    return (
      <div className="iq iq-short">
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
          <StepList card={{ ...card, steps: card.steps }} onDone={onDone} />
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
                  <button key={c.label} type="button" className="iq-opt" disabled={w.busy} aria-pressed={card.multi ? picks.includes(c.label) : undefined} onClick={() => choose(c)}>
                    <b>{c.label}</b>
                    {c.pick ? <span className="iq-rec">Recommended</span> : null}
                    {c.line ? <span className="iq-line">{c.line}</span> : null}
                  </button>
                ))}
                {boxOpen ? null : (
                  <button type="button" className="iq-other" onClick={() => setOther(true)}>
                    Other, in your words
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
    <div className="iq">
      {card.why || card.before ? (
        <div className="iq-head">
          {card.why ? <h2 className="iq-h">{card.header}</h2> : null}
          {led}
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
