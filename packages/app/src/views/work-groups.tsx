/**
 * The five groups Orchestrate counts work in (VAN-3211): needs you,
 * building, ready, waiting, and shipped. The bar of each group's share
 * with its counts, a group's section, and an item's line are one set of
 * parts for a sprint, an epic, and a program (look-work-groups.ts).
 */
import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import type { WorkGroup } from '../../../hub/src/web/sprint-page.ts';

export const GROUP_ORDER: readonly WorkGroup[] = ['you', 'building', 'ready', 'waiting', 'shipped'];
export const GROUP_NAME: Readonly<Record<WorkGroup, string>> = { you: 'Needs you', building: 'Building', ready: 'Ready', waiting: 'Waiting', shipped: 'Shipped' };
const color = (g: WorkGroup): CSSProperties => ({ ['--c' as string]: `var(--group-${g})` });

/** The groups' bar and their counts in one line: "1 needs you · 3 building · 5 ready · 2 waiting · 0 shipped · 11 items". */
export function GroupBar({ counts }: { readonly counts: Readonly<Record<WorkGroup, number>> }) {
  const total = GROUP_ORDER.reduce((t, g) => t + counts[g], 0);
  return (
    <>
      <div className="wkg-stk" aria-hidden="true">
        {GROUP_ORDER.map((g) => (counts[g] ? <span key={g} style={{ flex: counts[g], background: `var(--group-${g})` }} /> : null))}
      </div>
      <div className="wkg-gs">
        {GROUP_ORDER.map((g) => (
          <span key={g} className={g === 'you' && counts.you ? 'lead' : undefined}>
            <span className="wkg-dot" style={color(g)} />
            <b>{counts[g]}</b> {GROUP_NAME[g].toLowerCase()}
          </span>
        ))}
        <span className="tot">
          {total} {total === 1 ? 'item' : 'items'}
        </span>
      </div>
    </>
  );
}

/** One group's section: its colored name and count, a few words on its right, and its lines, or what it says when empty. */
export function Group({ g, count, right, empty, children }: { readonly g: WorkGroup; readonly count?: number | undefined; readonly right?: ReactNode; readonly empty?: ReactNode; readonly children?: ReactNode }) {
  const has = Array.isArray(children) ? children.some(Boolean) : !!children;
  return (
    <section className="wkg-grp" style={color(g)} aria-label={GROUP_NAME[g]}>
      <h3>
        <span className="wkg-dot" />
        {GROUP_NAME[g]} {count !== undefined ? <span className="kc">{count}</span> : null}
        <span className="sp" />
        {right ? <span className="right">{right}</span> : null}
      </h3>
      {has ? children : <div className="wkg-none">{empty ?? 'None.'}</div>}
    </section>
  );
}

/** An item's line: its place, key and title, its size, its one act, and the line under it. */
export function ItemLine({ num, itemKey, title, url, size, act, note, className, ...drag }: {
  readonly num?: number | undefined;
  readonly itemKey: string;
  readonly title: string;
  readonly url?: string;
  readonly size?: string | undefined;
  readonly act?: ReactNode;
  readonly note?: ReactNode;
  readonly className?: string;
} & Pick<HTMLAttributes<HTMLDivElement>, 'draggable' | 'onDragStart' | 'onDragOver'>) {
  return (
    <div className={`wkg-il${act ? '' : ' no-act'}${className ? ` ${className}` : ''}`} {...drag}>
      <span>
        {num !== undefined ? <span className="num">{num}</span> : null}
        <span className="k2">{itemKey}</span>
        {url ? (
          <a className="nm" href={url}>
            {title}
          </a>
        ) : (
          <span className="nm">{title}</span>
        )}
      </span>
      {size ? <span className="tee">{size}</span> : <span />}
      {act ?? <span />}
      {note ? <span className="m">{note}</span> : null}
    </div>
  );
}
