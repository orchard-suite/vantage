/**
 * What every widget wears (VAN-5058): its name, its count, a link to the
 * page that holds all of it, and, while the page is customized, the sizes
 * its kind offers and Hide on Today, or on a dashboard its sizes, its moves,
 * and Remove (`CellEditContext`), so both pages change a widget the same way. An instrument (`Instrument`) is a widget whose
 * small size is a number, a small picture, and one sentence; it opens in
 * place to show what its next size shows, without changing what the
 * person keeps. One that needs the person opens so at first, so what it
 * counts is named where it is counted. An instrument never draws a big zero:
 * at zero it says its sentence alone, and one with nothing to count yet says
 * what would be there and how it fills (`EmptyState`, VAN-5066).
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { SIZE_WORD, WIDGETS, type WidgetKind, type WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { WIDTHS, WIDTH_WORD, type Width } from '../../../hub/src/widgets/panel/names.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { EmptyState } from '../kit/empty-state.tsx';

/** What a page that customizes hands its widgets: none while it is not customized. */
export interface Customize {
  readonly size: (kind: WidgetKind, size: WidgetSize) => void;
  readonly hide: (kind: WidgetKind) => void;
}

export const CustomizeContext = createContext<Customize | undefined>(undefined);

/** One widget's own controls on a dashboard while it is customized: it may sit there twice, so each holds its own. */
export interface CellEdit {
  /** Its name in the controls' labels, such as "Item SHOP-12". */
  readonly label: string;
  readonly size: (size: WidgetSize) => void;
  readonly earlier?: (() => void) | undefined;
  readonly later?: (() => void) | undefined;
  readonly remove: () => void;
  /** A panel's width, in place of sizes (VAN-5072). */
  readonly width?: { readonly now: Width; readonly set: (w: Width) => void } | undefined;
  /** Opens the builder on a panel. */
  readonly edit?: (() => void) | undefined;
}

export const CellEditContext = createContext<CellEdit | undefined>(undefined);

/** The words a dashboard gave one widget (VAN-5072): its title in place of its kind's name, and a line under it. */
export interface SlotWords {
  readonly title?: string | undefined;
  readonly subtitle?: string | undefined;
}

export const SlotWordsContext = createContext<SlotWords>({});

/** The page that holds all of a widget's things, as its header links it. */
export interface More {
  readonly href: string;
  readonly text: string;
}

/** The sizes a kind offers, then Hide on Today, or the moves and Remove on a dashboard, while the page is customized. */
function Controls({ kind, size }: { readonly kind: WidgetKind; readonly size: WidgetSize }) {
  const c = useContext(CustomizeContext);
  const cell = useContext(CellEditContext);
  if (!c && !cell) return null;
  const w = WIDGETS[kind];
  const name = cell?.label ?? w.name;
  return (
    <span className="wg-ed">
      {w.sizes.length > 1 ? (
        <span className="wg-sz" role="radiogroup" aria-label={`How much ${name} shows`}>
          {w.sizes.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={s === size} title={w.shows[s]} onClick={() => s !== size && (cell ? cell.size(s) : c!.size(kind, s))}>
              {SIZE_WORD[s]}
            </button>
          ))}
        </span>
      ) : null}
      {cell?.width ? (
        <span className="wg-sz" role="radiogroup" aria-label={`How wide ${name} sits`}>
          {WIDTHS.map((x) => (
            <button key={x} type="button" role="radio" aria-checked={x === cell.width!.now} title={WIDTH_WORD[x]} onClick={() => x !== cell.width!.now && cell.width!.set(x)}>
              {x === 'full' ? 'Full' : x}
            </button>
          ))}
        </span>
      ) : null}
      {cell ? (
        <span className="wg-mv">
          {cell.edit ? (
            <button type="button" className="btn sm ghost" aria-label={`Change ${name}`} onClick={cell.edit}>
              <Icon name="pencil" size={13} />
            </button>
          ) : null}
          <button type="button" className="btn sm ghost" disabled={!cell.earlier} aria-label={`Move ${name} earlier`} onClick={cell.earlier}>
            <Icon name="left" size={13} />
          </button>
          <button type="button" className="btn sm ghost" disabled={!cell.later} aria-label={`Move ${name} later`} onClick={cell.later}>
            <Icon name="right" size={13} />
          </button>
          <button type="button" className="btn sm ghost" aria-label={`Remove ${name}`} onClick={cell.remove}>
            <Icon name="trash" size={13} />
          </button>
        </span>
      ) : (
        <button type="button" className="btn sm ghost" onClick={() => c!.hide(kind)}>
          <Icon name="eyeoff" size={13} />
          Hide
        </button>
      )}
    </span>
  );
}

