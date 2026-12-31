/**
 * The reader's comments drawn on the page (VAN-5068 point 4): each passage
 * found again by its words and lit with the browser's highlight API, which
 * changes no markup, with a numbered badge at its end. A badge opens the
 * comment: one not sent to edit or remove, a sent one with what came of it,
 * and a question Sprout asked to answer in place. Words that are gone leave
 * the comment unplaced; the tray says so and shows what it said.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { anchorLabel, resultSays, type CommentLayer, type Result, type PageComment, type SentBatch, type SentComment } from '../../../../hub/src/page-comments/contract.ts';
import { sendOn } from '../../chat/state/api.ts';
import { Button } from '../../chat/ui/button.tsx';
import { Popover, PopoverPopup, PopoverTrigger } from '../../chat/ui/popover.tsx';
import { resolveQuoteRange } from '../../chat/quote/text-selection.ts';
import { dock } from '../dock-store.ts';
import { pageRoot } from '@orchard-suite/ui/sprout';
import { CITE_SOURCE } from '../page-cite.tsx';
import { CommentCard } from './comment-card.tsx';
import { lightRow, lit, useLit } from './lit.ts';
import { useComments } from './model.ts';
import { CommentRow } from './rows.tsx';
import { useOpenToAll } from './shared.ts';

/** A comment on the page and where it is drawn: its number, and its range, or none when its words are gone. */
export interface Placed {
  readonly key: string;
  readonly n: number;
  readonly comment: PageComment | SentComment;
  readonly batch?: SentBatch;
  readonly range: Range | null;
}

const LIT = 'comment-lit';
const HIGHLIGHTS = ['comment-mark', 'comment-open', 'comment-changed', 'comment-answered', 'comment-needs-you'] as const;

interface Highlights {
  set(name: string, h: unknown): void;
  delete(name: string): void;
}
const highlights = (): Highlights | undefined => (globalThis.CSS as unknown as { highlights?: Highlights } | undefined)?.highlights;
type HighlightCtor = new (...ranges: Range[]) => unknown;

/** The range a passage comment's words sit in now, in its part when the page marks one. */
function rangeOf(main: HTMLElement, c: PageComment): Range | null {
  if (c.anchor.kind !== 'passage') return null;
  const part = c.address ? [...main.querySelectorAll<HTMLElement>(CITE_SOURCE)].find((e) => e.dataset['sproutCite'] === c.address && e !== main) : undefined;
  return resolveQuoteRange(part ?? main, c.anchor) ?? (part ? resolveQuoteRange(main, c.anchor) : null);
}

/** Counts up each time the page's words change, so what is drawn on them is found again. */
export function usePageTick(ready: boolean): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const main = pageRoot();
    if (!main || !ready) return;
    let frame = 0;
    const o = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setTick((t) => t + 1));
    });
    o.observe(main, { childList: true, subtree: true, characterData: true });
    return () => {
      cancelAnimationFrame(frame);
      o.disconnect();
    };
  }, [ready]);
  return tick;
}

/** The reader's comments on the page, numbered and found again; drawn anew when the layer changes or the page's words do. */
export function usePlaced(layer: CommentLayer, ready: boolean): readonly Placed[] {
  const tick = usePageTick(ready);
  return useMemo(() => {
    const main = ready ? pageRoot() : null;
    const drafts = layer.drafts.map((c, i): Placed => ({ key: c.id, n: i + 1, comment: c, range: main ? rangeOf(main, c) : null }));
    const sent = layer.sent.flatMap((b) => b.comments.map((c): Placed => ({ key: `${b.id}:${c.n}`, n: c.n, comment: c, batch: b, range: main ? rangeOf(main, c) : null })));
    return [...drafts, ...sent];
    // tick redraws when the page's words change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layer, ready, tick]);
}

const resultOf = (p: Placed): Result | undefined => (p.batch ? (p.comment as SentComment).result : undefined);

/** Lights these words under one of the page's own highlights; the answer takes it off again. */
export function lightNamed(name: string, ranges: readonly Range[]): () => void {
  const h = highlights();
  const Ctor = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight;
  if (h && Ctor && ranges.length) h.set(name, new Ctor(...ranges));
  return () => void h?.delete(name);
}

/** Lights every placed passage, a comment not sent warm and a sent one by its result. */
function useLights(placed: readonly Placed[]): void {
  useEffect(() => {
    const off = HIGHLIGHTS.map((name) => lightNamed(name, placed.flatMap((p) => (p.range && (name === 'comment-mark' ? !p.batch : `comment-${resultOf(p)}` === name) ? [p.range] : []))));
    return () => off.forEach((f) => f());
  }, [placed]);
}

/** Brings the lit comment's words into view once, and lights them over the rest. */
export function useLitPassage(key: string | undefined, range: Range | null | undefined): void {
  const shown = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!key || !range) {
      shown.current = undefined;
      return;
    }
    const off = lightNamed(LIT, [range]);
    if (shown.current !== key) {
      shown.current = key;
      const r = range.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) range.startContainer.parentElement?.scrollIntoView({ block: 'center' });
    }
    return off;
  }, [key, range]);
}

