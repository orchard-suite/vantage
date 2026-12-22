/**
 * The Journal's two pulses (VAN-3083): the month as a ribbon, one bar a day
 * as tall as the day is long, each a link to its day; and the day's writes
 * on a clock, colored by writer, running into the next morning when a job
 * still wrote then. A bar or a write says what it is on hover or focus.
 */
import { useEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react';
import type { JournalModel } from '../../../hub/src/web/journal-page.ts';
import { clockText, hourOf, journalHref, longMonth, monthDays, shiftMonth, shortDay, shortWeekday, weekday } from '../../../hub/src/web/journal-days.ts';
import { CHART_SERIES } from '../../../render/src/tokens.ts';
import { Icon } from '../kit/icon.tsx';

/** About how many bytes a word takes in a journal page, for a day whose text is not read. */
const BYTES_A_WORD = 6.3;

export const aboutWords = (bytes: number): number => Math.round(bytes / BYTES_A_WORD);

/** The color each writer takes, in the order they first wrote. */
/** The writers' colors: every chart color but the one deliveries wear. */
const WRITERS = CHART_SERIES.filter((c) => c !== 'violet');
export const writerColor = (i: number): string => `var(--path-${WRITERS[i % WRITERS.length]})`;

const count = (n: number): string => n.toLocaleString('en-US');

/** A hover line over a chart: the one under the pointer or the keyboard. */
function useTip(): { tip: { text: string; x: number } | undefined; on: (text: string) => { onMouseEnter: (e: MouseEvent<HTMLElement>) => void; onFocus: (e: FocusEvent<HTMLElement>) => void; onMouseLeave: () => void; onBlur: () => void } } {
  const [tip, setTip] = useState<{ text: string; x: number }>();
  const at = (text: string, el: HTMLElement) => {
    const box = el.closest('.jr-chart')?.getBoundingClientRect();
    const me = el.getBoundingClientRect();
    setTip({ text, x: box ? me.left + me.width / 2 - box.left : 0 });
  };
  return { tip, on: (text) => ({ onMouseEnter: (e) => at(text, e.currentTarget), onFocus: (e) => at(text, e.currentTarget), onMouseLeave: () => setTip(undefined), onBlur: () => setTip(undefined) }) };
}

const Tip = ({ tip }: { readonly tip: { text: string; x: number } | undefined }) =>
  tip ? (
    <span className="jr-tip" role="status" style={{ left: tip.x }}>
      {tip.text}
    </span>
  ) : null;

export function MonthRibbon({ v }: { readonly v: JournalModel }) {
  const { tip, on } = useTip();
  const sizes = new Map(v.days.map((d) => [d.day, d.size]));
  const most = Math.max(1, ...v.days.map((d) => d.size));
  const total = v.days.reduce((a, d) => a + d.size, 0);
  const days = monthDays(v.month);
  const title = longMonth(v.month);
  const strip = useRef<HTMLDivElement>(null);
  // A phone shows a part of the month: it opens on the day being read.
  useEffect(() => {
    const box = strip.current;
    const cur = box?.querySelector<HTMLElement>('[aria-current=date]');
    if (box && cur && box.scrollWidth > box.clientWidth) box.scrollLeft = cur.offsetLeft - box.clientWidth / 2;
  }, [v.day, v.month]);
  return (
    <section className="jr-month" aria-label={`Days of ${title}`}>
      <div className="jr-pl-head">
        <a className="btn sm icon ghost" href={journalHref(v.slug, { day: v.day, month: shiftMonth(v.month, -1) })} aria-label="Month before">
          <Icon name="left" size={14} />
        </a>
        <b>{title.split(' ')[0]}</b>
        <a className="btn sm icon ghost" href={journalHref(v.slug, { day: v.day, month: shiftMonth(v.month, 1) })} aria-label="Month after">
          <Icon name="right" size={14} />
        </a>
        <span className="sp" />
        <span>
          {v.days.length} of {days.length} days written{total ? ` · about ${count(aboutWords(total))} words` : ''}
        </span>
      </div>
      <div className="jr-chart jr-ribwrap" ref={strip}>
        <div className="jr-ribbon">
          {days.map((day) => {
            const size = sizes.get(day);
            const later = day > v.today;
            const end = weekday(day) === 0 || weekday(day) === 6;
            const cls = [size ? 'on' : '', day === v.day ? 'cur' : '', later ? 'fut' : '', end ? 'we' : ''].filter(Boolean).join(' ');
            const said = `${shortDay(day)}${size ? `, about ${count(aboutWords(size))} words` : later ? '' : ', nothing written'}`;
            return (
              <a key={day} href={journalHref(v.slug, { day })} className={cls || undefined} aria-label={said} {...on(said)} {...(day === v.day ? { 'aria-current': 'date' as const } : {})}>
                <b>
                  <i style={{ height: size && !later ? `${Math.max(4, Math.round(Math.sqrt(size / most) * 100))}%` : undefined }} />
                </b>
                <span className={day === v.today ? 'today' : undefined}>{Number(day.slice(8))}</span>
              </a>
            );
          })}
        </div>
        <Tip tip={tip} />
      </div>
    </section>
  );
}

/** Each half hour of the day that has writes, by writer: how many. */
function bins(v: JournalModel): { hour: number; writer: string; n: number }[] {
  const out = new Map<string, { hour: number; writer: string; n: number }>();
  for (const w of v.versions) {
    const hour = Math.floor(hourOf(w, v.day) * 2) / 2;
    const key = `${hour}|${w.writer}`;
    const b = out.get(key) ?? { hour, writer: w.writer, n: 0 };
    b.n++;
    out.set(key, b);
  }
  return [...out.values()];
}

const hourLabel = (h: number): string => {
  const at = h % 24;
  return at === 0 ? (h === 24 ? 'midnight' : '12a') : at === 12 ? 'noon' : `${at % 12}${at < 12 ? 'a' : 'p'}`;
};

export function DayPulse({ v, writers, h24 }: { readonly v: JournalModel; readonly writers: readonly string[]; readonly h24: boolean }) {
  const { tip, on } = useTip();
  const delivered = v.delivered.map((d) => ({ d, hour: hourOf(d, v.day) }));
  if (!v.versions.length && !delivered.length)
    return (
      <section className="jr-daypulse" aria-label="When this day was written">
        <div className="jr-pl-head">
          <b>Through the day</b>
        </div>
        <p className="jr-dp-none">No writes on this day.</p>
      </section>
    );
  const hours = [...v.versions.map((w) => hourOf(w, v.day)), ...delivered.map((x) => x.hour)];
  const start = Math.min(6, Math.floor(Math.min(...hours)));
  const end = Math.max(24, Math.ceil(Math.max(...hours)));
  const at = (h: number): string => `${((h - start) / (end - start)) * 100}%`;
  const all = bins(v);
  const most = Math.max(1, ...all.map((b) => b.n));
  const last = v.versions[0] ?? { on: v.day };
  const marks = [0, 6, 12, 18, 24, 30, 36, 42].filter((h) => h >= start && h <= end && (end - start <= 30 || h % 12 === 0));
  return (
    <section className="jr-daypulse" aria-label="When this day was written">
      <div className="jr-pl-head">
        <b>Through the day</b>
        <span className="sp" />
        <span>
          {v.versions.length} write{v.versions.length === 1 ? '' : 's'}
          {delivered.length ? ` · ${delivered.length} delivered` : ''}
        </span>
      </div>
      <div className="jr-chart">
        <div className="jr-dp">
          {end > 24 ? (
            <div className="jr-dp-next" style={{ left: at(24) }}>
              <span>{shortWeekday(last.on)}</span>
            </div>
          ) : null}
          {all.map((b) => {
            const said = `${clockText(Math.round((b.hour % 24) * 60), h24)}, ${b.n} write${b.n === 1 ? '' : 's'} by ${b.writer}`;
            // Writers in the same half hour stand side by side, never on top of each other.
            const beside = all.filter((x) => x.hour === b.hour).findIndex((x) => x.writer === b.writer);
            return <i key={`${b.hour}|${b.writer}`} tabIndex={0} aria-label={said} {...on(said)} style={{ left: `calc(${at(b.hour + 0.25)} + ${beside * 4}px)`, height: `${20 + (b.n / most) * 72}%`, background: writerColor(writers.indexOf(b.writer)) }} />;
          })}
          {delivered.map(({ d, hour }) => {
            const said = `${clockText(d.minute, h24)}, ${d.title} delivered`;
            return <em key={d.run} className="jr-dp-dl" tabIndex={0} aria-label={said} {...on(said)} style={{ left: at(hour) }} />;
          })}
        </div>
        <div className="jr-dp-hours" aria-hidden="true">
          {marks.map((h) => (
            <span key={h} className={h === end ? 'end' : undefined} style={{ left: at(h) }}>
              {hourLabel(h)}
            </span>
          ))}
        </div>
        <Tip tip={tip} />
      </div>
      <ul className="jr-legend">
        {writers.map((w, i) => (
          <li key={w}>
            <i style={{ background: writerColor(i) }} />
            {w}
          </li>
        ))}
        {delivered.length ? (
          <li>
            <i className="dl" />
            delivered by your jobs
          </li>
        ) : null}
      </ul>
    </section>
  );
}
