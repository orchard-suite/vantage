/**
 * The comments on a finished sprint's review (VAN-3211, VAN-5068): its owner
 * presses a picture, drags over a part of one, or presses Comment on an
 * epic, a piece of work, or the whole sprint, and writes right there, under
 * what it is about. Each is saved the moment it is made, in the review's own
 * layer, and wears its number where it was made. One send finishes the
 * review and makes each a piece of work, a rule of the standard, or both,
 * so no comment here goes to Sprout.
 */
import { createContext, useContext, useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { COMMENT_MAX_LENGTH, type EpicAnchor, type PageComment, type PictureAnchor, type ReviewAnchor, type SprintAnchor, type WorkAnchor } from '../../../hub/src/page-comments/contract.ts';
import type { Region, ReviewPage, ReviewPicture, ReviewSent } from '../../../hub/src/review/contract.ts';
import type { PlanPageModel } from '../../../hub/src/web/plan-page.ts';
import { LeaveAsk } from '../frame/comments/leave.tsx';
import { bare, freshVisit, layerKey, newCommentId, PAGES_KEY, useCommentLayer, useComments } from '../frame/comments/model.ts';
import { PictureRow, usePictures } from '../frame/comments/pictures.tsx';
import { ATTACHMENT_IMAGE_TYPES } from '../../../hub/src/sprout/contract.ts';
import { Icon } from '../kit/icon.tsx';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';
import { useHere } from '../lib/router.ts';

/** A comment being written: what it is about, and the place on the page it is written at. */
interface Writing {
  readonly id: string;
  readonly anchor: ReviewAnchor;
  readonly place: string;
  readonly was?: PageComment;
}

interface Review {
  readonly r: ReviewPage;
  /** The reader may comment: it is theirs, and it is still open. */
  readonly may: boolean;
  readonly drafts: readonly PageComment[];
  readonly writing: Writing | undefined;
  readonly write: (w: Writing | undefined) => void;
  readonly save: (id: string, anchor: ReviewAnchor, w: Pick<PageComment, 'body' | 'pictures' | 'rule'>) => void;
  readonly remove: (c: PageComment) => void;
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

export function ReviewProvider({ m, r, children }: { readonly m: PlanPageModel; readonly r: ReviewPage; readonly children: ReactNode }) {
  const { drafts } = useCommentLayer(r.yours && r.state !== 'past' ? r.layer : undefined);
  const comments = useComments();
  const end = useEndReview(m);
  const { say } = useActs();
  const here = bare(useHere());
  const [writing, write] = useState<Writing | undefined>(undefined);
  const failed = (e: unknown): void => say(e instanceof Error ? e.message : 'That comment was not saved. Try again.');
  const v: Review = {
    r,
    may: r.yours === true && r.state === 'open',
    drafts,
    writing,
    write,
    save: (id, anchor, { body, pictures, rule }) => void comments.save(id, { page: r.layer, title: m.title, anchor, body, pictures, rule }).catch(failed),
    remove: (c) => void comments.remove(c).catch(failed),
  };
  return (
    <ReviewContext.Provider value={v}>
      {children}
      {r.yours ? <LeaveAsk page={r.layer} here={here} drafts={drafts.length} sendLabel={sendWords(drafts.length)} onSend={async () => void (await end('finish'))} /> : null}
    </ReviewContext.Provider>
  );
}

/** Opens a comment that is there: at its mark, or in the list when nothing on the page shows it. */
export function useOpenComment(): (c: PageComment, listed: string) => void {
  const { write } = useReview();
  return (c, listed) => {
    const mark = document.querySelector<HTMLElement>(`[data-comment="${CSS.escape(c.id)}"]`);
    mark?.scrollIntoView({ block: 'center' });
    write({ id: c.id, anchor: c.anchor as ReviewAnchor, was: c, place: mark?.dataset['place'] ?? listed });
  };
}

/** The place a comment is written at: under what it is about. Nothing is there until one is. */
export function WriteHere({ place }: { readonly place: string }) {
  const { writing } = useReview();
  return writing?.place === place ? <Composer key={writing.id} w={writing} /> : null;
}

/** The words, what goes with them, and whether they hold for everything from now on. Enter saves, Shift with Enter starts a new line, Escape cancels. */
function Composer({ w }: { readonly w: Writing }) {
  const { r, write, save, remove } = useReview();
  const { was } = w;
  const [body, setBody] = useState(was?.body ?? '');
  const [rule, setRule] = useState(was?.rule === true);
  const pics = usePictures('A comment', was?.pictures);
  const box = useRef<HTMLTextAreaElement>(null);
  const at = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    at.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  const words = body.trim();
  const long = body.length > COMMENT_MAX_LENGTH;
  // A rule is words: a picture alone says none.
  const can = !long && pics.adding === 0 && (words !== '' || (!rule && pics.all.length > 0));
  const done = (): void => {
    if (!can) return;
    save(w.id, w.anchor, { body: words, pictures: pics.all, rule: rule || undefined });
    write(undefined);
  };
  return (
    <div
      ref={at}
      className={`aar-w${pics.over ? ' over' : ''}`}
      role="group"
      aria-label="Write a comment"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
        e.stopPropagation();
        write(undefined);
      }}
      {...pics.target}
    >
      <textarea
        ref={box}
        aria-label="Your comment"
        aria-description="Enter saves the comment; Shift with Enter starts a new line. Paste or drop a picture to add it."
        aria-invalid={long || undefined}
        placeholder="What should change?"
        rows={2}
        dir="auto"
        value={body}
        onChange={(e) => {
          pics.quiet();
          setBody(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          done();
        }}
      />
      <PictureRow pics={pics} on="this comment" />
      {long ? <small role="status">A comment holds up to {COMMENT_MAX_LENGTH.toLocaleString()} characters.</small> : null}
      {r.rules ? (
        <label className="aar-sw">
          <input type="checkbox" role="switch" checked={rule} onChange={(e) => setRule(e.currentTarget.checked)} />
          <span>
            Keep it as a rule<small>Every builder in {r.rules.of} is held to it from now on.</small>
          </span>
        </label>
      ) : null}
      <div>
        <input ref={picker} type="file" accept={ATTACHMENT_IMAGE_TYPES.join(',')} multiple hidden onChange={(e) => void pics.add([...(e.currentTarget.files ?? [])]).finally(() => picker.current && (picker.current.value = ''))} />
        <button type="button" className="btn s" title="Add a picture, or paste or drop one" onClick={() => picker.current?.click()}>
          <Icon name="plus" size={12} /> Picture
        </button>
        {was ? (
          <button
            type="button"
            className="btn s"
            onClick={() => {
              remove(was);
              write(undefined);
            }}
          >
            Remove
          </button>
        ) : null}
        <span className="sp" />
        <button type="button" className="btn s" onClick={() => write(undefined)}>
          Cancel
        </button>
        <button type="button" className="btn s p" disabled={!can} onClick={done}>
          {was ? 'Save' : 'Comment'}
        </button>
      </div>
    </div>
  );
}

/** Whether a comment is on this epic or piece of work. One from before a piece of work had an anchor of its own names it as an epic that is part of none. */
const isOn = (a: PageComment['anchor'], b: EpicAnchor | WorkAnchor): boolean => (a.kind === 'epic' || a.kind === 'work') && a.key === b.key && (a.kind === 'epic' && a.alone ? 'work' : a.kind) === b.kind;

/** Comment on an epic or a piece of work, with the number of the one there is. */
export function CommentOn({ anchor, place }: { readonly anchor: EpicAnchor | WorkAnchor; readonly place: string }) {
  const { may, drafts, write } = useReview();
  if (!may) return null;
  const n = drafts.findIndex((c) => isOn(c.anchor, anchor)) + 1;
  const was = drafts[n - 1];
  return (
    <button type="button" className="btn s" data-place={place} {...(was ? { 'data-comment': was.id } : {})} aria-label={`Comment on ${anchor.title}`} onClick={() => write({ id: was?.id ?? newCommentId(), anchor, place, ...(was ? { was } : {}) })}>
      Comment{n ? <b className="aar-n">{n}</b> : null}
    </button>
  );
}

/** Comment on the whole sprint, as many times as there are things to say. */
export function CommentOnSprint({ m }: { readonly m: PlanPageModel }) {
  const { writing, write } = useReview();
  const place = useId();
  const anchor: SprintAnchor = { kind: 'sprint', key: m.key, title: m.title };
  return writing?.place === place ? (
    <WriteHere place={place} />
  ) : (
    <div>
      <button type="button" className="btn s" onClick={() => write({ id: newCommentId(), anchor, place })}>
        Comment on the whole sprint
      </button>
    </div>
  );
}

/* A picture, and what is marked on it. */

const box = (g: Region): CSSProperties => ({ left: `${100 * g.x}%`, top: `${100 * g.y}%`, width: `${100 * g.w}%`, height: `${100 * g.h}%` });
const clamp = (n: number): number => Math.min(1, Math.max(0, n));
/** A press that moved less than this marks the whole picture. */
const PRESS_PX = 6;
/** A mark this near the right or the top edge keeps its number inside the picture. */
const NEAR_EDGE = 0.04;

function Mark({ n, g }: { readonly n: number; readonly g: Region | undefined }) {
  return <b className={`aar-n${g && g.x + g.w > 1 - NEAR_EDGE ? ' r' : ''}${g && g.y < NEAR_EDGE ? ' t' : ''}`}>{n}</b>;
}

/** What a picture is told once it loads: its own width and height. */
export type Shape = (width: number, height: number) => void;

/** A picture under its word, with the marks on it. `place` is where a comment on it is written. A long one scrolls in its own box. */
export function Pic({ label, p, place, region, finding, onShape }: { readonly label: string; readonly p: ReviewPicture; readonly place: string; /** The part it does not match in. */ readonly region?: Region | undefined; readonly finding?: string | undefined; readonly onShape?: Shape | undefined }) {
  const { may, drafts, writing, write } = useReview();
  const own = useId();
  const [drag, setDrag] = useState<{ readonly x: number; readonly y: number; readonly to: Region | undefined } | undefined>(undefined);
  const [on, setOn] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const marks = drafts.flatMap((c, i) => (c.anchor.kind === 'picture' && c.anchor.item === p.item && c.anchor.file === p.file && c.anchor.finding === finding ? [{ c, a: c.anchor, n: i + 1 }] : []));
  const start = (part: Region | undefined): void => {
    setOn(true);
    const anchor: PictureAnchor = { kind: 'picture', item: p.item, file: p.file, screen: p.screen, ...(part ? { region: part } : {}), ...(finding ? { finding } : {}) };
    write({ id: newCommentId(), place, anchor });
  };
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
  // The mark of the comment being written, on the picture it was begun on.
  const fresh = on && writing?.place === place && !writing.was && writing.anchor.kind === 'picture' && writing.anchor.file === p.file ? writing.anchor : undefined;
  const asked = marks.some((m) => m.a.region);
  return (
    <figure className="aar-p">
      <figcaption id={own}>{label}</figcaption>
      <span className="aar-im">
        <span>
          <img
            src={p.src}
            alt={`${p.screen}, ${label.toLowerCase()}`}
            {...(loaded ? { 'data-in': '' } : {})}
            onLoad={(e) => {
              setLoaded(true);
              onShape?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
            }}
          />
          {region && !asked ? <span className="aar-mk" style={box(region)} /> : null}
          {may ? (
            <button
              type="button"
              className="aar-hit"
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
          {drag?.to ? <span className="aar-mk me" style={box(drag.to)} /> : null}
          {marks.map(({ c, a, n }) => (
            <button key={c.id} type="button" className={`aar-mk me${a.region ? '' : ' all'}`} style={a.region ? box(a.region) : undefined} data-comment={c.id} data-place={place} aria-label={`Comment ${n}: ${c.body}`} onClick={() => write({ id: c.id, anchor: a, place, was: c })}>
              <Mark n={n} g={a.region} />
            </button>
          ))}
          {fresh?.region ? <span className="aar-mk me" style={box(fresh.region)} /> : null}
        </span>
      </span>
    </figure>
  );
}
