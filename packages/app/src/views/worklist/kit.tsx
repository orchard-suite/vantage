/**
 * What the parts of the one work list share (VAN-5073): how its view is
 * drawn and the way to draw it another way, the one menu that is open and
 * what opened it, and a menu's lines. On a phone, and in a page as narrow
 * as one, a menu is a sheet from the foot.
 */
import { createContext, useContext, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { Shape } from '../../../../hub/src/web/worklist-model.ts';
import { useDismiss } from '../../kit/controls.tsx';
import { Icon } from '../../kit/icon.tsx';
import type { Field } from './fields.ts';
import type { ListModel } from './model.ts';

/** The menus of the list: one is open at a time. */
export type PopId = 'views' | 'filter' | 'group' | 'display' | 'save' | 'set' | 'plan' | 'aside';
export interface PopAt {
  readonly id: PopId;
  readonly from: HTMLElement;
  /** The field a chip opens the filter at. */
  readonly field?: Field | undefined;
}

export interface ListAt {
  readonly shape: Shape;
  readonly model: ListModel;
  /** Draws the view another way, keeping it as the reader's own; nothing puts it back to how it came. */
  readonly draw: (change: Partial<Shape> | undefined) => void;
  /** Opens a view as it comes. */
  readonly open: (view: string) => void;
  /** Narrows the view in force by a query of its own; an empty one takes everything a person added off. */
  readonly narrow: (added: string, replace?: boolean) => void;
  readonly phone: boolean;
  readonly folded: boolean;
  readonly fold: (on: boolean) => void;
  readonly pop: PopAt | undefined;
  readonly menu: (id: PopId, from: HTMLElement, field?: Field) => void;
  readonly shut: () => void;
}

export const ListContext = createContext<ListAt | null>(null);
export function useWorkList(): ListAt {
  const l = useContext(ListContext);
  if (!l) throw new Error('a part of the work list is drawn outside it');
  return l;
}

/** Room a menu keeps from the edges of the list. */
const EDGE = 8;

/** The menu that is open, under what opened it, or over it where there is no room below. */
export function Pop({ within, label, className, children }: { readonly within: RefObject<HTMLElement | null>; readonly label: string; readonly className: string; readonly children: ReactNode }) {
  const { pop, shut, phone } = useWorkList();
  const box = useRef<HTMLDivElement>(null);
  const from = useRef<HTMLElement | null>(null);
  from.current = pop?.from ?? null;
  useDismiss(true, shut, box, from);
  useLayoutEffect(() => {
    const el = box.current;
    const list = within.current;
    if (!el || !list || !pop) return;
    if (phone) return el.removeAttribute('style');
    const at = pop.from.getBoundingClientRect();
    const room = list.getBoundingClientRect();
    const tall = el.offsetHeight;
    const below = at.bottom + EDGE + tall <= document.documentElement.clientHeight;
    el.style.top = `${Math.max(EDGE, below ? at.bottom - room.top + EDGE - 2 : at.top - room.top - tall - EDGE)}px`;
    el.style.left = `${Math.max(EDGE, Math.min(at.left - room.left, room.width - el.offsetWidth - EDGE))}px`;
  });
  useLayoutEffect(() => {
    const el = box.current;
    const back = pop?.from;
    (el?.querySelector<HTMLElement>('input,[aria-checked=true]') ?? el?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
    return () => {
      if (back?.isConnected && (el?.contains(document.activeElement) || document.activeElement === document.body)) back.focus({ preventScroll: true });
    };
  }, []);
  const keys = (e: KeyboardEvent): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const at = document.activeElement?.closest('[data-pane]') ?? box.current;
    const list = [...(at?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])];
    const i = list.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    list[(i + (e.key === 'ArrowDown' ? 1 : list.length - (i < 0 ? 0 : 1))) % list.length]?.focus();
  };
  return (
    <div ref={box} className={`wl-pop ${className}`} role="dialog" aria-label={label} onKeyDown={keys}>
      {children}
    </div>
  );
}

/** A line of a menu: a tick where it is on, its words, and a word or a number at its end. */
export function Opt({ text, small, end, on, tick, more, disabled, onPick, onHover }: { readonly text: ReactNode; readonly small?: ReactNode; readonly end?: ReactNode; readonly on?: boolean; /** The list shows which of its lines are on, one or several. */ readonly tick?: 'one' | 'many'; readonly more?: boolean; readonly disabled?: boolean; readonly onPick?: (() => void) | undefined; readonly onHover?: () => void }) {
  return (
    <button type="button" className={`wl-opt${on && !tick ? ' on' : ''}`} disabled={disabled} {...(tick ? { role: tick === 'one' ? 'menuitemradio' : 'menuitemcheckbox', 'aria-checked': on === true } : {})} onClick={onPick} {...(onHover ? { onMouseEnter: onHover } : {})}>
      {tick ? (
        <span className="wl-ck" aria-hidden="true">
          {on ? <Icon name="check" size={13} /> : null}
        </span>
      ) : null}
      <span className="wl-ow">
        {text}
        {small ? <small>{small}</small> : null}
      </span>
      {end === undefined || end === null || end === '' ? null : <i>{end}</i>}
      {more ? <Icon name="right" size={12} className="wl-go" /> : null}
    </button>
  );
}

/** A row of choices a person turns on and off. */
export function Pills<T extends string>({ of, on, word, pick, label }: { readonly of: readonly T[]; readonly on: (x: T) => boolean; readonly word: (x: T) => string; readonly pick: (x: T) => void; readonly label: string }) {
  return (
    <div className="wl-pills" role="group" aria-label={label}>
      {of.map((x) => (
        <button key={x} type="button" aria-pressed={on(x)} onClick={() => pick(x)}>
          {word(x)}
        </button>
      ))}
    </div>
  );
}
