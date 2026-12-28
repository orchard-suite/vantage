/**
 * The comments on a finished sprint's review (VAN-3211, VAN-5068): its owner
 * presses a picture, drags over a part of one, or presses Comment on an
 * epic, and writes in the same card as anywhere else. Each is saved the
 * moment it is made, in the review's own layer, and shows as a numbered
 * mark where it was made. One send finishes the review and makes each a
 * piece of work, so no comment here goes to Sprout.
 */
import { createContext, useContext, useId, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { anchorLabel, type EpicAnchor, type PageComment, type PictureAnchor } from '../../../hub/src/page-comments/contract.ts';
import type { Region, ReviewEpic, ReviewPage, ReviewPicture, ReviewSent } from '../../../hub/src/review/contract.ts';
import type { PlanPageModel } from '../../../hub/src/web/plan-page.ts';
import { cn } from '../chat/ui/cn.ts';
import { LAYER } from '../chat/ui/layers.ts';
import { Popover, PopoverPopup, PopoverTrigger } from '../chat/ui/popover.tsx';
import { useMediaQuery } from '../chat/lib/use-media-query.ts';
import { CommentCard, type CommentWords } from '../frame/comments/comment-card.tsx';
import { LeaveAsk } from '../frame/comments/leave.tsx';
import { bare, freshVisit, layerKey, newCommentId, PAGES_KEY, useCommentLayer, useComments } from '../frame/comments/model.ts';
import { send } from '../lib/api.ts';
import { useHere } from '../lib/router.ts';
import type { Oz } from './orchestrate-kit.tsx';
import { Shown, type Tall } from './screen-pair.tsx';

type Spot = PictureAnchor | EpicAnchor;

/** A comment being written: a new one where it was pressed, or one already saved. */
interface Writing {
  readonly id: string;
  readonly anchor: Spot;
  readonly was?: PageComment;
  /** The picture a new one is drawn on until it is saved. */
  readonly on?: string;
}

interface Review {
  readonly r: ReviewPage;
  readonly title: string;
  /** The reader may comment: it is theirs, and it is still open. */
  readonly may: boolean;
  readonly drafts: readonly PageComment[];
  readonly writing: Writing | undefined;
  readonly write: (w: Writing | undefined, at?: Element | null) => void;
  /** Where the card opens: the mark of what is being written. */
  readonly at: (el: Element | null) => void;
  /** Saves a comment that asks for a mismatch to be fixed, in the check's own words. */
  readonly ask: (anchor: PictureAnchor, words: string) => void;
}

const ReviewContext = createContext<Review | null>(null);
export function useReview(): Review {
  const c = useContext(ReviewContext);
  if (!c) throw new Error('a part of a review is drawn outside its page');
  return c;
}

/** Ends a review and reads its layer again: what was sent has left it. */
export function useEndReview(m: PlanPageModel): (act: 'finish' | 'skip') => Promise<string> {
  const client = useQueryClient();
  const layer = m.review!.layer;
  return async (act) => {
    const a = await send<ReviewSent>('POST', `/api/v1/plans/${encodeURIComponent(m.key)}/review`, { act });
    freshVisit(layer);
    await Promise.all([client.invalidateQueries({ queryKey: layerKey(layer) }), client.invalidateQueries({ queryKey: PAGES_KEY })]);
    return a.line;
  };
}

/** What a send says: how many go, and that the review ends with it. */
export const sendWords = (n: number): string => `Send ${n} and finish`;

export function ReviewProvider({ m, children }: { readonly m: PlanPageModel; readonly children: ReactNode }) {
  const r = m.review!;
  const { drafts } = useCommentLayer(r.yours ? r.layer : undefined);
  const comments = useComments();
  const end = useEndReview(m);
  const here = bare(useHere());
  const [writing, setWriting] = useState<Writing | undefined>(undefined);
  const [el, at] = useState<Element | null>(null);
  const keep = (id: string, anchor: Spot, w: CommentWords): void => void comments.save(id, { page: r.layer, title: m.title, anchor, body: w.body, pictures: w.pictures });
  const write: Review['write'] = (w, on) => {
    setWriting(w);
    if (on !== undefined) at(on);
  };
  const v: Review = { r, title: m.title, may: r.yours === true && !r.ended, drafts, writing, write, at, ask: (anchor, words) => keep(newCommentId(), anchor, { body: words, pictures: [] }) };
  const { was } = writing ?? {};
  return (
    <ReviewContext.Provider value={v}>
      {children}
      {writing && el ? (
        <Composer at={el} beside={writing.anchor.kind === 'picture' && writing.anchor.region !== undefined} label={anchorLabel(writing.anchor)}>
          {(phone) => (
            <CommentCard
              key={writing.id}
              quote={anchorLabel(writing.anchor)}
              {...(was ? { start: was, saveLabel: 'Save', onRemove: () => { void comments.remove(was); write(undefined); } } : {})}
              {...(phone ? { pictureLabel: 'Camera' } : {})}
              onSave={(w) => {
                keep(writing.id, writing.anchor, w);
                write(undefined);
              }}
              onCancel={() => write(undefined)}
            />
          )}
        </Composer>
      ) : null}
      {r.yours ? <LeaveAsk page={r.layer} here={here} drafts={drafts.length} sendLabel={sendWords(drafts.length)} onSend={async () => void (await end('finish'))} /> : null}
    </ReviewContext.Provider>
  );
}

/** The card beside what it is about, or at the foot of a phone. It stays until it is saved or cancelled, so no press beside it loses the words. */
function Composer({ at, beside, label, children }: { readonly at: Element; readonly beside: boolean; readonly label: string; readonly children: (phone: boolean) => ReactNode }) {
  const phone = useMediaQuery('max-sm');
  if (phone)
    return createPortal(
      <div className={cn(LAYER.popup, 'rq-sheet')} role="dialog" aria-label={label}>
        {children(true)}
      </div>,
      document.body,
    );
  return (
    <Popover open onOpenChange={() => undefined}>
      <PopoverPopup anchor={at} side={beside ? 'left' : 'bottom'} align={beside ? 'start' : 'end'} sideOffset={12} width="md" padding="compact" aria-label={label}>
        {children(false)}
      </PopoverPopup>
    </Popover>
  );
}

/* A picture, and what is marked on it. */

const box = (g: Region): CSSProperties => ({ left: `${100 * g.x}%`, top: `${100 * g.y}%`, width: `${100 * g.w}%`, height: `${100 * g.h}%` });
const clamp = (n: number): number => Math.min(1, Math.max(0, n));
/** A press that moved less than this marks the whole picture. */
const PRESS_PX = 6;

export function Pic({ label, p, region, finding, tall }: { readonly label: string; readonly p: ReviewPicture; /** The part it does not match in. */ readonly region?: Region | undefined; readonly finding?: string | undefined; readonly tall?: Tall | undefined }) {
  const { may, drafts, writing, write, at } = useReview();
  const id = useId();
  const [drag, setDrag] = useState<{ readonly x: number; readonly y: number; readonly to: Region | undefined } | undefined>(undefined);
  const marks = drafts.flatMap((c, i) => (c.anchor.kind === 'picture' && c.anchor.item === p.item && c.anchor.file === p.file && c.anchor.finding === finding ? [{ c, a: c.anchor, n: i + 1 }] : []));
  const start = (part: Region | undefined): void => write({ id: newCommentId(), on: id, anchor: { kind: 'picture', item: p.item, file: p.file, screen: p.screen, ...(part ? { region: part } : {}), ...(finding ? { finding } : {}) } });
  const spot = (e: PointerEvent<HTMLElement>): { readonly x: number; readonly y: number } => {
    const b = e.currentTarget.getBoundingClientRect();
    return { x: clamp((e.clientX - b.left) / b.width), y: clamp((e.clientY - b.top) / b.height) };
  };
  const move = (e: PointerEvent<HTMLButtonElement>): void => {
    if (!drag) return;
    const b = e.currentTarget.getBoundingClientRect();
    const o = spot(e);
    const far = Math.max(Math.abs(o.x - drag.x) * b.width, Math.abs(o.y - drag.y) * b.height) >= PRESS_PX;
    setDrag({ ...drag, to: far || drag.to ? { x: Math.min(o.x, drag.x), y: Math.min(o.y, drag.y), w: Math.abs(o.x - drag.x), h: Math.abs(o.y - drag.y) } : undefined });
  };
  const fresh = writing?.on === id && writing.anchor.kind === 'picture' ? writing.anchor : undefined;
  const asked = marks.some((m) => m.a.region);
  return (
    <Shown label={label} p={p} tall={tall}>
      {region && !asked ? <span className="rq-off" style={box(region)} /> : null}
      {may ? (
        <button
          type="button"
          className="rq-hit"
          aria-label={`Comment on ${p.screen}, ${label.toLowerCase()}`}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag({ ...spot(e), to: undefined });
          }}
          onPointerMove={move}
          onPointerCancel={() => setDrag(undefined)}
          onPointerUp={() => {
            if (drag?.to) start(drag.to);
          }}
          onClick={() => {
            if (!drag?.to) start(undefined);
            setDrag(undefined);
          }}
        />
      ) : null}
      {drag?.to ? <span className="rq-mk" style={box(drag.to)} /> : null}
      {marks.map(({ c, a, n }) => (
        <button key={c.id} type="button" className={a.region ? 'rq-mk' : 'rq-mk all'} style={a.region ? box(a.region) : undefined} data-comment={c.id} aria-label={`Comment ${n}: ${c.body}`} onClick={(e) => write({ id: c.id, anchor: a, was: c }, e.currentTarget)}>
          <i className="rq-n">{n}</i>
        </button>
      ))}
      {fresh ? (
        <span ref={at} className={fresh.region ? 'rq-mk' : 'rq-mk all'} style={fresh.region ? box(fresh.region) : undefined}>
          <i className="rq-n">{drafts.length + 1}</i>
        </span>
      ) : null}
    </Shown>
  );
}

