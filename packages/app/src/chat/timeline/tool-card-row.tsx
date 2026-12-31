/**
 * A slow tool's live card (ORC-0085): one card for a run of one tool's
 * calls in a turn. Its header names the tool and shows the run at a glance,
 * a mark for each call. While a call runs, it stands in front with its time
 * and Stop, and the calls before it fold into one line. Once the run ended
 * the card folds to its header, and opens to each answer's rows, one Excel
 * file of them all, and the calls that missed in one line. A card of one
 * call reads as that call. Stop stops the answer, as the composer's Stop
 * does. T3 Code draws no such card: it is the chat's own.
 */
import { createContext, use, useEffect, useMemo, useRef, useState } from 'react';
import type { TimelineRowOf } from './rows.ts';
import { Ended, Meta, Outcome } from './tool-card-call.tsx';
import { AppIcon } from './source-icon.tsx';
import { RowsDrawer } from './tool-card-drawer.tsx';
import { Now } from './tool-card-now.tsx';
import { CallGlyph, Chev, ICON, ToolCardSharedCtx, type ToolCardShared } from './tool-card-parts.tsx';
import { workEntryOf } from '../work-log/entry.ts';
import { callView, countsOf, isLive, TOOL_CARD_STATE_WORDS, type CallView } from './tool-card.ts';

/** Stops the answer under way, as the composer's Stop does. */
export const ToolCardStopCtx = createContext<(() => void) | null>(null);

/** Now, once a second while a call runs; the end once it ended. */
function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [running]);
  return now;
}

/** How the run's calls ended, as counts. */
function Counts({ calls }: { readonly calls: readonly CallView[] }) {
  return (
    <span className="tc-cnt">
      {countsOf(calls).flatMap((c, i) => [
        ...(i > 0 ? [<span key={`${c.words}-sep`}>·</span>] : []),
        <span key={c.words} className={`tc-${c.tone}`}>
          {c.n} {c.words}
        </span>,
      ])}
    </span>
  );
}

/** The calls that ended while one still runs, folded into one line. */
function Earlier({ calls }: { readonly calls: readonly CallView[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="tc-grpw">
      <button type="button" className="tc-grp" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        {ICON.history}
        <span>
          <b>
            {calls.length} earlier {calls.length === 1 ? 'call' : 'calls'}
          </b>
          <span className="tc-sep">·</span>
          <Counts calls={calls} />
        </span>
        <Chev />
      </button>
      {open ? (
        <div className="tc-nest">
          <Ended calls={calls} />
        </div>
      ) : null}
    </div>
  );
}

export function ToolCardRow({ row, conversationId }: { readonly row: TimelineRowOf<'tool-card'>; readonly conversationId: string | null }) {
  const onStop = use(ToolCardStopCtx);
  const [stopping, setStopping] = useState(false);
  const [open, setOpen] = useState<boolean | undefined>(undefined);
  const [drawer, setDrawer] = useState<{ readonly call: string; readonly canvas: HTMLElement } | null>(null);
  const card = useRef<HTMLElement | null>(null);
  const running = row.outcome === undefined && row.entries.some((e) => e.ended === undefined);
  const now = useNow(running);
  const calls = row.entries.map((e) => callView(e, row.outcome, stopping, now));
  const live = calls.filter(isLive);
  const done = calls.filter((v) => !isLive(v));
  const first = calls[0]!;
  // Open while a call runs, folded once the run ended, until the person says otherwise.
  const shown = open ?? live.length > 0;
  const stop = onStop
    ? (): void => {
        if (stopping) return;
        setStopping(true);
        onStop();
      }
    : null;
  const shared = useMemo<ToolCardShared>(
    () => ({
      conversationId,
      openRows: (v) => {
        const canvas = card.current?.closest<HTMLElement>('[data-chat-canvas]') ?? document.body;
        setDrawer({ call: v.entry.id, canvas });
      },
    }),
    [conversationId],
  );
  const inDrawer = drawer ? calls.find((v): v is CallView & { rows: NonNullable<CallView['rows']> } => v.entry.id === drawer.call && v.rows !== undefined) : undefined;
  const step = workEntryOf(first.entry, true, false);
  const app = step.itemType === 'tool' ? step.app : undefined;
  const lone = calls.length === 1;
  const state = live[0]?.state ?? (lone ? first.state : undefined);
  const label = `${first.card.label}: ${lone || live.length ? TOOL_CARD_STATE_WORDS[state ?? 'done'] : `${calls.length} calls`}`;

  return (
    <ToolCardSharedCtx value={shared}>
      <section ref={card} className={lone ? 'tc tc-lone' : 'tc'} data-row="tool-card" data-tool-card-state={state ?? 'ended'} aria-label={label}>
        <button type="button" className="tc-hd" aria-expanded={shown} onClick={() => setOpen(!shown)}>
          <span className="tc-tile">{app ? <AppIcon of={app} /> : first.card.as === 'sql' ? ICON.sql : ICON.bolt}</span>
          <span className="tc-lbl">{first.card.label}</span>
          <span className="tc-hr">
            {lone ? live[0] ? <span className={live[0].state === 'stopping' ? 'tc-warn' : 'tc-run'}>{TOOL_CARD_STATE_WORDS[live[0].state]}</span> : null : `${calls.length} calls`}
            <Chev />
          </span>
          {lone ? (
            live[0] ? (
              first.card.title ? (
                <span className="tc-sub tc-plain">
                  <span className="tc-q">{first.card.title}</span>
                </span>
              ) : null
            ) : (
              <span className="tc-sub">
                <CallGlyph v={first} />
                <span className="tc-q">{first.card.title ?? first.steps.at(-1)?.message ?? ''}</span>
                <Meta v={first} />
              </span>
            )
          ) : (
            <span className="tc-sub">
              <span className="tc-strip" aria-hidden>
                {calls.map((v) => (
                  <i key={v.entry.id} className={v.state} />
                ))}
              </span>
              {live[0] ? <span className={live[0].state === 'stopping' ? 'tc-warn' : 'tc-run'}>Call {calls.indexOf(live[0]) + 1} {live[0].state === 'stopping' ? 'stopping' : 'running'}</span> : <Counts calls={calls} />}
            </span>
          )}
        </button>
        {shown ? (
          lone ? (
            live[0] ? (
              <Now v={live[0]} lone onStop={stop} />
            ) : (
              <div className="tc-bd">
                {first.state === 'done' && first.rows ? (
                  <Outcome v={first} />
                ) : (
                  <div className="tc-rb tc-first">
                    <Outcome v={first} />
                  </div>
                )}
              </div>
            )
          ) : (
            <div className="tc-bd">
              {live.length ? (
                <>
                  {done.length ? <Earlier calls={done} /> : null}
                  {live.map((v) => (
                    <Now key={v.entry.id} v={v} lone={false} onStop={stop} />
                  ))}
                </>
              ) : (
                <Ended calls={calls} />
              )}
            </div>
          )
        ) : null}
      </section>
      {drawer && inDrawer ? <RowsDrawer v={inDrawer} canvas={drawer.canvas} onClose={() => setDrawer(null)} /> : null}
    </ToolCardSharedCtx>
  );
}
