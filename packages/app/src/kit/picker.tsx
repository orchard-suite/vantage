/**
 * The picker (VANW-1356): a filter over a list the data sets, such as the
 * programs, the people, or the spaces a reader sees. A button names the
 * filter and its current choice; it opens a menu with a box to find one,
 * so fifty choices cost one line on the page, never a row of chips. A
 * bounded set the product fixes (a few states, a few views) stays a
 * segmented control.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Icon } from './icon.tsx';
import { useDismiss } from './controls.tsx';

export interface PickOption {
  readonly label: string;
  /** A link per option, for a filter the page reads from its address; else a button with this value. */
  readonly href?: string;
  readonly value?: string;
  readonly pressed?: boolean;
  /** How many the option holds, drawn at its end. */
  readonly count?: number;
}

/** The least room an open menu keeps from the window's edge, in pixels. */
const EDGE = 8;

/** Keeps an open menu inside the window: one that would cross an edge slides back in, so a narrow screen never scrolls sideways. */
export function useFit(open: boolean, menu: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = menu.current;
    if (!el) return;
    el.style.translate = '';
    if (!open) return;
    const r = el.getBoundingClientRect();
    const room = document.documentElement.clientWidth - EDGE;
    const over = r.right > room ? r.right - room : r.left < EDGE ? r.left - EDGE : 0;
    if (over) el.style.translate = `${-Math.min(over, r.left - EDGE)}px 0`;
  }, [open, menu]);
}

/** The fewest options before the menu offers a box to find one. */
export const FIND_FROM = 8;

export function Picker({ label, options, onPick, align = 'left' }: { readonly label: string; readonly options: readonly PickOption[]; readonly onPick?: (value: string) => void; readonly align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const at = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useFit(open, menu);
  const close = (): void => {
    setOpen(false);
    setQ('');
  };
  useDismiss(open, close, at);
  const find = options.length >= FIND_FROM;
  const current = options.find((o) => o.pressed) ?? options[0];
  const words = q.trim().toLowerCase();
  const shown = words ? options.filter((o) => o.label.toLowerCase().includes(words)) : options;
  useEffect(() => {
    if (!open) return;
    at.current?.querySelector<HTMLElement>(find ? '.pk-find' : '[aria-checked=true],[role=menuitemradio]')?.focus();
  }, [open, find]);
  const keys = (e: React.KeyboardEvent): void => {
    const list = [...(at.current?.querySelectorAll<HTMLElement>('[role=menuitemradio]') ?? [])];
    if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    const to = e.key === 'ArrowDown' ? (i + 1) % list.length : e.key === 'ArrowUp' ? (i <= 0 ? list.length - 1 : i - 1) : e.key === 'Home' && i >= 0 ? 0 : e.key === 'End' && i >= 0 ? list.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    list[to]?.focus();
  };
  const choose = (o: PickOption): void => {
    close();
    button.current?.focus();
    onPick?.(o.value ?? o.label);
  };
  return (
    <div className={`select pk${align === 'left' ? ' left' : ''}`} ref={at}>
      <button type="button" className="selbtn" aria-haspopup="menu" aria-expanded={open} ref={button} onClick={() => (open ? close() : setOpen(true))}>
        <span className="pk-l">{label}</span>
        <span className="lbl">{current?.label}</span>
        <Icon name="chevron" size={12} />
      </button>
      <div className={`menu pk-menu${open ? ' open' : ''}`} ref={menu} role="menu" aria-label={label} onKeyDown={keys}>
        {find ? <input className="field pk-find" type="search" placeholder={`Find ${label.toLowerCase()}`} aria-label={`Find ${label.toLowerCase()}`} value={q} onChange={(e) => setQ(e.target.value)} /> : null}
        <div className="pk-list">
          {shown.map((o, n) => {
            const inner = (
              <>
                <span className="pk-t">{o.label}</span>
                {o.count !== undefined ? <span className="pk-n">{o.count}</span> : null}
              </>
            );
            return o.href ? (
              <a key={n} role="menuitemradio" aria-checked={o.pressed === true} href={o.href} onClick={close}>
                {inner}
              </a>
            ) : (
              <button key={n} type="button" role="menuitemradio" aria-checked={o.pressed === true} onClick={() => choose(o)}>
                {inner}
              </button>
            );
          })}
          {shown.length ? null : <p className="pk-none">Nothing matches.</p>}
        </div>
      </div>
    </div>
  );
}
