/**
 * A slow tool's call on its live card (ORC-0085), in place of its row:
 * the tool and where it stands, the words it leads with, the input it
 * runs as code, a timer against the agent's limit with a mark at the
 * product's own, each step with its time, and the newest first rows, with
 * masked cells marked. Once the call is done it folds to one line, which
 * opens to all of it; a stopped or failed call stays open with its one line. Stop stops the answer, as the composer's Stop does.
 * T3 Code draws no such card: it is the chat's own.
 */
import { createContext, use, useEffect, useState } from 'react';
import type { ToolCell, ToolStepTone } from '../../../../hub/src/sprout/contract.ts';
import { ChatMarkdown } from '../markdown/chat-markdown.tsx';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import type { TimelineRowOf } from './rows.ts';
import { clock, latestPreview, maskedColumns, TOOL_CARD_STATE_WORDS, toolCardState, toolCardSummary, type ToolCardState } from './tool-card.ts';

/** Stops the answer under way, as the composer's Stop does. */
export const ToolCardStopCtx = createContext<(() => void) | null>(null);

const BADGE: Readonly<Record<ToolCardState, 'info' | 'warning' | 'secondary' | 'success' | 'error'>> = { running: 'info', stopping: 'warning', stopped: 'warning', done: 'success', failed: 'error' };
const DOT: Readonly<Record<ToolStepTone | 'none', string>> = { ok: 'bg-ok-ink', warn: 'bg-warn-ink', fail: 'bg-bad-ink', none: 'bg-ok-ink' };

/** Now, once a second while the call runs; the end once it ended. */
function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [running]);
  return now;
}

export function ToolCardRow({ row }: { readonly row: TimelineRowOf<'tool-card'> }) {
  const onStop = use(ToolCardStopCtx);
  const { entry, outcome } = row;
  const { live } = entry;
  const { card } = live;
  const [stopping, setStopping] = useState(false);
  const [open, setOpen] = useState(false);
  const state = toolCardState(entry, outcome, stopping);
  const running = state === 'running' || state === 'stopping';
  const now = useNow(running);
  // From when the gate began the call: a call that waited in line behind others has not run while it waited.
  const began = Date.parse(live.began ?? entry.at);
  const lastStep = live.steps.at(-1);
  const ended = entry.ended ? Date.parse(entry.ended.at) : lastStep ? Date.parse(lastStep.at) : began;
  const ms = (running ? now : ended) - began;
  // Only a call that is done folds to its one line; a stopped or failed one stays open, to show how far it got.
  const folds = state === 'done';
  const shown = !folds || open;
  const stop = (): void => {
    if (!onStop || stopping) return;
    setStopping(true);
    onStop();
  };

  return (
    <section className="rounded-m border border-line bg-raise px-3 py-2.5" data-row="tool-card" data-tool-card-state={state} aria-label={`${card.label}: ${TOOL_CARD_STATE_WORDS[state]}`}>
      <header className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 font-medium text-ink">{card.label}</span>
        <Badge variant={BADGE[state]} size="sm">
          {TOOL_CARD_STATE_WORDS[state]}
        </Badge>
        {running || (shown && folds) ? <span className="flex-1" /> : <span className="min-w-0 flex-1 truncate text-muted text-s">{toolCardSummary(entry, live, state, ms)}</span>}
        {running ? (
          <Button size="xs" variant="outline" disabled={!onStop || stopping} onClick={stop}>
            Stop
          </Button>
        ) : !folds ? null : (
          <Button size="xs" variant="outline" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
            {open ? 'Hide details' : 'Show details'}
          </Button>
        )}
      </header>
      {shown ? (
        <div className="mt-2 flex flex-col gap-2.5">
          {card.title ? <p className="m-0 text-muted text-s">Why: {card.title}</p> : null}
          {card.shows ? <ChatMarkdown className="text-s [&_.chat-markdown-codeblock-header]:hidden [&_.chat-markdown-codeblock]:my-0" text={fenced(card.shows, card.as ?? 'text')} /> : null}
          {card.cap ? <Timer ms={ms} cap={card.cap} limit={card.limit} /> : null}
          {live.steps.length > 0 ? (
            <ol className="m-0 flex list-none flex-col gap-1 p-0 text-s">
              {live.steps.map((step, index) => (
                <li key={index} className="flex min-w-0 items-baseline gap-2">
                  <span className="w-11 shrink-0 text-right font-mono text-muted text-xs tabular-nums">+{clock(Date.parse(step.at) - began)}</span>
                  <span aria-hidden className={cn('size-1.5 shrink-0 translate-y-[-1px] rounded-pill', DOT[step.tone ?? 'none'])} />
                  <span className={cn('min-w-0', step.tone === 'warn' ? 'text-warn-ink' : step.tone === 'fail' ? 'text-bad-ink' : 'text-ink')}>{step.message}</span>
                </li>
              ))}
            </ol>
          ) : null}
          <Preview live={live} />
        </div>
      ) : null}
    </section>
  );
}

/** The input as a fenced block, with a fence longer than any run of backticks inside it. */
function fenced(code: string, as: string): string {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${as}\n${code}\n${fence}`;
}

/** How long the call has run, against the agent's limit, with a mark where the product's own limit falls. */
function Timer({ ms, cap, limit }: { readonly ms: number; readonly cap: number; readonly limit: number | undefined }) {
  const at = (n: number): string => `${Math.min(100, Math.max(0, (n / cap) * 100))}%`;
  return (
    <div className={cn('flex items-center gap-2.5 text-s', limit && limit < cap && 'pb-4')} role="timer" aria-label={`Running ${clock(ms)} of a ${clock(cap)} limit`}>
      <span className="w-10 shrink-0 font-mono text-ink tabular-nums">{clock(ms)}</span>
      <div className="relative h-1.5 min-w-0 flex-1 rounded-pill bg-sunken">
        <div className="absolute inset-y-0 left-0 rounded-pill bg-accent" style={{ width: at(ms) }} />
        {limit && limit < cap ? (
          <div className="absolute -top-1 -bottom-1 w-px bg-warn-ink" style={{ left: at(limit) }}>
            <span className="absolute top-3 -translate-x-1/2 whitespace-nowrap text-muted text-xs">API limit {clock(limit)}</span>
          </div>
        ) : null}
      </div>
      <span className="shrink-0 text-muted">limit {clock(cap)}</span>
    </div>
  );
}

/** The newest first rows the call read, with the masked columns' cells marked. */
function Preview({ live }: { readonly live: TimelineRowOf<'tool-card'>['entry']['live'] }) {
  const preview = latestPreview(live);
  if (!preview || preview.rows.length === 0) return null;
  const masked = new Set(maskedColumns(live));
  return (
    <div className="flex flex-col gap-1">
      <p className="m-0 text-muted text-s">First rows</p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-s">
          <thead>
            <tr>
              {preview.columns.map((column) => (
                <th key={column} className="border-line border-b px-1.5 py-1 text-left font-normal text-muted">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.rows.map((cells, index) => (
              <tr key={index}>
                {preview.columns.map((column, at) => (
                  <td key={column} className="border-line border-b px-1.5 py-1 text-ink">
                    {masked.has(column) ? (
                      <Badge variant="secondary" size="sm">
                        masked
                      </Badge>
                    ) : (
                      cellText(cells[at])
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const cellText = (cell: ToolCell | undefined): string => (cell === null || cell === undefined ? '' : String(cell));
