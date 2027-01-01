/**
 * Every step a job needs from its person, as one card (VAN-3188): the
 * rows, what the hub found done, and what the side that asked took back.
 * The card around it is the question card (`item-question.tsx`).
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { AskCard, Explained, StepCard } from '../../../hub/src/tracking/questions.ts';
import { AskWords } from './ask-words.tsx';
import { formatDayAwareTimestamp } from '../chat/timeline/timestamp-format.ts';
import { cardBox } from '../../../hub/src/tracking/card-box.ts';
import { Icon } from '../kit/icon.tsx';
import { PlainWords } from './plain-words.tsx';
import { send as post } from '../lib/api.ts';
import { PictureButton, PictureRow, usePictures } from '../frame/comments/pictures.tsx';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { PersonName } from '../kit/marks.tsx';

/** The steps the side that asked took back since its person pressed Explain. */
type StepsBack = NonNullable<NonNullable<Explained['steps']>['back']>;

/** When a change was reported, as a row says it: `today at 2:05 PM`, `yesterday at 2:05 PM`, `12/3 2:05 PM`. */
function heardAt(at: string): string {
  const said = formatDayAwareTimestamp(at);
  return /^\d{1,2}:/.test(said) ? `today at ${said}` : said;
}

/** Which presence a step needs, as its row says it. A step from before ORC-2007 may still say hands. */
const NEEDS: Readonly<Record<NonNullable<StepCard['needs']>, string>> = { body: 'Needs you there', 'sign-in': 'Needs your own sign-in', secret: 'A secret only you hold', human: 'Needs another person', act: 'The hub keeps this act for people', hands: 'Only your hands can do it' };

/** The way out every step offers (VAN-3188 point 6). */
const NOT_NEEDED = 'Not needed';

/** Where a step's typed secret is sent: beside where its answer goes. */
const secretApi = (api: string): string => api.replace(/\/answer$/, '/secret');

/** Where the card asks the hub to check its steps: beside where an answer goes. */
const lookApi = (api: string): string => api.replace(/\/answer$/, '/steps/look');

/** Why the hub cannot check a step, so its person's word ends it; nothing when the hub checks it, or the step says no way to tell. */
const blindTo = (s: StepCard): string | undefined => s.unseen ?? (s.look?.state === 'cannot-see' ? s.look.why : undefined);

/** How each step the hub cannot check gets checked, in its agent's words: why nobody can see it but its person, and what the agent runs after the press. */
export function StepChecks({ steps }: { readonly steps: readonly StepCard[] }) {
  return (
    <ul className="iq-checks">
      {steps
        .filter((s) => blindTo(s) || s.verify)
        .map((s) => (
          <li key={s.id}>{[blindTo(s), s.verify].filter(Boolean).join(' ')}</li>
        ))}
    </ul>
  );
}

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
 * its note; I cannot sends the box as why. A picture
 * pasted, dropped, or picked goes with whichever is pressed, with no words
 * needed; on a step the hub checks, it is sent by a press of its own. A step that is an act a person
 * may grant their agents offers that too: the grant, and the step answered
 * so its agent takes the act itself from then on. What the hub found done
 * among the steps asked beside these folds under the list. After its
 * person pressed Explain, a row says what the step asks, how to do it,
 * and why it is still needed, or
 * that Sprout thinks it may not be, and the steps the side that asked
 * took back are listed under what the hub found, each with why. A step
 * the hub cannot read says when a change to what it watches was reported,
 * so its person never presses from memory. Why the hub cannot see a step,
 * and what the agent runs after the press, are for the agent, so the card
 * folds them at its foot.
 */
