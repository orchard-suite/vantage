/**
 * "Did this solve it?", put to a person who asked (VANW-1048). Most of them
 * never open this page for anything else, so the card is one line and two
 * buttons: a yes is one press, and a no asks what is still wrong, which
 * they may leave empty.
 */
import { useState, type FormEvent } from 'react';
import type { AskCard } from '../../../hub/src/tracking/questions.ts';
import { afterSentence, opensWith } from '../../../hub/src/tracking/card-box.ts';
import { COMMENT_MAX, STARS } from '../../../hub/src/tracking/rating-shape.ts';
import type { Asking } from '../../../hub/src/web/public-item.ts';
import { askAt } from '../lib/anchor.ts';
import { useDraft } from '../lib/draft.ts';
import { useWrite } from '../lib/write.ts';
import { KeptNote, WriteError } from '../kit/controls.tsx';
import { AskWords } from './ask-words.tsx';

export function SolvedQuestion({ card, inside, onDone }: { readonly card: AskCard; /** Its host says the question in a headline of its own. */ readonly inside?: boolean | undefined; readonly onDone?: ((said: string) => void) | undefined }) {
  const w = useWrite({ once: true });
  const [wrong, setWrong] = useDraft(`answer:${card.api}:${card.id ?? ''}`);
  const [no, setNo] = useState(wrong !== '');
  const [yes, not] = card.choices;
  if (!yes || !not) return null;
  const answer = (option: string, text?: string): void =>
    void w.run('POST', card.api, { question: card.id, option, ...(text ? { text } : {}) }, onDone ? () => onDone(`Answered: ${option}.`) : undefined).then((ok) => ok && setWrong(''));
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    answer(not.label, wrong.trim());
  };
  return (
    <div className={`iq iq-solved${inside ? '' : ' iq-card'}`} {...askAt(card.id)}>
      {inside ? null : <b>{card.header}</b>}
      <div className="iq-text">
        <AskWords text={afterSentence(card.text) || opensWith(card)} />
      </div>
      {no ? (
        <form className="iq-box" onSubmit={submit}>
          <textarea className="field" rows={3} maxLength={4000} aria-label="What is still wrong?" placeholder="What is still wrong?" autoFocus value={wrong} onChange={(e) => setWrong(e.currentTarget.value)} />
          <div className="iq-foot">
            <button type="button" className="btn sm ghost" disabled={w.busy} onClick={() => { setNo(false); setWrong(''); }}>
              Cancel
            </button>
            <button className="btn primary sm" disabled={w.busy}>
              Send it back to the team
            </button>
          </div>
          <KeptNote error={w.error} text={wrong} />
        </form>
      ) : (
        <div className="iq-two">
          <button type="button" className="btn primary" disabled={w.busy} onClick={() => answer(yes.label)}>
            {yes.label}
          </button>
          <button type="button" className="btn" disabled={w.busy} onClick={() => setNo(true)}>
            {not.label}
          </button>
        </div>
      )}
      <WriteError text={w.error} />
    </div>
  );
}

/** How it went, from 1 to 5, once its person said it is solved (VANW-8038). It thanks them in its own place. */
export function RateCard({ a }: { readonly a: Pick<Asking, 'api' | 'rate'> }) {
  const w = useWrite();
  const [stars, setStars] = useState(0);
  const [words, setWords] = useState('');
  const [sent, setSent] = useState(false);
  if (sent) return <p className="iq iq-rated" role="status">Thank you. The team that helped you has it.</p>;
  if (!a.rate) return null;
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    void w.run('POST', `${a.api}/rating`, { stars, ...(words.trim() ? { text: words.trim() } : {}) }).then((ok) => ok && setSent(true));
  };
  return (
    <form className="iq iq-card" aria-label="How did it go?" onSubmit={submit}>
      <b>How did it go?</b>
      <fieldset className="rate">
        <legend className="sr-only">How did it go, from 1 to {STARS.length}?</legend>
        {STARS.map((says, i) => (
          <label key={says}>
            <input type="radio" name="stars" value={i + 1} checked={stars === i + 1} aria-label={`${i + 1}, ${says}`} onChange={() => setStars(i + 1)} />
            <span>{i + 1}</span>
          </label>
        ))}
        <small>{STARS[0]}</small>
        <small>{STARS.at(-1)}</small>
      </fieldset>
      {stars ? (
        <div className="iq-box">
          <textarea className="field" rows={2} maxLength={COMMENT_MAX} aria-label="Anything to add?" placeholder="Anything to add?" value={words} onChange={(e) => setWords(e.currentTarget.value)} />
          <div className="iq-foot">
            <button className="btn primary sm" disabled={w.busy}>
              Send
            </button>
          </div>
        </div>
      ) : null}
      <WriteError text={w.error} />
    </form>
  );
}