/** The part of the screen a passage may be seen in: what the panes that scroll around it leave in sight. */
function sightOf(range: Range): { readonly top: number; readonly bottom: number } {
  let top = 0, bottom = innerHeight;
  for (let e = range.startContainer.parentElement; e && e !== document.body; e = e.parentElement) {
    if (!/auto|scroll|hidden|clip/.test(getComputedStyle(e).overflowY)) continue;
    const r = e.getBoundingClientRect();
    top = Math.max(top, r.top);
    bottom = Math.min(bottom, r.bottom);
  }
  return { top, bottom };
}

/** The room a badge keeps at the screen's edge, so its count is never cut. */
const EDGE = 44;

/** Where each badge sits: at the end of its passage's last line, kept there as the page scrolls or reflows, and gone while that line is out of sight. */
export function useSpots(placed: readonly { readonly key: string; readonly range: Range | null }[]): ReadonlyMap<string, { readonly x: number; readonly y: number }> {
  const [spots, setSpots] = useState<ReadonlyMap<string, { x: number; y: number }>>(new Map());
  const frame = useRef(0);
  useLayoutEffect(() => {
    const measure = (): void => {
      const next = new Map<string, { x: number; y: number }>();
      for (const p of placed) {
        const rects = p.range?.getClientRects();
        const last = rects?.[rects.length - 1];
        if (!last || last.width + last.height <= 0) continue;
        const sight = sightOf(p.range!);
        if (last.bottom > sight.top && last.top < sight.bottom) next.set(p.key, { x: Math.min(last.right, innerWidth - EDGE), y: last.top });
      }
      setSpots(next);
    };
    const later = (): void => {
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(measure);
    };
    measure();
    addEventListener('scroll', later, { capture: true, passive: true });
    addEventListener('resize', later);
    const main = pageRoot();
    const ro = main ? new ResizeObserver(later) : undefined;
    if (main) ro?.observe(main);
    // A panel that opens beside the words wraps them anew and leaves the page as wide as it was.
    for (const p of placed) if (p.range?.startContainer.parentElement) ro?.observe(p.range.startContainer.parentElement);
    return () => {
      cancelAnimationFrame(frame.current);
      removeEventListener('scroll', later, { capture: true });
      removeEventListener('resize', later);
      ro?.disconnect();
    };
  }, [placed]);
  return spots;
}

