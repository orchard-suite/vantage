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
import { anchorLabel, type CommentLayer, type Result, type PageComment, type SentBatch, type SentComment } from '../../../../hub/src/page-comments/contract.ts';
import { sendOn } from '../../chat/state/api.ts';
import { Button } from '../../chat/ui/button.tsx';
import { Popover, PopoverPopup, PopoverTrigger } from '../../chat/ui/popover.tsx';
import { resolveQuoteRange } from '../../chat/quote/text-selection.ts';
import { dock } from '../dock-store.ts';
import { pageRoot } from '../page-acts.ts';
import { CITE_SOURCE } from '../page-cite.tsx';
import { CommentCard } from './comment-card.tsx';
import { pictureUrl, useComments } from './model.ts';

/** A comment on the page and where it is drawn: its number, and its range, or none when its words are gone. */
export interface Placed {
  readonly key: string;
  readonly n: number;
  readonly comment: PageComment | SentComment;
  readonly batch?: SentBatch;
  readonly range: Range | null;
}

export const RESULT_SAYS: Readonly<Record<Result, string>> = { open: 'With Sprout', changed: 'Changed', answered: 'Answered', 'needs-you': 'Needs you' };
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

/** The reader's comments on the page, numbered and found again; drawn anew when the layer changes or the page's words do. */
export function usePlaced(layer: CommentLayer, ready: boolean): readonly Placed[] {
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

/** Lights every placed passage, a comment not sent warm and a sent one by its result. */
function useLights(placed: readonly Placed[]): void {
  useEffect(() => {
    const h = highlights();
    const Ctor = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight;
    if (!h || !Ctor) return;
    for (const name of HIGHLIGHTS) {
      const ranges = placed.filter((p) => p.range && (name === 'comment-mark' ? !p.batch : `comment-${resultOf(p)}` === name)).map((p) => p.range!);
      if (ranges.length) h.set(name, new Ctor(...ranges));
      else h.delete(name);
    }
    return () => HIGHLIGHTS.forEach((name) => h.delete(name));
  }, [placed]);
}

/** Where each badge sits: at the end of its passage's last line, kept there as the page scrolls or reflows. */
function useSpots(placed: readonly Placed[]): ReadonlyMap<string, { readonly x: number; readonly y: number }> {
  const [spots, setSpots] = useState<ReadonlyMap<string, { x: number; y: number }>>(new Map());
  const frame = useRef(0);
  useLayoutEffect(() => {
    const measure = (): void => {
      const next = new Map<string, { x: number; y: number }>();
      for (const p of placed) {
        const rects = p.range?.getClientRects();
        const last = rects?.[rects.length - 1];
        if (last && last.width + last.height > 0) next.set(p.key, { x: last.right, y: last.top });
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
    return () => {
      cancelAnimationFrame(frame.current);
      removeEventListener('scroll', later, { capture: true });
      removeEventListener('resize', later);
      ro?.disconnect();
    };
  }, [placed]);
  return spots;
}

/** A sent comment: what it said, what came of it, and an answer to Sprout's question. */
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
    <div className="grid gap-2 p-1 text-m">
      <p className="m-0 flex items-center gap-2 text-s">
        <b>Comment {c.n}</b>
        <span className={c.result === 'needs-you' ? 'text-bad-ink' : c.result === 'changed' ? 'text-ok-ink' : 'text-muted'}>{RESULT_SAYS[c.result]}</span>
      </p>
      <p className="m-0 line-clamp-2 border-l-2 border-line2 ps-2 text-s text-muted">{anchorLabel(c.anchor)}</p>
      {c.body ? <p className="m-0 whitespace-pre-wrap">{c.body}</p> : null}
      {c.answer ? <p className="m-0 rounded-s bg-hover px-2 py-1.5 whitespace-pre-wrap">{c.answer}</p> : null}
      {chat && c.result === 'needs-you' && state !== 'sent' ? (
        <>
          <textarea aria-label="Your answer" rows={2} className="block w-full resize-none rounded-s border border-line bg-raise px-2 py-1.5 font-sans text-m text-ink outline-none focus:border-accent" value={reply} onChange={(e) => setReply(e.currentTarget.value)} placeholder="Answer Sprout's question" />
          <div className="flex items-center justify-end gap-2">
            {state !== 'idle' && state !== 'sending' ? <span className="me-auto text-xs text-bad-ink">{state}</span> : null}
            <Button size="xs" disabled={!reply.trim() || state === 'sending'} onClick={() => void answer()}>
              Answer
            </Button>
          </div>
        </>
      ) : null}
      {state === 'sent' ? <p className="m-0 text-xs text-muted">Sent to the conversation.</p> : null}
      {chat ? (
        <Button size="xs" variant="ghost-muted" className="justify-self-start" onClick={() => dock.open(chat)}>
          {c.result === 'changed' ? 'Open the conversation, where Undo is' : 'Open the conversation'}
        </Button>
      ) : null}
    </div>
  );
}

function Badge({ p, at }: { readonly p: Placed; readonly at: { readonly x: number; readonly y: number } }) {
  const [open, setOpen] = useState(false);
  const comments = useComments();
  const result = resultOf(p);
  const c = p.comment;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="cmark" style={{ left: at.x, top: at.y }} data-result={result} aria-label={`Comment ${p.n}${result ? `, ${RESULT_SAYS[result]}` : ', not sent'}`}>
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
              onSave={(w) => {
                const { id: _id, createdAt: _c, updatedAt: _u, ...draft } = c;
                void comments.save(c.id, { ...draft, body: w.body, pictures: w.pictures });
                setOpen(false);
              }}
              onCancel={() => setOpen(false)}
              onRemove={() => {
                void comments.remove(c);
                setOpen(false);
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
  const spots = useSpots(placed);
  const shown = placed.filter((p) => spots.has(p.key));
  if (!shown.length) return null;
  return createPortal(
    <>
      {shown.map((p) => (
        <Badge key={p.key} p={p} at={spots.get(p.key)!} />
      ))}
    </>,
    document.body,
  );
}

/** A small picture of a comment's. */
export function Thumb({ p }: { readonly p: PageComment['pictures'][number] }) {
  return <img src={pictureUrl(p)} alt={p.name} className="block size-10 rounded-s border border-line object-cover" />;
}
