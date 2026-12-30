/**
 * A Start card (VAN-3201): the work an item cannot go on without, which
 * another job owes, as the agent stuck on it wrote it. It files nothing.
 * Its reader may change the title, the "done when" lines, and the template
 * that makes it, then press Start, which files the item, makes the item the
 * card sits on wait on it, and starts it, in one press. Not now files
 * nothing, and the agent goes on without it.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import type { AskCard, StartCard } from '../../../hub/src/tracking/questions.ts';
import { ChatMarkdown } from '../chat/markdown/chat-markdown.tsx';
import { askAt } from '../lib/anchor.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { CardTop } from './item-card-top.tsx';

/** The two choices the hub writes on every Start card. */
const START = 'Start';
const NOT_NOW = 'Not now';

export function ItemStartCard({ card, start, onDone, act }: { readonly card: AskCard; readonly start: StartCard; readonly onDone?: ((said: string) => void) | undefined; readonly act?: ReactNode }) {
  const w = useWrite({ once: true });
  const [title, setTitle] = useState(start.title);
  const [done, setDone] = useState(start.done.join('\n'));
  const [template, setTemplate] = useState(start.template ?? '');
  const lines = done
    .split('\n')
    .map((l) => l.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean);
  const named = start.templates.some((t) => t.name === template);
  const press = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (!title.trim() || !lines.length) return;
    const body = { ...(card.id ? { question: card.id } : {}), option: START, start: { title: title.trim(), done: lines, ...(template ? { template } : {}) } };
    void w.run('POST', card.api, body, onDone ? () => onDone(`Started "${title.trim()}".`) : undefined);
  };
  const later = (): void => void w.run('POST', card.api, { ...(card.id ? { question: card.id } : {}), option: NOT_NOW }, onDone ? () => onDone('Not now. Nothing was filed.') : undefined);
  return (
    <div className="iq" {...askAt(card.id)}>
      <div className="iq-text">
        <CardTop act={act}>
          <b>{card.header}</b>
        </CardTop>
        <ChatMarkdown text={card.text} lineBreaks />
      </div>
      {card.why ? (
        <p className="iq-why">
          <b>Why now:</b> {card.why}
        </p>
      ) : null}
      <form className="iq-box" onSubmit={press}>
        <label className="ap-in">
          <span>Title</span>
          <input className="field" maxLength={200} required value={title} onChange={(e) => setTitle(e.currentTarget.value)} />
        </label>
        <label className="ap-in">
          <span>Done when, one line each</span>
          <textarea className="field" rows={Math.min(Math.max(start.done.length, 2), 12)} maxLength={2600} required value={done} onChange={(e) => setDone(e.currentTarget.value)} />
        </label>
        <label className="ap-in">
          <span>Made by</span>
          <select className="field" value={template} onChange={(e) => setTemplate(e.currentTarget.value)}>
            <option value="">Where you run new work</option>
            {start.template && !named ? <option value={start.template}>{start.template}</option> : null}
            {start.templates.map((t) => (
              <option key={t.name} value={t.name}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
        <div className="iq-foot">
          <span className="iq-said">{`Start files it${start.lands ? ` in ${start.lands}` : ''}, makes this item wait on it, and starts it. Not now files nothing.`}</span>
          <span className="iq-acts">
            <button type="button" className="btn sm" disabled={w.busy} onClick={later}>
              {NOT_NOW}
            </button>
            <button className="btn primary sm" disabled={w.busy || !title.trim() || !lines.length || lines.length > 12}>
              {START}
            </button>
          </span>
        </div>
        <WriteError text={w.error} />
      </form>
    </div>
  );
}
