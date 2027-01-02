/**
 * A Start card (VAN-3201, VAN-3211): the work an item cannot go on without,
 * which another job owes, as the agent stuck on it asked for it. It says
 * what the work is, and what stays broken or blocked until it starts. The
 * reader starts it now or picks the day it starts by itself: either press
 * files the item and makes the item the card sits on wait on it. Leaving it
 * is no choice here; Snooze, in the card's head, puts it away. The new
 * item's title, its "done when" lines, and the template that makes it are in
 * the fold at the foot, where the reader may change them first.
 */
import { useState, type ReactNode } from 'react';
import type { AskCard, StartCard } from '../../../hub/src/tracking/questions.ts';
import { AskWords } from './ask-words.tsx';
import { askAt } from '../lib/anchor.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { CardHead, type Host } from './item-card-top.tsx';
import { AgentFold, useDigits } from './item-choices.tsx';
import { DayPick, startsOn, type PickedDay } from './day-pick.tsx';

/** The answer behind the choice that starts the work, whatever words its asker gave the button. */
const START = 'Start';

export function ItemStartCard({ card, start, onDone, act, host }: { readonly card: AskCard; readonly start: StartCard; readonly onDone?: ((said: string) => void) | undefined; readonly act?: ReactNode; readonly host?: Host | undefined }) {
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
  const press = (day?: PickedDay): void => {
    if (!ready || w.busy) return;
    const name = `"${title.trim()}"`;
    const work = { title: title.trim(), done: lines, ...(template ? { template } : {}), ...(day ? { on: { on: day.on, plan: day.plan } } : {}) };
    void w.run('POST', card.api, { ...(card.id ? { question: card.id } : {}), option: START, start: work }, onDone ? () => onDone(day ? startsOn(name, day) : `Started ${name}.`) : undefined);
  };
  useDigits(ready && !w.busy ? 1 : 0, () => press());
  const go = card.choices.find((c) => c.label === START);
  return (
    <div className={`iq iq-card${host ? ' in' : ''}`} {...askAt(card.id)}>
      <CardHead card={card} act={act} host={host} />
      <div className="iq-text">
        <AskWords text={card.text} />
      </div>
      {card.silent ? (
        <p className="until">
          <b>Until you start it:</b> {card.silent}
        </p>
      ) : null}
      <div className="day-acts">
        <button type="button" className="btn primary" disabled={w.busy || !ready} title={go?.line} onClick={() => press()}>
          {go?.says ?? START}
        </button>
        <DayPick at={card.api.replace(/\/answer$/, '')} card label="Start on a day" disabled={w.busy || !ready} take={press} />
      </div>
      {ready ? null : <WriteError text="The new work needs a title and 1 to 12 lines that say when it is done. Both are in the fold below." />}
      <WriteError text={w.error} />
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
