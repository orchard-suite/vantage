/**
 * A space's Work tab (VAN-5017, VAN-5044, VAN-5073), as work-page.ts lays
 * it out: the work head with its three looks; the views across the top;
 * the query bar; the facets with Group, Sort, and the row size beside
 * them; one sentence of what the list holds; then the rows in the look the
 * display names, beside the peek, or the lineup's roadmap surface. A
 * request kind's front door and its declines sit below the list, and under
 * all, the link to plan the work in Orchestrate (VAN-3180). A board
 * wears its shared views above it; picked rows raise the bar of acts on
 * many.
 */
import { Alert } from '../kit/alert.tsx';
import { ControlLine } from '../kit/marks.tsx';
import { useCallback, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { WorkView as WorkModel } from '../../../hub/src/web/work-page.ts';
import { Roadmap } from '../kit/roadmap.tsx';
import { SpaceAbove } from './space-head.tsx';
import { WorkHeader } from './work-head.tsx';
import { BoardBarView, BulkBarView, Facets, FilterBarView, SaveView, ViewsStrip } from './work-bars.tsx';
import { ListTools, useRememberBoard, useRememberView } from './list/display.tsx';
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
  if (w.lineup)
    return w.lineup.steer ? (
      <>
        <p className="none-here">Every open item under {w.lineup.steer}, in the order agents pick them up. Drag one to move it. Its parts move with it.</p>
        {w.lineup.mount ? <Roadmap m={w.lineup.mount} /> : null}
      </>
    ) : (
      <p className="none-here">
        <b>No order set for {w.lineup.dept ?? ''}.</b> An admin can set one.
      </p>
    );
  if (!w.list) return null;
  return (
    <>
      {w.board ? <BoardBarView b={w.board} say={say} /> : null}
      <ListEngine src={w.list.source} d={w.list.display} picked={picked} pick={pick} clear={clear} say={say} />
      {w.door ? (
        <p className="none-here">
          Members and the filers this space names file a request at{' '}
          <a className="link" href={`/request/${encodeURIComponent(w.door.slug)}`}>
            /request/{w.door.slug}
          </a>
          ; send them that link.{' '}
          <a className="link" href={`/settings/spaces/${encodeURIComponent(w.door.slug)}#sp-members`}>
            Members
          </a>{' '}
          says who files.
        </p>
      ) : null}
      {w.door?.declines ? (
        <div className="none-here">
          <b>Declined on a written line.</b> A line that is hit often may be a line to change.
          <ul>
            {w.door.declines.map((d) => (
              <li key={`${d.ref}:${d.quote}`}>
                {d.n} on {d.ref}, &ldquo;{d.quote}&rdquo;:{' '}
                {d.keys.map((k, i) => (
                  <span key={k.key}>
                    {i ? ', ' : ''}
                    <a className="link" href={k.href}>
                      {k.key}
                    </a>
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

/** One place's Work tab; another kind or space starts with nothing picked. */
export function WorkView({ view: v }: { readonly view: ViewOf<'work'> }) {
  return <WorkPage key={v.work.pop?.place ?? v.work.filter.action} v={v} />;
}

function WorkPage({ v }: { readonly v: ViewOf<'work'> }) {
  const w = v.work;
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState<string | null>(null);
  const pick = useCallback((key: string, on: boolean) => setPicked((s) => (on ? new Set([...s, key]) : new Set([...s].filter((k) => k !== key)))), []);
  const clear = useCallback(() => setPicked(new Set()), []);
  useRememberView(w.pop, w.remember);
  useRememberBoard(w.pop?.place, w.board?.remember);
  // The bar counts the list; the sentence in the views row says how it splits by state.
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
          <ControlLine>
            <ViewsStrip v={w.views} {...(w.tally && !w.tally.line ? { after: <Tally t={w.tally} /> } : {})} />
            <FilterBarView key={w.filter.query} f={w.filter} {...(count ? { count } : {})} {...(w.views.save ? { after: <SaveView key={w.views.save.query} s={w.views.save} fold /> } : {})} />
            <div className="wk-tools">
              <Facets facets={w.facets} />
              <span className="sp" />
              {w.pop && w.list && !w.lineup ? <ListTools o={w.list.source.options} pop={w.pop} /> : null}
            </div>
          </ControlLine>
          {w.tally?.line ? <p className="wk-say">{w.tally.text}</p> : null}
          {said ? <Alert live>{said}</Alert> : null}
          <Body w={w} picked={picked} pick={pick} clear={clear} say={setSaid} />
          {w.bulk ? <BulkBarView b={w.bulk} picked={[...picked]} clear={clear} kindOf={(key) => w.list?.source.rows.find((r) => r.key === key)?.groups['kind']} /> : null}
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