/** A sent comment over the page: the comment as its message shows it, and an answer to Sprout's question. */
export function SentView({ p }: { readonly p: Placed }) {
  const c = p.comment as SentComment;
  // A review's comments became work, so no conversation holds them.
  const chat = p.batch?.conversationId;
  const [reply, setReply] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | string>('idle');
  const answer = async (): Promise<void> => {
    if (!p.batch || !chat || !reply.trim()) return;
    setState('sending');
    try {
      await sendOn(chat, { type: 'send', text: `About comment ${c.n} in \`comments/${p.batch.id}\`: ${reply.trim()}` });
      dock.open(chat);
      setState('sent');
    } catch (e) {
      setState(e instanceof Error ? e.message : 'That did not send.');
    }
  };
  return (
    <CommentRow c={c} n={c.n} id={p.key} page={p.batch?.page ?? c.page}>
      {chat && c.result === 'needs-you' && !c.work && state !== 'sent' ? (
        <div className="mt-2 grid gap-2">
          <textarea aria-label="Your answer" rows={2} className="block w-full resize-none rounded-s border border-line bg-raise px-2 py-1.5 font-sans text-m text-ink outline-none focus:border-accent" value={reply} onChange={(e) => setReply(e.currentTarget.value)} placeholder="Answer Sprout's question" />
          <div className="flex items-center justify-end gap-2">
            {state !== 'idle' && state !== 'sending' ? <span className="me-auto text-xs text-bad-ink">{state}</span> : null}
            <Button size="xs" disabled={!reply.trim() || state === 'sending'} onClick={() => void answer()}>
              Answer
            </Button>
          </div>
        </div>
      ) : null}
      {state === 'sent' ? <p className="m-0 mt-1 text-xs text-muted">Sent to the conversation.</p> : null}
      {chat ? (
        <Button size="xs" variant="ghost-muted" className="-ms-2 mt-1" onClick={() => dock.open(chat)}>
          {c.result === 'changed' && !c.work ? 'Open the conversation, where Undo is' : 'Open the conversation'}
        </Button>
      ) : null}
    </CommentRow>
  );
}

function Badge({ p, at, here }: { readonly p: Placed; /** The lit comment is on this page. */ readonly here: boolean; readonly at: { readonly x: number; readonly y: number } }) {
  const [open, setOpen] = useState(false);
  const comments = useComments();
  const openToAll = useOpenToAll();
  const result = resultOf(p);
  const c = p.comment;
  const on = useLit()?.key;
  const faded = on === undefined || !here ? undefined : on === p.key;
  // Its row is in sight in the conversation: the press lights it there. Else the comment opens here.
  const turn = (next: boolean): void => {
    if (next && lightRow(p.key, p.batch?.page ?? c.page)) return;
    lit.set(next ? { key: p.key, page: p.batch?.page ?? c.page } : null);
    setOpen(next);
  };
  return (
    <Popover open={open} onOpenChange={turn}>
      <PopoverTrigger className="cmark" data-lit={faded} style={{ left: at.x, top: at.y }} data-result={result} aria-label={`Comment ${p.n}${result ? `, ${resultSays(c as SentComment)}` : ', not sent'}`}>
        {p.n}
      </PopoverTrigger>
      {open ? (
        <PopoverPopup side="bottom" align="end" width="md" padding="compact" aria-label={`Comment ${p.n}`}>
          {p.batch ? (
            <SentView p={p} />
          ) : (
            <CommentCard
              quote={anchorLabel(c.anchor)}
              start={{ body: c.body, pictures: c.pictures }}
              saveLabel="Save"
              everyone={openToAll(p, () => {
                void comments.remove(c);
                turn(false);
              })}
              onSave={(w) => {
                const { id: _id, createdAt: _c, updatedAt: _u, ...draft } = c;
                void comments.save(c.id, { ...draft, body: w.body, pictures: w.pictures });
                turn(false);
              }}
              onCancel={() => turn(false)}
              onRemove={() => {
                void comments.remove(c);
                turn(false);
              }}
            />
          )}
        </PopoverPopup>
      ) : null}
    </Popover>
  );
}

/** The marks and their badges; a sent batch's marks show while its results matter. */
export function CommentMarks({ placed }: { readonly placed: readonly Placed[] }) {
  useLights(placed);
  const on = useLit()?.key;
  const range = placed.find((p) => p.key === on)?.range;
  useLitPassage(on, range);
  const spots = useSpots(placed);
  const shown = placed.filter((p) => spots.has(p.key));
  if (!shown.length) return null;
  return createPortal(
    <>
      {shown.map((p) => (
        <Badge key={p.key} p={p} here={placed.some((x) => x.key === on)} at={spots.get(p.key)!} />
      ))}
    </>,
    document.body,
  );
}
