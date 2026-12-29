/**
 * What an epic needs from other epics before it can go to its end, and the
 * two ways on: all of it in order, or only its own parts (VAN-3180). New
 * plan and every Start on an epic show this one sheet.
 */
import { Icon } from '../kit/icon.tsx';
import { count } from './orchestrate-model.ts';

export interface SheetNeed {
  readonly parts: number;
  readonly epics: readonly { readonly key: string; readonly title?: string; readonly href?: string; readonly n: number; readonly of: number }[];
  readonly loose: readonly { readonly key: string; readonly title?: string; readonly href?: string }[];
  readonly begins?: string;
}

/** "This one needs 11 parts from 3 other epics first", and only the parts where some are in none, or in one the reader may not see. */
function head(n: SheetNeed): string {
  const all = n.epics.reduce((t, e) => t + e.n, 0) === n.parts;
  return `This one needs ${count(n.parts, 'part')}${all ? ` from ${n.epics.length === 1 ? 'another epic' : `${n.epics.length} other epics`}` : ''} first`;
}

/** What becomes of its own parts when the rest is left. */
function alone(own: number, free: number, parts: number): string {
  const rest = `until someone starts the other ${parts === 1 ? 'one' : parts}`;
  if (!free) return `${own === 1 ? 'Only its 1' : `Only its ${own}`} would sit still ${rest}.`;
  return free === own ? `Its own ${own === 1 ? 'part' : own} could start now, and could not finish ${rest}.` : `Of its own ${own}, ${free} could start now. The rest would sit still ${rest}.`;
}

const Key = ({ k, title, href }: { readonly k: string; readonly title?: string | undefined; readonly href?: string | undefined }) =>
  href ? (
    <a className="k" href={href} {...(title ? { title } : {})}>
      {k}
    </a>
  ) : (
    <span className="k" {...(title ? { title } : {})}>
      {k}
    </span>
  );

export function NeedSheet({ need, own, free, all, only, busy, play }: { readonly need: SheetNeed; /** Its own parts to start or plan, and how many could start now. */ readonly own: number; readonly free: number; readonly all?: { readonly label: string; readonly go: () => void }; readonly only: { readonly go: () => void }; readonly busy: boolean; /** The presses start work, so the first wears the mark of a start. */ readonly play?: boolean }) {
  return (
    <div className="need">
      <h4>{head(need)}</h4>
      <ul>
        {need.epics.map((e) => (
          <li key={e.key}>
            <Key k={e.key} title={e.title} href={e.href} />
            <span>{e.n === e.of ? (e.of === 1 ? 'its 1 part' : `all ${e.of} parts`) : `${e.n} of its ${e.of} parts`}</span>
          </li>
        ))}
        {need.loose.map((x) => (
          <li key={x.key}>
            <Key k={x.key} href={x.href} />
            <span>{x.title ?? 'in no epic'}</span>
          </li>
        ))}
      </ul>
      <div className="r">
        {all ? (
          <button type="button" className="btn p primary" disabled={busy} onClick={all.go}>
            {play ? <Icon name="play" size={12} /> : null}
            {all.label}
          </button>
        ) : null}
        <button type="button" className="btn" disabled={busy} onClick={only.go}>
          Only its {own}
        </button>
      </div>
      <p>
        {need.begins ? (
          <>
            It begins with <span className="k">{need.begins}</span>.{' '}
          </>
        ) : null}
        {alone(own, free, need.parts)}
      </p>
    </div>
  );
}
