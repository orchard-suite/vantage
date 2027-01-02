/**
 * "What we do when" as steps (VAN-3223): a ring for each that is open, a
 * tick for each that is done, and a small line that says what a step opens,
 * asks, or waits for. The ticket works by it, and whoever writes a list
 * sees it as the ticket will show it.
 */
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { TicketPlayCard, TicketStep } from '../../../hub/src/web/ticket-page.ts';
import { dayOf, minuteText, nearDay } from '../../../hub/src/day.ts';
import { MenuButton, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { useActs } from '../lib/acts.tsx';
import { nameOf } from '../lib/people.ts';
import { useWrite } from '../lib/write.ts';

const clock = (at: string, now: number): string => (dayOf(at) === dayOf(now) ? minuteText(at) : `${nearDay(dayOf(at), dayOf(now))}, ${minuteText(at)}`);

/** What stands under a step: when it was done and what was answered, or what it takes. */
function Under({ s, now }: { readonly s: TicketStep; readonly now: number }) {
  if (s.done) return <small>{[s.done.said, s.done.by ? `${nameOf(s.done.by)}, ${clock(s.done.at, now)}` : s.done.said ? '' : `Done ${clock(s.done.at, now)}`].filter(Boolean).join('. ')}</small>;
  if (!s.note) return null;
  return <small>{s.href ? <a href={s.href} {...(s.href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}>{s.note}</a> : s.note}</small>;
}

/** The steps in order. `ring` draws what a step is ticked with, and `under` what opens below the one in hand. */
export function StepList({ steps, next, now, ring, under }: { readonly steps: readonly TicketStep[]; readonly next: number | undefined; readonly now: number; readonly ring: (s: TicketStep) => ReactNode; readonly under?: (s: TicketStep) => ReactNode }) {
  return (
    <ol className="ps-list">
      {steps.map((s, i) => (
        <li key={s.id || i} className={i === next ? 'next' : undefined} {...(i === next ? { 'aria-current': 'step' as const } : {})}>
          {ring(s)}
          <div>
            <span>{s.text}</span>
            <Under s={s} now={now} />
            {under?.(s)}
          </div>
        </li>
      ))}
    </ol>
  );
}

export const Ring = ({ done }: { readonly done: boolean }) => <i className={done ? 'ps-ring done' : 'ps-ring'}>{done ? <Icon name="check" size={14} /> : null}</i>;

/** The steps of a ticket, each ticked with a press; one that asks something takes the answer first. */
export function StepsCard({ m, ticket, now }: { readonly m: TicketPlayCard; readonly ticket: string; readonly now: number }) {
  const w = useWrite();
  const { refresh } = useActs();
  const id = useId();
  const [asking, setAsking] = useState<string>();
  const press = (body: { readonly play: string; readonly step?: string; readonly done?: boolean; readonly said?: string }): void =>
    void w.run('POST', '/api/v1/service-desk/step', { ticket, ...body }, async () => {
      setAsking(undefined);
      await refresh();
    });
  const { on, fit } = m;
  const others = fit.filter((x) => x.id !== on?.id);
  if (!on)
    return (
      <section className="tk-card ps-card" aria-labelledby={id}>
        <h2 id={id}>What we do when</h2>
        <p>Pick what this is, and its steps show here.</p>
        <ul className="ps-pick">
          {fit.map((x) => (
            <li key={x.id}>
              <button type="button" disabled={w.busy} onClick={() => press({ play: x.id })}>
                <span>{x.title}</span>
                <small>{x.short}</small>
              </button>
            </li>
          ))}
        </ul>
        <WriteError text={w.error} />
      </section>
    );
  const answer = (e: FormEvent<HTMLFormElement>, step: string): void => {
    e.preventDefault();
    press({ play: on.id, step, said: String(new FormData(e.currentTarget).get('said')) });
  };
  return (
    <section className="tk-card ps-card" aria-labelledby={id}>
      <h2 id={id} className="ps-title">
        <small>What we do when</small>
        {on.title}
      </h2>
      <StepList
        steps={on.steps}
        next={on.next}
        now={now}
        ring={(s) =>
          s.gone ? (
            <Ring done />
          ) : (
            <button type="button" className="ps-press" role="checkbox" aria-checked={!!s.done} aria-label={s.text} disabled={w.busy} onClick={() => (!s.done && s.kind === 'ask' ? setAsking(asking === s.id ? undefined : s.id) : press({ play: on.id, step: s.id, done: !s.done }))}>
              <Ring done={!!s.done} />
            </button>
          )
        }
        under={(s) =>
          asking === s.id && !s.done ? (
            <form className="ps-said" onSubmit={(e) => answer(e, s.id)}>
              <input className="field" name="said" required maxLength={500} aria-label="What they say" placeholder="What they say" autoFocus />
              <button className="btn sm primary" disabled={w.busy}>
                Done
              </button>
            </form>
          ) : null
        }
      />
      {others.length ? <MenuButton label="This is something else" ariaLabel="Follow other steps" align="left" className="ps-else" items={others.map((x) => ({ label: x.title, value: x.id }))} onPick={(v) => press({ play: v })} /> : null}
      <WriteError text={w.error} />
    </section>
  );
}