/** A widget's header: its icon and name, its count, what it says beside them, the link to all of it, and its controls while customized. */
export function Head({
  kind,
  size,
  icon,
  title,
  count,
  hint,
  more,
  between,
  children,
}: {
  readonly kind: WidgetKind;
  readonly size: WidgetSize;
  readonly icon: IconName;
  /** What sits on the header's line after its name and hint, before its controls: the day's now and since on its strip. */
  readonly between?: ReactNode;
  /** The name it shows in place of its kind's: what a widget that points at one thing points at. */
  readonly title?: string | undefined;
  readonly count?: number | undefined;
  readonly hint?: string | undefined;
  readonly more?: More | undefined;
  readonly children?: ReactNode;
}) {
  const words = useContext(SlotWordsContext);
  return (
    <header className={`wg-h${words.subtitle ? ' sub' : ''}`}>
      <h2 className="wg-name">
        <Icon name={icon} size={14} />
        {words.title ?? title ?? WIDGETS[kind].name}
        {count ? <span className="wg-c">{count}</span> : null}
      </h2>
      {words.subtitle ? <p className="wg-sub">{words.subtitle}</p> : null}
      {hint ? <span className="wg-hint">{hint}</span> : null}
      {between}
      <span className="wg-g" />
      {children}
      {more ? (
        <a className="wg-more" href={more.href}>
          {more.text}
          <Icon name="right" size={12} />
        </a>
      ) : null}
      <Controls kind={kind} size={size} />
    </header>
  );
}

/**
 * An instrument: a number, a sentence, and a small picture; at its larger
 * size, or opened in place, what that size shows under them. A number that
 * needs the person reads in the accent; a zero is left out. `empty` draws
 * the kind's empty state in place of all of it.
 */
export function Instrument({
  kind,
  size,
  icon,
  n,
  line,
  viz,
  warn,
  opened,
  more,
  link,
  empty,
  children,
}: {
  readonly kind: WidgetKind;
  readonly size: WidgetSize;
  readonly icon: IconName;
  readonly n: number | string;
  readonly empty?: boolean;
  readonly line: ReactNode;
  readonly viz?: ReactNode;
  readonly warn?: boolean;
  readonly opened?: boolean;
  readonly more?: More;
  readonly link?: ReactNode;
  readonly children?: ReactNode;
}) {
  const [open, setOpen] = useState(opened ?? false);
  const shown = size !== 's' || open;
  const name = WIDGETS[kind].name;
  if (empty)
    return (
      <section className={`wg wg-ins wg-${kind} wg-${size} wg-empty`} aria-label={name} id={kind}>
        <Head kind={kind} size={size} icon={icon} more={more} />
        <EmptyState spot={kind} size={size} />
      </section>
    );
  return (
    <section className={`wg wg-ins wg-${kind} wg-${size}${open ? ' open' : ''}`} aria-label={name} id={kind}>
      <Head kind={kind} size={size} icon={icon} more={more}>
        {size === 's' && children ? (
          <button type="button" className="wg-x" aria-expanded={open} aria-label={open ? `Show less of ${name}` : `Show more of ${name}`} onClick={() => setOpen((o) => !o)}>
            <Icon name={open ? 'shrink' : 'expand'} size={13} />
          </button>
        ) : null}
      </Head>
      <div className="wg-v">
        {n === 0 ? null : <span className={`wg-n${warn ? ' warn' : ''}`}>{n}</span>}
        <span className="wg-sum">{line}</span>
        {viz ? <span className="wg-viz">{viz}</span> : null}
      </div>
      {link}
      {shown && children ? <div className="wg-body">{children}</div> : null}
    </section>
  );
}

/**
 * The first few of a list, and the rest a press away in place; one left
 * over shows rather than hides behind a press. When the list read holds
 * fewer than there are (`beyond`), the rest is a link to the page that
 * holds them all.
 */
export function Few<T>({ items, keep, word, beyond, children }: { readonly items: readonly T[]; readonly keep: number; readonly word: string; readonly beyond?: { readonly total: number; readonly href: string; readonly where: string }; readonly children: (shown: readonly T[]) => ReactNode }) {
  const [all, setAll] = useState(false);
  const cut = items.length > keep + 1;
  if (beyond && beyond.total > items.length)
    return (
      <>
        {children(items.slice(0, keep))}
        <a className="wg-all" href={beyond.href}>
          {`${beyond.total - Math.min(keep, items.length)} more ${word} on ${beyond.where}`}
          <Icon name="right" size={12} />
        </a>
      </>
    );
  return (
    <>
      {children(cut && !all ? items.slice(0, keep) : items)}
      {cut ? (
        <button type="button" className="wg-all" aria-expanded={all} onClick={() => setAll((a) => !a)}>
          {all ? 'Show fewer' : `${items.length - keep} more ${word}`}
          <Icon name="right" size={12} />
        </button>
      ) : null}
    </>
  );
}

/** Bars for a count in each of a run of slots: the hours of a day, the runs of an agent. */
export function Spark({ values, label, tone }: { readonly values: readonly number[]; readonly label: string; readonly tone: string }) {
  const top = Math.max(1, ...values);
  return (
    <span className={`wg-spark ${tone}`} role="img" aria-label={label}>
      {values.map((v, i) => (
        <i
          key={i}
          style={{
            height: `${Math.max(v ? 18 : 6, Math.round((v / top) * 100))}%`,
          }}
          className={v ? 'on' : undefined}
        />
      ))}
    </span>
  );
}