/** Comment on an epic, with the number of the one there is. */
export function EpicComment({ e }: { readonly e: ReviewEpic }) {
  const { may, drafts, write } = useReview();
  if (!may) return null;
  const n = drafts.findIndex((c) => c.anchor.kind === 'epic' && c.anchor.key === e.key) + 1;
  const was = drafts[n - 1];
  const anchor: EpicAnchor = { kind: 'epic', key: e.key, title: e.title, ...(e.alone ? { alone: true as const } : {}) };
  return (
    <button type="button" className="btn s" {...(was ? { 'data-comment': was.id } : {})} onClick={(x) => write({ id: was?.id ?? newCommentId(), anchor, ...(was ? { was } : {}) }, x.currentTarget)}>
      Comment
      {n ? <i className="rq-n in">{n}</i> : null}
    </button>
  );
}

/** How far a small picture zooms on the part it is about. */
const ZOOM = 2.3;
/** The height of a desktop's picture, and of a small one, for each unit of width. */
const TALL = 0.625;
const SMALL = 0.66;

/** A small picture of what a comment is on, close to the part it marks. */
export function Close({ on }: { readonly on: { readonly picture: ReviewPicture; readonly region?: Region | undefined } | undefined }) {
  const g = on?.region;
  const at = (c: number, whole: number, shown: number): string => `${100 * clamp((c * whole - shown / 2) / (whole - shown))}%`;
  const look: CSSProperties = on ? { backgroundImage: `url("${on.picture.src}")`, ...(g ? { backgroundSize: `${100 * ZOOM}%`, backgroundPosition: `${at(g.x + g.w / 2, ZOOM, 1)} ${at(g.y + g.h / 2, ZOOM * TALL, SMALL)}` } : {}) } : {};
  return <span className="c" aria-hidden="true" style={look} />;
}

