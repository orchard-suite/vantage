/**
 * The picker (VANW-1356): a filter over a list the data sets, such as the
 * programs, the people, or the spaces a reader sees. A button names the
 * filter and its current choice; it opens a menu with a box to find one,
 * so fifty choices cost one line on the page, never a row of chips. A
 * bounded set the product fixes (a few states, a few views) stays a
 * segmented control.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Icon, type IconName } from './icon.tsx';
import { useDismiss } from './controls.tsx';

export interface PickOption {
  readonly label: string;
  /** A link per option, for a filter the page reads from its address; else a button with this value. */
  readonly href?: string;
  readonly value?: string;
  readonly pressed?: boolean;
  /** How many the option holds, drawn at its end. */
  readonly count?: number;
  /** Its icon, before its name, on the button too while it is the choice. */
  readonly icon?: IconName;
  /** A word drawn small at its end, such as the space a dashboard is from. */
  readonly note?: string;
  /** The heading it sits under: a new heading starts where it changes from the option before. */
  readonly group?: string;
}

/** The least room an open menu keeps from the window's edge, in pixels. */
const EDGE = 8;

/** The left and right a menu may use: the screen, cut to the pane that scrolls around it, which hides what hangs past its side. A pane inside the box the menu is placed from hides none of it. */
function roomOf(el: HTMLElement): { readonly from: number; readonly to: number } {
  let from = 0;
  let to = document.documentElement.clientWidth;
  const box = el.offsetParent;
  if (getComputedStyle(el).position !== 'fixed')
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement)
      if (up.contains(box) && getComputedStyle(up).overflowX !== 'visible') {
        const r = up.getBoundingClientRect();
        from = Math.max(from, r.left);
        to = Math.min(to, r.right);
      }
  return { from: from + EDGE, to: to - EDGE };
}

/** Keeps an open menu inside the window: one that would cross an edge slides back in, so a narrow screen never scrolls sideways. */
export function useFit(open: boolean, menu: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = menu.current;
    if (!el) return;
    el.style.translate = '';
    if (!open) return;
    const r = el.getBoundingClientRect();
    const { from, to } = roomOf(el);
    const over = r.right > to ? r.right - to : r.left < from ? r.left - from : 0;
    if (over) el.style.translate = `${-Math.min(over, r.left - from)}px 0`;
  }, [open, menu]);
}

/** The fewest options before the menu offers a box to find one. */
export const FIND_FROM = 8;

/**
 * `bare` keeps the label for a screen reader alone, for a picker whose
 * choice names itself (a page's own views); `tally` says on the button how
 * many choices there are; `foot` sits under the list, for what makes a new
 * choice.
 */
export function Picker({ label, options, onPick, align = 'left', bare = false, tally = false, foot }: { readonly label: string; readonly options: readonly PickOption[]; readonly onPick?: (value: string) => void; readonly align?: 'left' | 'right'; readonly bare?: boolean; readonly tally?: boolean; readonly foot?: ReactNode }) {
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
    <div className={`select pk${align === 'left' ? ' left' : ''}${bare ? ' bare' : ''}`} ref={at}>
      <button type="button" className="selbtn" aria-haspopup="menu" aria-expanded={open} {...(bare ? { 'aria-label': `${label}: ${current?.label ?? ''}` } : {})} ref={button} onClick={() => (open ? close() : setOpen(true))}>
        {bare ? null : <span className="pk-l">{label}</span>}
        {current?.icon ? <Icon name={current.icon} size={14} /> : null}
        <span className="lbl">{current?.label}</span>
        {tally ? <span className="pk-tally">{options.length}</span> : null}
        <Icon name="chevron" size={12} />
      </button>
      <div className={`menu pk-menu${open ? ' open' : ''}`} ref={menu} role="menu" aria-label={label} onKeyDown={keys}>
        {find ? <input className="field pk-find" type="search" placeholder={`Find ${label.toLowerCase()}`} aria-label={`Find ${label.toLowerCase()}`} value={q} onChange={(e) => setQ(e.target.value)} /> : null}
        <div className="pk-list">
          {shown.map((o, n) => {
            const inner = (
              <>
                {o.icon ? <Icon name={o.icon} size={14} /> : null}
                <span className="pk-t">{o.label}</span>
                {o.note ? <small className="pk-note">{o.note}</small> : null}
                {o.count !== undefined ? <span className="pk-n">{o.count}</span> : null}
              </>
            );
            const item = o.href ? (
              <a key={n} role="menuitemradio" aria-checked={o.pressed === true} href={o.href} onClick={close}>
                {inner}
              </a>
            ) : (
              <button key={n} type="button" role="menuitemradio" aria-checked={o.pressed === true} onClick={() => choose(o)}>
                {inner}
              </button>
            );
            return o.group && o.group !== shown[n - 1]?.group ? [<p key={`g${n}`} className="pk-g" role="presentation">{o.group}</p>, item] : item;
          })}
          {shown.length ? null : <p className="pk-none">Nothing matches.</p>}
        </div>
        {foot ? <div className="pk-foot">{foot}</div> : null}
      </div>
    </div>
  );
}
