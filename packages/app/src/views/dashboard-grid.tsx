/**
 * A dashboard's widgets laid out (VAN-5058, VAN-5072): a board of twelve
 * columns, each widget as wide as its size or its width spans, packed
 * tight (`board-pack.ts`). A board that holds a widget that leads, as a
 * space's next moves do, sets it and each widget as wide as the board in a
 * main column, and the rest in a column beside it, as Today sets the asks
 * beside its instruments; a wide widget after every one beside sits under
 * both columns. A section is a heading across the page that
 * starts a board of its own under it, and folds it away; the fold is the
 * reader's, kept on this device. While the dashboard is customized, each
 * widget wears its controls, and its corner sizes it by dragging.
 */
import { usePhone } from '../frame/page-bar.ts';
import { Fragment, useRef, useState, type DragEvent, type PointerEvent, type ReactNode } from 'react';
import type { WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { WIDGETS, spanOf, type WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { WIDTHS, WIDTH_SPAN, type Width } from '../../../hub/src/widgets/panel/names.ts';
import { Icon } from '../kit/icon.tsx';
import { Widget } from '../widgets/registry.tsx';
import { CellEditContext, type CellEdit } from '../widgets/frame.tsx';
import { SectionHead } from '../widgets/panel.tsx';
import { columnsOf } from './board-pack.ts';

/** How many of the twelve columns a widget spans: a panel by its width, any other by its size. */
export const slotSpan = (w: WidgetSlot): number => (w.kind === 'panel' ? WIDTH_SPAN[w.width ?? '1/2'] : spanOf(w.kind, w.size));

/** What a widget's corner snaps to: each size or width it may take, and the columns it spans. */
function stops(w: WidgetSlot): readonly { readonly to: WidgetSize | Width; readonly span: number }[] {
  if (w.kind === 'panel') return WIDTHS.map((x) => ({ to: x, span: WIDTH_SPAN[x] }));
  return WIDGETS[w.kind].sizes.map((s) => ({ to: s, span: spanOf(w.kind, s) }));
}

/** A widget's corner while its dashboard is customized: dragged sideways, it sizes the widget, snapping to the columns its sizes or widths span. */
function Corner({ w, set }: { readonly w: WidgetSlot; readonly set: (to: WidgetSize | Width) => void }) {
  const from = useRef<{ readonly x: number; readonly width: number } | undefined>(undefined);
  const options = stops(w);
  const grab = (e: PointerEvent<HTMLSpanElement>): void => {
    e.currentTarget.setPointerCapture(e.pointerId);
    from.current = { x: e.clientX, width: e.currentTarget.closest('.db-cell')!.getBoundingClientRect().width };
  };
  const drop = (e: PointerEvent<HTMLSpanElement>): void => {
    const start = from.current;
    const grid = e.currentTarget.closest<HTMLElement>('.db-grid');
    from.current = undefined;
    if (!start || !grid) return;
    const c = columnsOf(grid);
    const span = Math.max(1, Math.min(c.n, Math.round((start.width + e.clientX - start.x + c.gap) / (c.width + c.gap))));
    const best = options.reduce((a, b) => (Math.abs(Math.min(b.span, c.n) - span) < Math.abs(Math.min(a.span, c.n) - span) ? b : a), options[0]!);
    set(best.to);
  };
  return options.length > 1 ? <span className="db-corner" title="Drag to size" aria-hidden="true" onPointerDown={grab} onPointerUp={drop} onPointerCancel={() => (from.current = undefined)} /> : null;
}

/** The widgets between two sections: the one that heads them, when one does, and theirs by place. */
interface Group {
  readonly head?: number;
  readonly cells: readonly number[];
}

function groupsOf(slots: readonly WidgetSlot[]): Group[] {
  const out: { head?: number; cells: number[] }[] = [{ cells: [] }];
  slots.forEach((w, i) => (w.kind === 'section' ? out.push({ head: i, cells: [] }) : out[out.length - 1]!.cells.push(i)));
  return out.filter((g) => g.head !== undefined || g.cells.length);
}

/** The reader's folded sections on one board, kept on this device by each section's title. */
function useFolds(board: string): [ReadonlySet<string>, (title: string) => void] {
  const key = `vantage.folds.${board}`;
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const fold = (title: string): void =>
    setFolded((now) => {
      const next = new Set(now);
      if (!next.delete(title)) next.add(title);
      localStorage.setItem(key, JSON.stringify([...next]));
      return next;
    });
  return [folded, fold];
}

/** A group's widgets: in two columns when one leads, else on the twelve. `runs`, what runs now, heads the side; on a phone it follows the first widget. */
function Cells({ cells, slots, cell, runs }: { readonly runs?: ReactNode; readonly cells: readonly number[]; readonly slots: readonly WidgetSlot[]; readonly cell: (i: number, sized?: boolean) => ReactNode }) {
  const phone = usePhone();
  const main = (i: number): boolean => {
    const w = slots[i]!;
    return (w.kind !== 'panel' && WIDGETS[w.kind].lead === true) || slotSpan(w) === 12;
  };
  if (!cells.some((i) => slots[i]!.kind !== 'panel' && WIDGETS[slots[i]!.kind].lead)) 
    return (
      <>
        {runs}
        <div className="db-grid">{cells.map((i) => cell(i))}</div>
      </>
    );
  // A wide widget placed after every one of the column beside sits under both columns, so it comes after them on a phone too.
  const lastSide = cells.reduce((at, i, n) => (main(i) ? at : n), -1);
  const foot = lastSide < 0 ? [] : cells.slice(lastSide + 1);
  const cols = cells.slice(0, cells.length - foot.length);
  return (
    <div className="db-cols">
      <div className="db-main">
        {cols.filter(main).map((i, n) => (
          <Fragment key={i}>
            {cell(i, false)}
            {phone && !n ? runs : null}
          </Fragment>
        ))}
      </div>
      <div className="db-side">
        {phone ? null : runs}
        {cols.filter((i) => !main(i)).map((i) => cell(i, false))}
      </div>
      {foot.length ? <div className="db-foot">{foot.map((i) => cell(i, false))}</div> : null}
    </div>
  );
}

export interface BoardActs {
  /** Each widget's controls while customized. */
  readonly cell: (i: number) => CellEdit;
  readonly drag: (i: number) => { draggable: boolean; onDragStart: (e: DragEvent) => void; onDragEnd: () => void; onDragOver: (e: DragEvent) => void; onDrop: (e: DragEvent) => void };
  readonly size: (i: number) => (to: WidgetSize | Width) => void;
}

export function Board({ board, slots, editing, acts, runs }: { /** What runs now, with the first group. */ readonly runs?: ReactNode; readonly board: string; readonly slots: readonly WidgetSlot[]; readonly editing: boolean; readonly acts: BoardActs }) {
  const [folded, fold] = useFolds(board);
  const cell = (i: number, sized = true) => {
    const w = slots[i]!;
    return (
      <div key={w.kind === 'panel' ? `panel:${i}` : `${w.kind}:${w.ref ?? ''}`} className={`db-cell s${slotSpan(w)}`} {...acts.drag(i)}>
        <div className="db-in">
          {editing ? (
            <CellEditContext.Provider value={acts.cell(i)}>
              <Widget slot={w} />
              {sized ? <Corner w={w} set={acts.size(i)} /> : null}
            </CellEditContext.Provider>
          ) : (
            <Widget slot={w} />
          )}
        </div>
      </div>
    );
  };
  return (
    <>
      {groupsOf(slots).map((g, at) => {
        const head = g.head !== undefined ? slots[g.head]! : undefined;
        const title = head?.title ?? '';
        const closed = head !== undefined && !editing && folded.has(title);
        const c = g.head !== undefined && editing ? acts.cell(g.head) : undefined;
        return (
          <Fragment key={g.head ?? 'top'}>
            {head ? (
              <div className="db-sec-row" {...(g.head !== undefined ? acts.drag(g.head) : {})}>
                <SectionHead title={title} subtitle={head.subtitle} folded={closed} fold={() => fold(title)} />
                {c ? (
                  <span className="db-sec-ed">
                    <button type="button" className="btn sm ghost" aria-label={`Change ${title}`} onClick={c.edit}>
                      <Icon name="pencil" size={13} />
                    </button>
                    <button type="button" className="btn sm ghost" disabled={!c.earlier} aria-label={`Move ${title} earlier`} onClick={c.earlier}>
                      <Icon name="left" size={13} />
                    </button>
                    <button type="button" className="btn sm ghost" disabled={!c.later} aria-label={`Move ${title} later`} onClick={c.later}>
                      <Icon name="right" size={13} />
                    </button>
                    <button type="button" className="btn sm ghost" aria-label={`Remove ${title}`} onClick={c.remove}>
                      <Icon name="trash" size={13} />
                    </button>
                  </span>
                ) : null}
              </div>
            ) : null}
            {g.cells.length && !closed ? <Cells cells={g.cells} slots={slots} cell={cell} {...(at ? {} : { runs })} /> : null}
          </Fragment>
        );
      })}
    </>
  );
}