export function StepList({ card, onDone, back, pressed = false }: { readonly card: AskCard & { readonly steps: readonly StepCard[] }; readonly onDone?: ((said: string) => void) | undefined; readonly back?: StepsBack | undefined; readonly pressed?: boolean }) {
  const w = useWrite();
  const [gone, setGone] = useState<readonly string[]>([]);
  const [note, setNote] = useState('');
  const words = note.trim();
  const pics = usePictures('An answer');
  const shown = pics.all.length ? { pictures: pics.all } : {};
  const busy = w.busy || pics.adding > 0;
  const did = card.choices[0]?.label ?? 'I did it';
  const open = card.steps.filter((s) => !gone.includes(s.id));
  const hub = useStepChecks(card.api, card.steps.some((s) => s.look));
  const found = card.found ?? [];
  // A step that is not the last goes from the card; the last ends the card as any answer does.
  const answer = (s: StepCard, body: Record<string, unknown>, said: string, api: string = card.api): Promise<boolean> => {
    const last = open.every((x) => x.id === s.id);
    const after = last ? (onDone ? () => onDone(`${said}${card.outcome ? ` ${card.outcome.after}` : ''}`) : undefined) : () => {
      setNote('');
      pics.clear();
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
    <div className={`iq-steps ${pics.over}`} {...pics.target}>
      <ol className="iq-list">
        {open.map((s) => (
          <li key={s.id} className="iq-step">
            <AskWords text={s.text} />
            {s.needs || s.late ? (
              <p className="iq-need">
                {s.needs ? NEEDS[s.needs] : null}
                {s.because ? `: ${s.because}` : null}
                {s.late ? `${s.needs ? '. ' : ''}New since your last steps: ${s.late}` : null}
              </p>
            ) : null}
            {checked(s) ? <p className="iq-look">{s.look?.state === 'looking' ? 'The hub is checking this.' : 'Not done yet. The hub checks each time you open this card.'}</p> : null}
            {s.heard ? (
              <p className="iq-look">
                <b>Changed {heardAt(s.heard.at)}.</b> <PersonName who={s.heard.by} /> reported a change. The hub cannot read it there, so it still asks for your word.
              </p>
            ) : null}
            {s.needs === 'secret' ? <SecretEntry busy={w.busy} onStore={(value) => answer(s, { value }, 'Stored where only the asker can read it.', secretApi(card.api))} /> : null}
            {s.said ? (
              <div className="iq-look">
                <b>{s.said.doubt ? 'Maybe not needed.' : 'Still needed.'}</b> <PlainWords text={s.said.text} />
                {s.said.doubt ? ` Sprout asked the ${s.byPerson ? 'person who' : 'agent that'} asked to take this step back.` : null}
              </div>
            ) : null}
            {s.act ? (
              <p className="iq-look">
                You can let your agents do this from now on, and take it back in <a href="/settings/tokens#grants">Acts your agents take for you</a>.
              </p>
            ) : null}
            <span className="iq-acts">
              {s.act ? (
                <button type="button" className="btn sm" disabled={w.busy} title={`Your agents may ${s.act.words} from now on, and each time is written down.`} onClick={() => void grant(s)}>
                  Let my agents do this
                </button>
              ) : null}
              <button type="button" className="btn sm" disabled={busy} title="Ends this step with nothing done. The work goes on, and it counts against whoever asked for it." onClick={() => void answer(s, { option: NOT_NEEDED, ...(words ? { text: words } : {}), ...shown }, 'Ended as not needed. The work goes on.')}>
                {NOT_NEEDED}
              </button>
              <button type="button" className="btn sm" disabled={busy || (!words && !pics.all.length)} onClick={() => void answer(s, { text: words || 'I cannot do this. The picture shows why.', ...shown }, 'Sent why you cannot.')}>
                I cannot
              </button>
              {checked(s) && pics.all.length ? (
                <button type="button" className="btn primary sm" disabled={busy} title="Ends this step with your picture as the answer. The agent looks at it, and at the thing itself." onClick={() => void answer(s, shown, 'Sent your picture.')}>
                  Send picture
                </button>
              ) : null}
              {checked(s) ? (
                <button type="button" className="btn sm" disabled={w.busy || hub.checking} onClick={hub.again}>
                  <Icon name="refresh" size={14} />
                  {hub.checking ? 'Checking' : 'Check again'}
                </button>
              ) : s.needs === 'secret' ? null : (
                <button type="button" className="btn primary sm" disabled={busy} onClick={() => void answer(s, { option: did, ...(words ? { text: words } : {}), ...shown }, 'Marked as done.')}>
                  {did}
                </button>
              )}
            </span>
          </li>
        ))}
      </ol>
      {found.length ? (
        <details className="iq-found" open={pressed || undefined}>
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
      {back?.items.length ? (
        <details className="iq-found iq-back" open>
          <summary>{back.summary}</summary>
          <ul>
            {back.items.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="iq-box">
        <textarea className="field" rows={1} maxLength={4000} aria-label={cardBox(card)} placeholder={cardBox(card)} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        <PictureRow pics={pics} on="this answer" />
        <div className="iq-foot">
          {card.outcome ? <span className="iq-said">{card.outcome.before}</span> : null}
          <PictureButton pics={pics} />
        </div>
        {card.silent ? <p className="iq-silent">{card.silent}</p> : null}
        <WriteError text={w.error} />
      </div>
    </div>
  );
}

