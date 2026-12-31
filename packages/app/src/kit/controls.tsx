/**
 * The grammar's controls (VAN-5017): the menu button, the segmented control,
 * and the Display popover. Each closes on Escape and on a click outside, and
 * a menu moves with the arrow keys. Never a native select.
 */
import { Alert } from './alert.tsx';
import { use, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useStopped } from '../lib/release.ts';
import { isMovedOn, MovedFoot } from '../lib/seen.ts';
import { Icon, type IconName } from './icon.tsx';

/** Closes an open popover on a click outside it or Escape. */
export function useDismiss(open: boolean, close: () => void, ...inside: React.RefObject<HTMLElement | null>[]): void {
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent): void => {
      if (!inside.some((r) => r.current?.contains(e.target as Node))) close();
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener('mousedown', click);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('mousedown', click);
      document.removeEventListener('keydown', key, true);
    };
  }, [open, close, ...inside]);
}

export interface MenuItem {
  readonly label: string;
  /** A link the item opens; else it is a choice the menu reports with its value. */
  readonly href?: string;
  readonly value?: string;
  /** The current choice of a menu that picks one. */
  readonly checked?: boolean;
  readonly icon?: IconName;
  /** A mark drawn before the label in place of an icon: a person's face, an agent's. */
  readonly lead?: ReactNode;
  /** How many the choice holds, at the item's right. */
  readonly count?: number;
  /** The link is a file to keep, not a page to open. */
  readonly download?: true;
}

