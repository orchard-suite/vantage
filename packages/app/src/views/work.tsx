/**
 * A space's Work tab (VAN-5017, VAN-5044, VAN-5073), as work-page.ts lays
 * it out: the work head with its three looks; one line of controls (the
 * views, the filter with its facets behind a button, a board's shared
 * views, and Display); one sentence of what a narrowed list holds; then the
 * rows in the look the display names, beside the peek. Under all, the link
 * to plan the work in Orchestrate (VAN-3180). Picked rows raise the bar of
 * acts on many.
 */
import { Alert } from '../kit/alert.tsx';
import { usePhone } from '../frame/page-bar.ts';
import { useCallback, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { WorkView as WorkModel } from '../../../hub/src/web/work-page.ts';
import { SpaceAbove } from './space-head.tsx';
import { WorkHeader, WorkLooks } from './work-head.tsx';
import { BoardBarView, BulkBarView, Facets, FilterPop, SaveView, ViewsStrip } from './work-bars.tsx';
import { DisplayPopover, useRememberBoard, useRememberView } from './list/display.tsx';
import { ListEngine } from './list/engine.tsx';

const CLS_HUE: Readonly<Record<string, string>> = { 'not-started': 'var(--muted)', 'in-progress': 'var(--path-blue)', done: 'var(--path-emerald)', parked: 'var(--faint)' };

/** One sentence of what a narrowed list holds, and a bar of its states. */
export function Tally({ t }: { readonly t: NonNullable<WorkModel['tally']> }) {
  const all = t.parts.reduce((s, p) => s + p.n, 0);
  return (
    <p className="wk-tally">
      <span>{t.text}</span>
      {all && t.parts.length > 1 ? (
        <span className="wk-bar" aria-hidden="true">
          {t.parts.map((p) => (
            <i key={p.text} style={{ flexGrow: p.n, background: CLS_HUE[p.cls] }} />
          ))}
        </span>
      ) : null}
    </p>
  );
}

function Body({ w, picked, pick, clear, say }: { readonly w: WorkModel; readonly picked: ReadonlySet<string>; readonly pick: (key: string, on: boolean) => void; readonly clear: () => void; readonly say: (t: string) => void }) {
  if (w.none)
    return (
      <p className="none-here">
        <b>No work list yet.</b>{' '}
        <a className="link" href={w.none.href}>
          Make one from a template
        </a>
        .
      </p>
    );
  if (!w.list) return null;
  return (
    <ListEngine src={w.list.source} d={w.list.display} picked={picked} pick={pick} clear={clear} say={say} />
  );
}

/** One place's Work tab; another kind or space starts with nothing picked. */
export function WorkView({ view: v }: { readonly view: ViewOf<'work'> }) {
  return <WorkPage key={v.work.pop?.place ?? v.work.filter.action} v={v} />;
}

function WorkPage({ v }: { readonly v: ViewOf<'work'> }) {
  const w = v.work;
  const phone = usePhone();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState<string | null>(null);
  const pick = useCallback((key: string, on: boolean) => setPicked((s) => (on ? new Set([...s, key]) : new Set([...s].filter((k) => k !== key)))), []);
  const clear = useCallback(() => setPicked(new Set()), []);
  useRememberView(w.pop, w.remember);
  useRememberBoard(w.pop?.place, w.board?.remember);
  const count = w.list ? `${w.list.source.total.toLocaleString('en-US')} ${w.list.source.total === 1 ? 'item' : 'items'}` : undefined;
  return (
    <>
      <SpaceAbove h={v.head} />
      {w.none ? (
        <section className="work-page" aria-label="Work">
          <Body w={w} picked={picked} pick={pick} clear={clear} say={setSaid} />
        </section>
      ) : (
        <WorkHeader h={w.head}>
          <div className="pline wk-line">
            <ViewsStrip v={w.views} />
            <FilterPop f={w.filter} {...(count ? { count } : {})}>
              <Facets facets={w.facets} />
              {w.views.save ? <SaveView key={w.views.save.query} s={w.views.save} /> : null}
            </FilterPop>
            <span className="sp" />
            {w.board ? <BoardBarView b={w.board} say={setSaid} /> : null}
            {w.pop && w.list ? <DisplayPopover o={w.list.source.options} pop={w.pop} looks={false} /> : null}
            {phone ? <WorkLooks label={w.head.label} tabs={w.head.tabs} /> : null}
          </div>
          {w.board?.note ? (
            <Alert tone="warn" closable={false}>
              {w.board.note}
            </Alert>
          ) : null}
          {w.tally?.line ? <p className="wk-say">{w.tally.text}</p> : null}
          {said ? <Alert live>{said}</Alert> : null}
          <Body w={w} picked={picked} pick={pick} clear={clear} say={setSaid} />
          {w.bulk ? <BulkBarView b={w.bulk} picked={[...picked]} clear={clear} rows={w.list?.source.rows ?? []} /> : null}
          <p className="none-here">
            To plan this work or hand it out:{' '}
            <a className="link" href={w.orchestrate.href}>
              {w.orchestrate.text} →
            </a>
          </p>
        </WorkHeader>
      )}
    </>
  );
}
