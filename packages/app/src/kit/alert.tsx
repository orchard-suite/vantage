/**
 * The one alert (VAN-5067 point 3): every notice, warning, error, and
 * banner is one line, an icon, a sentence, at most one act, and a close.
 * Its tone carries the emphasis, never its size. Words that do not fit end
 * in an ellipsis and open whole on demand, as does any detail behind it. A
 * close named by `keep` stays closed on that browser; any other stays
 * closed until its words change.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icon.tsx';

export type AlertTone = 'info' | 'ok' | 'warn' | 'bad';

const TONE_ICON: Readonly<Record<AlertTone, IconName>> = { info: 'info', ok: 'check', warn: 'warn', bad: 'error' };
const kept = (keep: string | undefined): boolean => keep !== undefined && typeof localStorage !== 'undefined' && localStorage.getItem(keep) === '1';

export function Alert({
  tone = 'info',
  icon,
  children,
  act,
  more,
  keep,
  closable = true,
  label,
  live,
  className,
}: {
  readonly tone?: AlertTone;
  /** In place of the tone's own icon, where the notice names a thing: a lock, a person. */
  readonly icon?: IconName;
  /** The sentence. */
  readonly children: ReactNode;
  /** Its one act: a link, a button, or a small form. */
  readonly act?: ReactNode;
  /** Detail that opens on demand under the line. */
  readonly more?: ReactNode;
  /** Closing it keeps it closed on this browser, under this storage key. */
  readonly keep?: string;
  /** Whether it has a close; one a person must act on to clear, such as viewing as someone else, has none. */
  readonly closable?: boolean;
  readonly label?: string;
  /** An error a write just met is said aloud; a standing notice is not. */
  readonly live?: boolean;
  readonly className?: string;
}) {
  const [shut, setShut] = useState(() => kept(keep));
  const [open, setOpen] = useState(false);
  const words = typeof children === 'string' ? children : undefined;
  // A notice whose words change is a new notice: it shows again.
  useEffect(() => {
    if (!keep) setShut(false);
    setOpen(false);
  }, [words, keep]);
  if (shut) return null;
  return (
    <div className={`alert ${tone}${open ? ' open' : ''}${className ? ` ${className}` : ''}`} role={live ? 'alert' : tone === 'bad' || tone === 'warn' ? 'status' : 'note'} {...(label ? { 'aria-label': label } : {})}>
      <div className="alert-line">
        <Icon name={icon ?? TONE_ICON[tone]} size={14} />
        <span className="alert-t" {...(words ? { title: words } : {})} onClick={() => more === undefined && setOpen((o) => !o)}>
          {children}
        </span>
        {more !== undefined ? (
          <button type="button" className="alert-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? 'Less' : 'More'}
          </button>
        ) : null}
        {act !== undefined ? <span className="alert-act">{act}</span> : null}
        {closable ? (
          <button
            type="button"
            className="ib alert-x"
            aria-label="Close"
            title="Close"
            onClick={() => {
              if (keep) localStorage.setItem(keep, '1');
              setShut(true);
            }}
          >
            <Icon name="close" size={13} />
          </button>
        ) : null}
      </div>
      {open && more !== undefined ? <div className="alert-body">{more}</div> : null}
    </div>
  );
}
