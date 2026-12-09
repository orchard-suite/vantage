/**
 * A space's Work tab (VAN-5017), as work-page.ts lays it out: the work head
 * with the facts as chips, Filter and Display at its right; the filter bar,
 * folded until opened or in force; then the rows in the view the display
 * names, beside the peek, or the roadmap surface for the timeline, the
 * path, and the Lineup. A board wears its shared views above it; picked
 * rows raise the bar of acts on many.
 */
import { useCallback, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { WorkView as WorkModel } from '../../../hub/src/web/work-page.ts';
import { Icon } from '../kit/icon.tsx';
import { Roadmap } from '../kit/roadmap.tsx';
import { SpaceAbove } from './space-head.tsx';
import { WorkHeader } from './work-head.tsx';
import { BoardBarView, BulkBarView, FilterBarView } from './work-bars.tsx';
import { DisplayPopover, useRememberBoard, useRememberView } from './list/display.tsx';
import { ListEngine } from './list/engine.tsx';

function Facts({ w }: { readonly w: WorkModel }) {
  return (
    <>
      {w.facts.map((f) => (
        <a key={f.text} className={`chip${f.tone ? ` ${f.tone}` : ''}`} href={f.href} {...(f.on ? { 'aria-pressed': true } : {})}>
          {f.text}
        </a>
      ))}
    </>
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
      {w.board ? <BoardBarView b={w.board} say={say} /> : null}
      <ListEngine src={w.list.source} d={w.list.display} picked={picked} pick={pick} clear={clear} say={say} />
    </>
  );
}

/** One place's Work tab; another kind or space starts with nothing picked. */
export function WorkView({ view: v }: { readonly view: ViewOf<'work'> }) {
  return <WorkPage key={v.work.pop?.place ?? v.work.filter.action} v={v} />;
}

function WorkPage({ v }: { readonly v: ViewOf<'work'> }) {
  const w = v.work;
  const [open, setOpen] = useState(!w.filter.folded);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState<string | null>(null);
  const pick = useCallback((key: string, on: boolean) => setPicked((s) => (on ? new Set([...s, key]) : new Set([...s].filter((k) => k !== key)))), []);
  const clear = useCallback(() => setPicked(new Set()), []);
  useRememberView(w.pop, w.remember);
  useRememberBoard(w.pop?.place, w.board?.remember);
  const actions = (
    <>
      <button type="button" className="btn sm" aria-controls="work-bar" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="filter" size={14} />
        Filter
        {w.narrowed ? <span className="n">{w.narrowed}</span> : null}
      </button>
      {w.pop && w.list && !w.lineup ? <DisplayPopover o={w.list.source.options} pop={w.pop} /> : null}
    </>
  );
  return (
    <>
      <SpaceAbove h={v.head} />
      {w.none ? (
        <section className="work-page" aria-label="Work">
          <Body w={w} picked={picked} pick={pick} clear={clear} say={setSaid} />
        </section>
      ) : (
        <WorkHeader h={w.head} facts={w.facts.length ? <Facts w={w} /> : undefined} factWords={w.factWords} actions={actions}>
          <FilterBarView f={w.filter} open={open} />
          <p className="ls-say" role="alert" hidden={!said}>
            {said}
          </p>
          <Body w={w} picked={picked} pick={pick} clear={clear} say={setSaid} />
          {w.bulk ? <BulkBarView b={w.bulk} picked={[...picked]} clear={clear} /> : null}
        </WorkHeader>
      )}
    </>
  );
}
