/**
 * What a Desk card keeps folded under its acts (VAN-5017, VAN-5024): why it
 * sits where it does, with the chain from the reader's act to the
 * milestone, and how it got here, the run that acted on its item.
 */
import type { HistoryView } from '../../../hub/src/web/desk-stage-model.ts';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';
import { daysTo } from '../../../hub/src/desk/words.ts';
import { calendarDay, dayOf, whenText } from '../../../hub/src/day.ts';
import { tookText } from '../../../hub/src/tracking/took.ts';
import { money, runHref, shortWhen } from '../../../hub/src/floor/words.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';

const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1);

/** The stats and the chain from the reader's act to the milestone, or nothing when acting frees nothing. */
export function Why({ r }: { readonly r: DeskRow }) {
  const w = r.weight;
  if (!w.frees && !w.milestone) return null;
  const now = Date.now();
  const due = w.milestone ? daysTo(w.milestone.date, now) : null;
  const act = r.form === 'question' || r.form === 'mention' ? 'you answer' : 'you act';
  const stats: [string, string, string][] = [
    [String(w.frees), w.frees === 1 ? 'item' : 'items', `free up when ${act}`],
    ...(w.urgency ? [[cap(w.urgency), '', 'the most urgent of them'] as [string, string, string]] : []),
    ...(w.milestone && due ? [[String(Math.abs(due.n)), due.n < 0 ? (due.n === -1 ? 'day late' : 'days late') : due.n === 1 ? 'day' : 'days', `to ${w.milestone.title}, ${calendarDay(w.milestone.date, dayOf(now))}`] as [string, string, string]] : []),
  ];
  return (
    <details className="sg-how">
      <summary>
        <Icon name="right" size={12} />
        <b>What it frees</b>
        <span>{`${w.frees} ${w.frees === 1 ? 'item' : 'items'}`}</span>
        {w.milestone && due ? <span>{`${w.milestone.title}, ${due.n < 0 ? due.text : `in ${due.text}`}`}</span> : null}
      </summary>
      <div className="sg-moves">
      <div className="sg-stats" style={{ ['--n' as string]: stats.length }}>
        {stats.map(([big, unit, line]) => (
          <div key={line} className="sg-stat">
            <b>
              {big}
              {unit ? <em>{unit}</em> : null}
            </b>
            <span>{line}</span>
          </div>
        ))}
      </div>
      <ol className="sg-chain">
        <li className="you">
          <i aria-hidden="true" />
          <span className="sg-cx">
            <span>{cap(act)}</span>
          </span>
          <span className="sg-cm">now</span>
        </li>
        <li className="self">
          <i aria-hidden="true" />
          <span className="sg-cx">
            <KeyChip k={r.key} {...(r.keyHref ? { href: r.keyHref } : {})} />
            <span>{r.title}</span>
          </span>
        </li>
        {w.freed.map((f) => (
          <li key={f.key} className={f.depth > 1 ? 'in' : ''}>
            <i aria-hidden="true" />
            <span className="sg-cx">
              <KeyChip k={f.key} href={f.url} />
              <span>{f.title}</span>
            </span>
            {f.urgency ? <span className="sg-cm">{cap(f.urgency)}</span> : null}
          </li>
        ))}
        {w.frees > w.freed.length ? (
          <li className="in">
            <i aria-hidden="true" />
            <span className="sg-cx">
              <span>{`and ${w.frees - w.freed.length} more`}</span>
            </span>
          </li>
        ) : null}
        {w.milestone && due ? (
          <li className="ms">
            <i aria-hidden="true" />
            <span className="sg-cx">
              <KeyChip k={w.milestone.key} href={w.milestone.url} />
              <span>{w.milestone.title}</span>
            </span>
            <span className="sg-cm">{`${calendarDay(w.milestone.date, dayOf(now))}, ${due.text === 'today' ? 'today' : due.n < 0 ? due.text : `in ${due.text}`}`}</span>
          </li>
        ) : null}
      </ol>
      </div>
    </details>
  );
}

/** How it got here: the run that acted on the item, folded, with its steps, time, and spend, and each step in order. */
export function History({ h }: { readonly h: HistoryView | null }) {
  if (!h) return null;
  const facts = [`${h.steps} step${h.steps === 1 ? '' : 's'}`, tookText(h.ms), ...(h.spend ? [`${money(h.spend.amount, h.spend.currency)} spent`] : [])];
  return (
    <details className="sg-how">
      <summary>
        <Icon name="right" size={12} />
        <b>How it got here</b>
        {facts.map((f) => (
          <span key={f}>{f}</span>
        ))}
      </summary>
      <ol className="sg-steps">
        {h.events.map((e, i) => (
          <li key={i}>
            <span className="sg-n">{i + 1}</span>
            <span className="sg-step">
              <KeyChip k={e.key} /> {e.what}
            </span>
            <Time at={e.at} title={whenText(e.at)}>
              {shortWhen(e.at)}
            </Time>
          </li>
        ))}
      </ol>
      {h.steps > h.events.length ? (
        <p className="sg-meta">
          <span>{`${h.steps - h.events.length} more steps on the run's page`}</span>
        </p>
      ) : null}
      <p className="sg-meta">
        <a className="link" href={runHref(h.id)}>{`Open ${h.name}`}</a>
      </p>
    </details>
  );
}

