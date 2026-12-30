/**
 * A question that asks for values (ORC-2007 point 3): one card with a box
 * for each fact the person holds, and one send button whose words say what
 * sending agrees to. Sending is the yes, so the person never answers and
 * then approves; the agent that asked writes the values where they belong.
 * The words box below says why they cannot, in place of the values.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import type { AskCard } from '../../../hub/src/tracking/questions.ts';
import type { QuestionField } from '../../../mcp/src/ask-fields.ts';
import { ChatMarkdown } from '../chat/markdown/chat-markdown.tsx';
import { PictureButton, PictureRow, usePictures } from '../frame/comments/pictures.tsx';
import { askAt } from '../lib/anchor.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { CardTop } from './item-card-top.tsx';

const INPUT: Readonly<Record<NonNullable<QuestionField['kind']>, string>> = { text: 'text', lines: 'text', number: 'number', email: 'email', url: 'url' };

export function FieldsQuestion({ card, fields, onDone, act }: { readonly card: AskCard; readonly fields: readonly QuestionField[]; readonly onDone?: ((said: string) => void) | undefined; readonly act?: ReactNode }) {
  const w = useWrite({ once: true });
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [words, setWords] = useState('');
  const pics = usePictures('An answer');
  const shown = pics.all.length ? { pictures: pics.all } : {};
  const busy = w.busy || pics.adding > 0;
  const sendLabel = card.choices[0]?.label ?? 'Send';
  const missing = fields.some((f) => !f.optional && !(values[f.name] ?? '').trim());
  const after = (said: string) => (onDone ? () => onDone(`${said}${card.outcome ? ` ${card.outcome.after}` : ''}`) : undefined);
  const send = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (missing) return;
    void w.run('POST', card.api, { ...(card.id ? { question: card.id } : {}), option: sendLabel, values, ...(words.trim() ? { text: words.trim() } : {}), ...shown }, after('Sent. The agent writes them where they belong.'));
  };
  const cannot = (): void => {
    if (!words.trim() && !pics.all.length) return;
    void w.run('POST', card.api, { ...(card.id ? { question: card.id } : {}), text: words.trim() || 'I cannot give these. The picture shows why.', ...shown }, after('Sent why you cannot.'));
  };
  const set = (name: string, v: string): void => setValues((old) => ({ ...old, [name]: v }));
  return (
    <div className={`iq ${pics.over}`} {...askAt(card.id)} {...pics.target}>
      <div className="iq-head">
        <CardTop act={act}>
          <h2 className="iq-h">{card.header}</h2>
        </CardTop>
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
      <div className="iq-text">
        <ChatMarkdown text={card.text} lineBreaks />
      </div>
      <form className="iq-box iq-fields" onSubmit={send}>
        {fields.map((f) => (
          <label key={f.name} className="iq-field">
            <span>
              {f.label}
              {f.optional ? ' (optional)' : ''}
            </span>
            {f.kind === 'lines' ? (
              <textarea className="field" rows={3} maxLength={2000} placeholder={f.hint} value={values[f.name] ?? ''} onChange={(e) => set(f.name, e.currentTarget.value)} />
            ) : (
              <input className="field" type={INPUT[f.kind ?? 'text']} maxLength={2000} placeholder={f.hint} value={values[f.name] ?? ''} onChange={(e) => set(f.name, e.currentTarget.value)} />
            )}
          </label>
        ))}
        <textarea className="field" rows={1} maxLength={4000} aria-label="A note or a pasted picture, or why you cannot" placeholder="A note or a pasted picture, or why you cannot" value={words} onChange={(e) => setWords(e.currentTarget.value)} />
        <PictureRow pics={pics} on="this answer" />
        <div className="iq-foot">
          <span className="iq-said">Sending is your yes. The agent writes these values itself; you do nothing more.</span>
          <span className="iq-acts">
            <PictureButton pics={pics} />
            <button type="button" className="btn sm" disabled={busy || (!words.trim() && !pics.all.length)} onClick={cannot}>
              I cannot
            </button>
            <button className="btn primary sm" disabled={busy || missing}>
              {sendLabel}
            </button>
          </span>
        </div>
        {card.silent ? <p className="iq-silent">{card.silent}</p> : null}
        <WriteError text={w.error} />
      </form>
    </div>
  );
}
