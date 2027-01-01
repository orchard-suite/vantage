/**
 * What a record's page and the view of its ties share: the contents beside
 * the text, which say where the reader is in it, the same contents as a
 * menu on a phone, a record's status, and a list that shows its first rows.
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { DecisionStatus } from '../../../hub/src/decisions/types.ts';
import { Icon } from '../kit/icon.tsx';

/** One line of the contents: a part of the page by its id, or another page by its address. */
export interface Entry {
  readonly label: string;
  readonly id?: string;
  readonly href?: string;
  readonly count?: string | number;
  readonly sub?: boolean;
  readonly bad?: boolean;
}

/** How far under the top of the window a part counts as the one being read. */
const READ_LINE = 160;

/** The part the reader is in: the last one whose top has passed the reading line. */
function useReading(ids: readonly string[]): string | undefined {
  const [at, setAt] = useState(ids[0]);
  const key = ids.join(' ');
  useEffect(() => {
    let frame = 0;
    const read = (): void => {
      frame = 0;
      const all = key.split(' ');
      setAt(all.filter((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= READ_LINE).at(-1) ?? all[0]);
    };
    const moved = (): void => {
      frame ||= requestAnimationFrame(read);
    };
    read();
    document.addEventListener('scroll', moved, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', moved, { capture: true });
      cancelAnimationFrame(frame);
    };
  }, [key]);
  return at;
}

const to = (e: Entry): string => e.href ?? `#${e.id}`;
const look = (e: Entry): string | undefined => [e.sub && 'sub', e.bad && 'bad'].filter(Boolean).join(' ') || undefined;
const Count = ({ e }: { readonly e: Entry }) => (e.count === undefined ? null : <i>{e.count}</i>);

/** The contents rail; `back` leads out of the page, over them, and `foot` is where it sits in its list, under them. */
export function Contents({ of, back, foot }: { readonly of: readonly Entry[]; readonly back?: ReactNode; readonly foot?: ReactNode }) {
  const at = useReading(of.flatMap((e) => (e.id ? [e.id] : [])));
  return (
    <nav className="rd-toc" aria-label="Contents">
      {back}
      {of.map((e) => (
        <a key={to(e)} href={to(e)} className={look(e)} {...(e.id === at ? { 'aria-current': 'location' as const } : {})}>
          {e.label}
          <Count e={e} />
        </a>
      ))}
      {foot}
    </nav>
  );
}

/** The contents as a menu in the page, where there is no room beside it; `place` is where the record sits in its list. */
export function ContentsMenu({ of, back, place }: { readonly of: readonly Entry[]; readonly back?: { readonly href: string; readonly label: string } | undefined; readonly place?: string | undefined }) {
  const [open, setOpen] = useState(false);
  const shut = (): void => setOpen(false);
  return (
    <details className="rd-menu" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span>
          Contents
          <Icon name="chevron" size={12} />
        </span>
        {place ? <span className="rd-mute">{place}</span> : null}
      </summary>
      {back ? (
        <a className="back" href={back.href}>
          {back.label}
        </a>
      ) : null}
      {of.map((e) => (
        <a key={to(e)} href={to(e)} className={look(e)} onClick={shut}>
          {e.label}
          <Count e={e} />
        </a>
      ))}
    </details>
  );
}

/** A record's status: a dot and its word. */
export const Standing = ({ status, label }: { readonly status: DecisionStatus; readonly label: string }) => <span className={`rd-st ${status}`}>{label}</span>;

/** The first rows of a list, then the rest on a press. */
export function Few<T>({ of, first, more, children }: { readonly of: readonly T[]; readonly first: number; readonly more: (n: number) => string; readonly children: (x: T, i: number) => ReactNode }) {
  const [all, setAll] = useState(false);
  const rest = of.length - first;
  return (
    <>
      {(all ? of : of.slice(0, first)).map(children)}
      {rest > 0 && !all ? (
        <button type="button" className="rd-more" onClick={() => setAll(true)}>
          {more(rest)}
        </button>
      ) : null}
    </>
  );
}