/** A menu button: bordered, with a chevron, that opens a role=menu popover. A pick of a choice closes it and calls `onPick` with its value. */
export function MenuButton({ label, items, ariaLabel, align, onPick, current: shown, className }: { readonly label: string; readonly items: readonly MenuItem[]; readonly ariaLabel?: string; readonly align?: 'left' | 'right'; readonly onPick?: (value: string) => void; readonly current?: ReactNode; /** A look of its own for a button that reads as words, with no chevron. */ readonly className?: string }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = (): void => setOpen(false);
  useDismiss(open, close, at);
  const pick = items.some((i) => i.checked !== undefined);
  const current = shown ?? items.find((i) => i.checked)?.label ?? label;
  useEffect(() => {
    if (open) at.current?.querySelector<HTMLElement>('[aria-checked=true],[role^=menuitem]')?.focus();
  }, [open]);
  const keys = (e: React.KeyboardEvent): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const list = [...(at.current?.querySelectorAll<HTMLElement>('[role^=menuitem]') ?? [])];
    const i = list.indexOf(document.activeElement as HTMLElement);
    list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus();
  };
  return (
    <div className={`select${align === 'left' ? ' left' : ''}`} ref={at}>
      <button type="button" className={className ?? 'selbtn'} aria-haspopup="menu" aria-expanded={open} {...(ariaLabel ? { 'aria-label': ariaLabel } : {})} ref={button} onClick={() => setOpen(!open)}>
        <span className="lbl">{current}</span>
        {className ? null : <Icon name="chevron" size={12} />}
      </button>
      <div className={`menu${open ? ' open' : ''}`} role="menu" onKeyDown={keys}>
        {items.map((i, n) => {
          const lead = i.lead ?? (i.icon ? <Icon name={i.icon} size={14} /> : null);
          if (i.href)
            return (
              <a key={n} role="menuitem" href={i.href} onClick={close} {...(i.download ? { download: true, 'data-full': '' } : {})} {...(i.checked ? { 'aria-current': 'true' as const } : {})}>
                {lead}
                {i.label}
                {i.count !== undefined ? <span className="k">{i.count.toLocaleString('en-US')}</span> : null}
              </a>
            );
          return (
            <button
              key={n}
              type="button"
              role={pick ? 'menuitemradio' : 'menuitem'}
              {...(pick ? { 'aria-checked': i.checked === true } : {})}
              onClick={() => {
                close();
                button.current?.focus();
                onPick?.(i.value ?? i.label);
              }}
            >
              {lead}
              {i.label}
              {i.count !== undefined ? <span className="k">{i.count.toLocaleString('en-US')}</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface SegOption {
  readonly label: string;
  /** A link per option, for a choice the page reads from its address; else a button with this value. */
  readonly href?: string;
  readonly value?: string;
  readonly pressed?: boolean;
  readonly icon?: IconName;
  /** How many the option holds, drawn under its label: a queue's tabs. */
  readonly count?: number;
  /** A button option that cannot be picked here. */
  readonly disabled?: boolean;
}

/** A segmented control: fits its content on a desktop and fills the width on a phone. */
export function Segmented({ label, options, onPick, className }: { readonly label: string; readonly options: readonly SegOption[]; readonly onPick?: (value: string) => void; readonly className?: string }) {
  return (
    <div className={`seg vt-seg${className ? ` ${className}` : ''}`} role="group" aria-label={label}>
      {options.map((o, i) => {
        const inner = (
          <>
            {o.icon ? <Icon name={o.icon} size={14} /> : null}
            {o.count !== undefined ? (
              <>
                <span className="seg-l">{o.label}</span>
                <span className="seg-n">{o.count}</span>
              </>
            ) : (
              o.label
            )}
          </>
        );
        return o.href ? (
          <a key={i} href={o.href} {...(o.pressed ? { 'aria-current': 'page' as const } : {})}>
            {inner}
          </a>
        ) : (
          <button key={i} type="button" aria-pressed={o.pressed === true} disabled={o.disabled} data-value={o.value} onClick={() => onPick?.(o.value ?? o.label)}>
            {inner}
          </button>
        );
      })}
    </div>
  );
}

/** The Display popover: a bordered button that opens a dialog; the contents are the view's own. */
export function DisplayPop({ label = 'Display', icon = 'sliders', children }: { readonly label?: string; readonly icon?: IconName; readonly children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const at = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), at);
  return (
    <div className="pop-at" ref={at}>
      <button type="button" className="btn sm" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <Icon name={icon} size={14} />
        <span className="pop-l">{label}</span>
      </button>
      <div className={`pop${open ? ' open' : ''}`} id={id} role="dialog" aria-label={`${label} options`}>
        {children}
      </div>
    </div>
  );
}

/** A small "i" that opens what there is to know of the thing it sits on. */
export function AboutPop({ label = 'About this', children }: { readonly label?: string; readonly children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const at = useRef<HTMLSpanElement>(null);
  useDismiss(open, () => setOpen(false), at);
  return (
    <span className="pop-at help-at" ref={at}>
      <button type="button" className="ib help-b" aria-label={label} title={label} aria-expanded={open} {...(open ? { 'aria-controls': id } : {})} onClick={() => setOpen(!open)}>
        <Icon name="info" size={15} />
      </button>
      {open ? (
        <span className="pop help-pop open" id={id} role="dialog" aria-label={label}>
          {children}
        </span>
      ) : null}
    </span>
  );
}

/** A button named for the words it opens, for what a page's top explains one part at a time. */
export function PopButton({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const at = useRef<HTMLSpanElement>(null);
  useDismiss(open, () => setOpen(false), at);
  return (
    <span className="pop-at" ref={at}>
      <button type="button" className="selbtn" aria-expanded={open} {...(open ? { 'aria-controls': id } : {})} onClick={() => setOpen(!open)}>
        <span className="lbl">{label}</span>
        <Icon name="chevron" size={12} />
      </button>
      {open ? (
        <span className="pop help-pop open" id={id} role="dialog" aria-label={label}>
          {children}
        </span>
      ) : null}
    </span>
  );
}

/** A button that copies text, and says it did for a moment. */
export function CopyButton({ text, label, className = 'ib', children }: { readonly text: string; readonly label: string; readonly className?: string; readonly children?: ReactNode }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button type="button" className={`${className}${done ? ' soft' : ''}`} aria-label={done ? 'Copied' : label} title={label} onClick={() => void navigator.clipboard?.writeText(text).then(() => setDone(true))}>
      {children ?? <Icon name="copy" size={14} />}
    </button>
  );
}

/** Where a write's refusal shows, in the hub's own words; hidden while there is none. */
export function WriteError({ text }: { readonly text: string | null }) {
  const foot = use(MovedFoot);
  const moved = isMovedOn(text);
  useEffect(() => {
    if (moved) foot?.(text);
  }, [foot, moved, text]);
  if (!text || (moved && foot)) return null;
  return moved ? (
    <MovedLine text={text} />
  ) : (
    <Alert tone="bad" live>
      {text}
    </Alert>
  );
}

/** A press refused because the thing moved on since its page was read. A page that no longer updates offers its Reload; one that does has read itself again. */
export function MovedLine({ text }: { readonly text: string }) {
  const stopped = useStopped();
  const act = stopped ? (
    <button type="button" className="btn sm" onClick={() => location.reload()}>
      Reload
    </button>
  ) : undefined;
  return (
    <Alert tone="warn" icon="refresh" live closable={!stopped} act={act}>
      {text}
    </Alert>
  );
}

/** Says a note typed beside a refused press is safe across the reload the page asks for. */
export function KeptNote({ error, text }: { readonly error: string | null; readonly text: string }) {
  return useStopped() && isMovedOn(error) && text.trim() ? <p className="kept-note">Your note is kept, and is still here after you reload.</p> : null;
}

/** An on and off switch: a button with role=switch, drawn by its state. */
export const Switch = ({ on, label, disabled, onFlip }: { readonly on: boolean; readonly label: string; readonly disabled?: boolean; readonly onFlip: (on: boolean) => void }) => (
  <button type="button" role="switch" className="switch" aria-checked={on} aria-label={label} disabled={disabled === true} onClick={() => onFlip(!on)} />
);