/** What a comment sits on, as a small picture shows it: the picture, or an epic's newest screen. */
function onOf(a: PageComment['anchor'], r: ReviewPage): { readonly picture: ReviewPicture; readonly region?: Region | undefined } | undefined {
  if (a.kind === 'epic') return onEpic(a.key, r);
  if (a.kind !== 'picture') return undefined;
  const all = [...r.epics.flatMap((e) => e.screens.flatMap((s) => [s.after, ...(s.before ? [s.before] : [])])), ...r.findings.flatMap((f) => [f.shipped, ...('drawing' in f.against ? [f.against.drawing] : [])]), ...r.said.flatMap((s) => [...(s.now ? [s.now] : []), ...(s.on ? [s.on.picture] : [])])];
  const picture = all.find((p) => p.item === a.item && p.file === a.file);
  return picture ? { picture, region: a.region } : undefined;
}

export function onEpic(key: string | undefined, r: ReviewPage): { readonly picture: ReviewPicture } | undefined {
  const last = r.epics.find((e) => e.key === key)?.screens.at(-1);
  return last ? { picture: last.after } : undefined;
}

/** The comments not sent, by number, and what the one send does with them. A press goes to its mark and opens it. */
export function ReviewTray({ busy, onSend }: { readonly busy: Oz['busy']; readonly onSend: () => void }) {
  const { r, drafts, write } = useReview();
  const [open, setOpen] = useState(false);
  const n = drafts.length;
  if (!n) return null;
  const go = (c: PageComment): void => {
    if (c.anchor.kind !== 'picture' && c.anchor.kind !== 'epic') return;
    setOpen(false);
    const mark = document.querySelector(`[data-comment="${CSS.escape(c.id)}"]`);
    mark?.scrollIntoView({ block: 'center' });
    write({ id: c.id, anchor: c.anchor, was: c }, mark ?? document.querySelector('.rq-tray-btn'));
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="btn rq-tray-btn">Comments {n}</PopoverTrigger>
      <PopoverPopup side="bottom" align="end" sideOffset={6} width="lg" padding="compact" aria-label="Your comments on this review">
        <div className="oz rq-tray">
          <ol>
            {drafts.map((c, i) => (
              <li key={c.id}>
                <button type="button" onClick={() => go(c)}>
                  <i className="rq-n in">{i + 1}</i>
                  <Close on={onOf(c.anchor, r)} />
                  <span>
                    {c.body || 'A picture'}
                    <small>{anchorLabel(c.anchor)}</small>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <small>
            Each becomes a piece of work in {r.goes ?? 'the backlog'}. Nothing starts by itself.
          </small>
          <button
            type="button"
            className="btn p"
            disabled={busy !== undefined}
            onClick={() => {
              setOpen(false);
              onSend();
            }}
          >
            {sendWords(n)}
          </button>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
