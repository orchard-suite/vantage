/**
 * The Agents day's pager (VANW-1365): back and forward to the nearest day
 * agents worked, the day shown with a calendar that marks every such day,
 * and Now, which scrolls today back to the present or comes back to today
 * from a day that is over.
 */
import { useRef, useState } from 'react';
import type { DayPager } from '../../../hub/src/web/floor-page.ts';
import { useDismiss } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { useFit } from '../kit/picker.tsx';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEK = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const DAY = 86_400_000;

/** The page for a day: the pager's base with the day named, or the base itself for today. */
export const dayHref = (p: DayPager, day: string): string => (day === p.today ? p.base : `${p.base}${p.base.includes('?') ? '&' : '?'}day=${day}`);

/** The days of a month's grid, YYYY-MM-DD, from the Sunday on or before its first to fill whole weeks; null for a cell outside it. */
export function monthCells(month: string): (string | null)[] {
  const first = Date.parse(`${month}-01T00:00:00Z`);
  const lead = new Date(first).getUTCDay();
  const days = new Date(Date.UTC(new Date(first).getUTCFullYear(), new Date(first).getUTCMonth() + 1, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let i = 0; i < days; i++) cells.push(new Date(first + i * DAY).toISOString().slice(0, 10));
  while (cells.length % 7) cells.push(null);
  return cells;
}

const shift = (month: string, n: number): string => {
  const d = new Date(`${month}-01T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)).toISOString().slice(0, 7);
};

function Calendar({ p }: { readonly p: DayPager }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(p.day.slice(0, 7));
  const at = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), at);
  useFit(open, menu);
  const ran = new Set(p.active);
  const first = (p.active[0] ?? p.today).slice(0, 7);
  const last = p.today.slice(0, 7);
  const [y, m] = month.split('-').map(Number) as [number, number];
  const count = p.active.filter((d) => d.startsWith(month)).length;
  return (
    <div className="select left" ref={at}>
      <button type="button" className="btn sm" aria-haspopup="dialog" aria-expanded={open} title="Pick a day" onClick={() => (open ? setOpen(false) : (setMonth(p.day.slice(0, 7)), setOpen(true)))}>
        <Icon name="calendar" size={13} />
        {p.label}
      </button>
      <div className={`menu cal-menu${open ? ' open' : ''}`} ref={menu} role="dialog" aria-label="Pick a day">
        <div className="cal-h">
          <button type="button" className="btn ghost sm icon" aria-label="Month before" disabled={month <= first} onClick={() => setMonth(shift(month, -1))}>
            <Icon name="left" size={13} />
          </button>
          <span>
            {`${MONTHS[m - 1]} ${y}`} <span className="cal-n">{count ? `${count} ${count === 1 ? 'day' : 'days'} with agents` : 'no agents'}</span>
          </span>
          <button type="button" className="btn ghost sm icon" aria-label="Month after" disabled={month >= last} onClick={() => setMonth(shift(month, 1))}>
            <Icon name="right" size={13} />
          </button>
        </div>
        <div className="cal-g">
          {WEEK.map((w) => (
            <span key={w} aria-hidden="true">
              {w}
            </span>
          ))}
          {monthCells(month).map((d, i) => {
            if (!d) return <i key={i} />;
            const n = Number(d.slice(8));
            const cls = `cal-d${ran.has(d) ? ' ran' : ''}${d === p.today ? ' today' : ''}`;
            if (d > p.today) return <span key={d} className={`${cls} off`} aria-hidden="true">{n}</span>;
            return (
              <a key={d} className={cls} href={dayHref(p, d)} aria-current={d === p.day ? 'date' : undefined} aria-label={`${d}${ran.has(d) ? ', agents ran' : ''}`}>
                {n}
              </a>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function Pager({ p, onNow }: { readonly p: DayPager; readonly onNow: () => void }) {
  const step = (to: DayPager['prev'], icon: 'left' | 'right', word: string) =>
    to ? (
      <a className="btn sm icon" href={to.href} aria-label={`${word}: ${to.label}`} title={to.label}>
        <Icon name={icon} size={14} />
      </a>
    ) : (
      <span className="btn sm icon" role="link" aria-disabled="true" aria-label={`${word}: none`}>
        <Icon name={icon} size={14} />
      </span>
    );
  return (
    <div className="fl-pager" role="group" aria-label="Day">
      {step(p.prev, 'left', 'Day before with agents')}
      <Calendar p={p} />
      {step(p.next, 'right', 'Day after')}
      {p.day === p.today ? (
        <button type="button" className="btn sm" title="Back to now" onClick={onNow}>
          Now
        </button>
      ) : (
        <a className="btn sm" href={p.base} title="Back to today">
          Now
        </a>
      )}
    </div>
  );
}
