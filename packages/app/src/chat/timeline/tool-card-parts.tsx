/**
 * The small pieces every part of a live card draws with (ORC-0085): each
 * call's mark by where it stands, the icons, the chevron that turns as a
 * fold opens, and a call's query and steps behind a fold.
 */
import { createContext, useId, useState, type ReactNode } from 'react';
import type { ToolStepTone } from '../../../../hub/src/sprout/contract.ts';
import { ChatMarkdown } from '../markdown/chat-markdown.tsx';
import { clock, howWords, ringOf, type CallView, type ToolCardState } from './tool-card.ts';

/** What a card's parts share: the conversation its rows are kept with, and the drawer that shows one answer's every row. */
export interface ToolCardShared {
  readonly conversationId: string | null;
  readonly openRows: (v: CallView) => void;
}
export const ToolCardSharedCtx = createContext<ToolCardShared>({ conversationId: null, openRows: () => undefined });

/** A call's mark: a ring filled `ring` of the way round while it runs, else how it ended. */
export function Glyph({ state, ring = 0.15 }: { readonly state: ToolCardState; readonly ring?: number }) {
  if (state === 'running' || state === 'stopping') {
    const r = 7;
    const round = 2 * Math.PI * r;
    const f = Math.min(1, ring);
    return (
      <svg className="tc-g" viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r={r} fill="none" stroke="var(--line2)" strokeWidth="2.2" />
        <circle cx="9" cy="9" r={r} fill="none" stroke={state === 'stopping' ? 'var(--warn-ink)' : 'var(--accent)'} strokeWidth="2.2" strokeLinecap="round" strokeDasharray={`${Math.max(1.5, round * f)} ${round}`} transform="rotate(-90 9 9)" />
      </svg>
    );
  }
  if (state === 'done')
    return (
      <svg className="tc-g" viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r="8.5" fill="var(--ok-bg)" stroke="var(--ok-line)" />
        <path d="M5.6 9.3l2.3 2.3 4.6-5" fill="none" stroke="var(--ok-ink)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  if (state === 'failed')
    return (
      <svg className="tc-g" viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r="8.5" fill="var(--bad-bg)" stroke="var(--bad-line)" />
        <path d="M6.4 6.4l5.2 5.2M11.6 6.4l-5.2 5.2" fill="none" stroke="var(--bad-ink)" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  return (
    <svg className="tc-g" viewBox="0 0 18 18" aria-hidden>
      <circle cx="9" cy="9" r="8.5" fill="var(--warn-bg)" stroke="var(--warn-line)" />
      <rect x="6.3" y="6.3" width="5.4" height="5.4" rx="1.2" fill="var(--warn-ink)" />
    </svg>
  );
}

export const Chev = () => (
  <svg className="tc-chev" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M6 4l4 4-4 4" />
  </svg>
);

const icon = (body: ReactNode, size = 14) => (
  <svg viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {body}
  </svg>
);

export const ICON = {
  sql: icon(
    <>
      <ellipse cx="8" cy="3.8" rx="5" ry="1.9" />
      <path d="M3 3.8v8.4c0 1 2.2 1.9 5 1.9s5-.9 5-1.9V3.8M3 8c0 1 2.2 1.9 5 1.9s5-.9 5-1.9" />
    </>,
    15,
  ),
  bolt: icon(<path d="M9 1.8L3.5 9h4l-1 5.2L12.5 7h-4z" />, 15),
  history: icon(
    <>
      <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9" />
      <path d="M2.5 2.8v2.6h2.6M8 5v3.2l2 1.3" />
    </>,
    16,
  ),
  query: icon(<path d="M2.5 4h11M4.5 8h7M6.5 12h3" />),
  rows: icon(
    <>
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <path d="M2 6.5h12M2 10h12M6.5 6.5v7" />
    </>,
  ),
  excel: icon(<path d="M8 2.5v7.5M5 7l3 3 3-3M3 12.5h10" />),
  save: icon(
    <>
      <path d="M2.5 4.5a1.5 1.5 0 0 1 1.5-1.5h2.6l1.4 1.6H12a1.5 1.5 0 0 1 1.5 1.5v5.4A1.5 1.5 0 0 1 12 13H4a1.5 1.5 0 0 1-1.5-1.5z" />
      <path d="M8 6.8v4M6.2 9l1.8 1.8L9.8 9" />
    </>,
  ),
  copy: icon(
    <>
      <rect x="5" y="5" width="8.5" height="8.5" rx="1.5" />
      <path d="M3 10.5V3.8A1.3 1.3 0 0 1 4.3 2.5H10" />
    </>,
  ),
  shield: icon(<path d="M8 1.8l5 1.9v4c0 3.2-2.2 5.4-5 6.5-2.8-1.1-5-3.3-5-6.5v-4z" />, 12),
  close: icon(<path d="M4 4l8 8M12 4l-8 8" />),
  up: icon(<path d="M8 13V3M4.5 6.5L8 3l3.5 3.5" />, 12),
  down: icon(<path d="M8 3v10M4.5 9.5L8 13l3.5-3.5" />, 12),
} as const;

/** The input as a fenced block, with a fence longer than any run of backticks inside it. */
function fenced(code: string, as: string): string {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${as}\n${code}\n${fence}`;
}

const DOT: Readonly<Record<ToolStepTone, string>> = { ok: '', warn: 'warn', fail: 'fail' };
const TEXT: Readonly<Record<ToolStepTone, string>> = { ok: '', warn: 'tc-warn', fail: 'tc-bad' };

/** A call's query as code, then each step its product told, at its time from the call's start. */
export function HowBody({ v }: { readonly v: CallView }) {
  const began = Date.parse(v.entry.live.began ?? v.entry.at);
  return (
    <>
      {v.card.shows ? <ChatMarkdown className="tc-code" text={fenced(v.card.shows, v.card.as ?? 'text')} /> : null}
      {v.steps.length > 0 ? (
        <ol className="tc-steps">
          {v.steps.map((s, i) => (
            <li key={i}>
              <span className={`tc-dot ${DOT[s.tone ?? 'ok']}`} aria-hidden />
              <span className="tc-at">+{clock(Date.parse(s.at) - began)}</span>
              <span className={TEXT[s.tone ?? 'ok']}>{s.message}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </>
  );
}

/** A call's own mark. */
export const CallGlyph = ({ v }: { readonly v: CallView }) => <Glyph state={v.state} ring={ringOf(v)} />;

/** A call's query and steps behind one fold, closed until a person opens it. */
export function HowFold({ v }: { readonly v: CallView }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button type="button" className="tc-foldb" aria-expanded={open} aria-controls={id} onClick={() => setOpen((was) => !was)}>
        <Chev />
        {howWords(v)}
      </button>
      {open ? (
        <div className="tc-why" id={id}>
          <HowBody v={v} />
        </div>
      ) : null}
    </>
  );
}
