/**
 * A Start card (VAN-3201): the work an item cannot go on without, which
 * another job owes, as the agent stuck on it asked for it. It is the
 * question card (VAN-0014) with two choices in the asker's own words: the
 * first files the item, makes the item the card sits on wait on it, and
 * starts it, in one press; the second files nothing, and the agent goes on
 * without it. The new item's title, its "done when" lines, and the
 * template that makes it are in the fold at the foot, where the reader may
 * change them before they start it.
 */
import { useState, type ReactNode } from 'react';
import type { AskCard, CardChoice, StartCard } from '../../../hub/src/tracking/questions.ts';
import { AskWords, PlaceWords } from './ask-words.tsx';
import { opensWith } from '../../../hub/src/tracking/card-box.ts';
import { askAt } from '../lib/anchor.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { CardTop } from './item-card-top.tsx';
import { AgentFold, Choices } from './item-choices.tsx';

/** The answer behind the choice that starts the work, whatever words its asker gave the button. */
const START = 'Start';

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
  const ready = !!title.trim() && lines.length > 0 && lines.length <= 12;
  const pick = (c: CardChoice): void => {
    const on = card.id ? { question: card.id } : {};
    if (c.label !== START) return void w.run('POST', card.api, { ...on, option: c.label }, onDone ? () => onDone('Not now. Nothing was started.') : undefined);
    if (!ready) return;
    void w.run('POST', card.api, { ...on, option: START, start: { title: title.trim(), done: lines, ...(template ? { template } : {}) } }, onDone ? () => onDone(`Started "${title.trim()}".`) : undefined);
  };
  return (
    <div className="iq iq-card" {...askAt(card.id)}>
      <div className="iq-head">
        <CardTop act={act}>
          <h2 className="iq-h">{card.header}</h2>
        </CardTop>
        {opensWith(card) ? (
          <p className="iq-why">
            <PlaceWords text={opensWith(card)} />
          </p>
        ) : null}
      </div>
      <div className="iq-text">
        <AskWords text={card.text} />
      </div>
      <Choices choices={card.choices} busy={w.busy} onPick={pick} digits />
      {ready ? null : <WriteError text="The new work needs a title and 1 to 12 lines that say when it is done. Both are in the fold below." />}
      <WriteError text={w.error} />
      {card.silent ? <p className="iq-silent">{card.silent}</p> : null}
      <AgentFold card={card} what={['the new work it starts']}>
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
        {start.lands ? <p className="iq-look">It is filed in {start.lands}.</p> : null}
      </AgentFold>
    </div>
  );
}
