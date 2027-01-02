/**
 * "Did this solve it?", put to a person who asked (VANW-1048). Most of them
 * never open this page for anything else, so the card is one line and two
 * buttons: a yes is one press, and a no asks what is still wrong, which
 * they may leave empty.
 */
import { useState, type FormEvent } from 'react';
import type { AskCard } from '../../../hub/src/tracking/questions.ts';
import { afterSentence, opensWith } from '../../../hub/src/tracking/card-box.ts';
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
