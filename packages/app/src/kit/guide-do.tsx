/**
 * What a page of a guide gives a reader to do (VAN-5098): a practice, which
 * is one task on a copy of the screen; a picture whose parts light up as
 * they are pointed at; and a table that hides its answers. A practice shows
 * a picture of the screen before each press, moves it to where the press
 * goes, and changes nothing of the reader's.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { GuideBlock } from '../../../hub/src/web/guide-model.ts';
import { GuideShapes } from './guide-art.tsx';
import { Icon } from './icon.tsx';

type Of<K extends GuideBlock['kind']> = Extract<GuideBlock, { readonly kind: K }>;
type Step = Of<'practice'>['steps'][number];

/** In a window this narrow, a phone's and never the column of a page on a desktop, the copy is shown no smaller than this, and moves instead. */
const NARROW = { width: 560, scale: 0.62 } as const;
/** How far around the place to press the light reaches, in the copy's own pixels. */
const AROUND = { x: 4, y: 3 } as const;
/** A place wider than this is looked at from its start, where its words are. */
const WIDE = 340;
/** What the done screen is centered on. */
const MIDDLE = { x: 0.34, y: 0.33, w: 0.31, h: 0.26 } as const;

/** Where the copy sits in its window: whole where it fits, with the place to press in the middle where it does not. */
function cameraOf(view: { readonly width: number; readonly height: number }, copy: Of<'practice'>, box: Step['box']): string {
  const scale = Math.max(view.width / copy.width, view.width < NARROW.width ? NARROW.scale : 0, view.height / copy.height);
  const x = view.width / 2 - (box.x * copy.width + Math.min(box.w * copy.width, WIDE) / 2) * scale;
  const y = view.height / 2 - (box.y + box.h / 2) * copy.height * scale;
  const inside = (at: number, room: number): number => Math.min(0, Math.max(room, at));
  return `translate(${inside(x, view.width - copy.width * scale)}px,${inside(y, view.height - copy.height * scale)}px) scale(${scale})`;
}

/** One task on a copy of the screen. `onDone` hears that the reader reached its end. */
export function Practice({ practice: p, onDone }: { readonly practice: Of<'practice'>; readonly onDone: () => void }) {
  const [at, setAt] = useState(0);
  const [size, setSize] = useState<{ readonly width: number; readonly height: number }>();
  /** Counts the presses that missed, so each lights the place again. */
  const [missed, setMissed] = useState(0);
  const view = useRef<HTMLDivElement>(null);
  const hit = useRef<HTMLButtonElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const step = p.steps[at];
  useLayoutEffect(() => {
    const el = view.current;
    if (!el) return;
    const fit = (): void => setSize({ width: el.clientWidth, height: el.clientHeight });
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    fit();
    return () => watch.disconnect();
  }, []);
  // The next screen is there before the press that asks for it.
  const ahead = p.steps[at + 1]?.src ?? p.end;
  useEffect(() => {
    if (at > 0 || missed > 0) new Image().src = ahead;
  }, [ahead, at, missed]);
  const go = (to: number, byKey: boolean): void => {
    setAt(to);
    setMissed(0);
    if (to < p.steps.length) return;
    onDone();
    // The button that was pressed is gone, so a person on the keyboard goes on from the end.
    if (byKey) requestAnimationFrame(() => over.current?.querySelector<HTMLElement>('a,button')?.focus());
  };
  const place = (box: Step['box']): CSSProperties => ({ left: box.x * p.width - AROUND.x, top: box.y * p.height - AROUND.y, width: box.w * p.width + AROUND.x * 2, height: box.h * p.height + AROUND.y * 2 });
  return (
    <div className={`gx-stage${step ? '' : ' fin'}`} role="group" aria-label={p.title}>
      <div className="gx-view" ref={view} onClick={() => setMissed((n) => n + 1)} onPointerEnter={() => void (new Image().src = ahead)}>
        <div className="gx-cam" style={{ width: p.width, height: p.height, ...(size ? { transform: cameraOf(size, p, step?.box ?? MIDDLE) } : { visibility: 'hidden' }) }}>
          <img src={step?.src ?? p.end} alt="" draggable={false} />
          {step ? (
            <button
              key={missed ? `missed ${missed}` : 'hit'}
              ref={hit}
              type="button"
              className={`gx-hit${missed ? ' look' : ''}`}
              aria-label={step.say}
              style={place(step.box)}
              onClick={(e) => {
                e.stopPropagation();
                go(at + 1, e.detail === 0);
              }}
            />
          ) : null}
        </div>
        <div className="gx-end" ref={over}>
          {step ? null : (
            <div>
              <GuideShapes />
              <b>{p.done}</b>
              <p>
                {p.yours ? <a href={p.yours.href}>Do it in your own space</a> : null}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    go(0, false);
                    if (e.detail === 0) requestAnimationFrame(() => hit.current?.focus());
                  }}
                >
                  Again
                </button>
              </p>
            </div>
          )}
        </div>
      </div>
      <div className="gx-say">
        <span className="gx-n" aria-hidden="true">
          {p.steps.map((_, i) => (
            <i key={i} className={i < at ? 'd' : i === at ? 'c' : undefined} />
          ))}
        </span>
        <b className="gx-t" aria-live="polite">
          {step?.say ?? 'Done.'}
        </b>
        {step ? (
          <button type="button" className="gx-show" onClick={() => go(at + 1, false)}>
            Show me
          </button>
        ) : null}
      </div>
    </div>
  );
}

const share = (n: number): string => `${n * 100}%`;

/** A picture with a number on each part; pointing at a number, or at its line under the picture, lights the part. */
export function Look({ look: l }: { readonly look: Of<'look'> }) {
  const [at, setAt] = useState<number>();
  // The light goes out from where it was, so it keeps its last place.
  const last = useRef(0);
  if (at !== undefined) last.current = at;
  const lit = l.marks[last.current]?.of;
  const on = (i: number) => ({ className: at === i ? 'on' : undefined, onPointerEnter: () => setAt(i) });
  return (
    <div className="gx-look" onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(undefined)}>
      <div className="gx-pic">
        <a href={l.src} title="See it large">
          <img src={l.src} alt={l.says} loading="lazy" decoding="async" {...(l.width && l.height ? { width: l.width, height: l.height } : {})} />
        </a>
        {lit ? <span className={`gx-spot${at === undefined ? '' : ' on'}`} style={{ left: share(lit.x), top: share(lit.y), width: share(lit.w), height: share(lit.h) }} /> : null}
        {l.marks.map((m, i) => (
          <button key={i} type="button" className={`gx-dot${at === i ? ' on' : ''}`} aria-label={`Part ${i + 1}${l.parts[i]?.title ? `: ${l.parts[i].title.replace(/<[^>]+>/g, '')}` : ''}`} aria-pressed={at === i} style={{ left: share(m.dot[0]), top: `min(${share(m.dot[1])},calc(100% - 18px))` }} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(undefined)} onClick={() => setAt(i)}>
            {i + 1}
          </button>
        ))}
      </div>
      <ol className="gx-parts">
        {l.parts.map((p, i) => (
          <li key={i} {...on(i)} onClick={() => setAt(i)}>
            {p.title ? <b dangerouslySetInnerHTML={{ __html: p.title }} /> : null}
            <span dangerouslySetInnerHTML={{ __html: p.says }} />
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A table of words and what they mean. Asked for, it hides each meaning until the reader presses it. */
export function Quiz({ quiz: q }: { readonly quiz: Of<'quiz'> }) {
  const [asks, setAsks] = useState(false);
  const table = useRef<HTMLDivElement>(null);
  const answers = (): HTMLElement[] => [...(table.current?.querySelectorAll<HTMLElement>('td:nth-child(2)>span') ?? [])];
  // The table is the page's own HTML, so what makes an answer a button is put on it here.
  useEffect(() => {
    for (const a of answers()) {
      a.classList.remove('s');
      if (!asks) for (const x of ['role', 'tabindex', 'aria-label']) a.removeAttribute(x);
      else {
        a.setAttribute('role', 'button');
        a.setAttribute('tabindex', '0');
        a.setAttribute('aria-label', 'Show what it means');
      }
    }
  }, [asks, q.html]);
  const show = (t: EventTarget): boolean => {
    const a = asks && t instanceof Element ? answers().find((x) => x.contains(t)) : undefined;
    if (!a || a.classList.contains('s')) return false;
    a.classList.add('s');
    for (const x of ['role', 'aria-label']) a.removeAttribute(x);
    return true;
  };
  return (
    <div className={`gx-cards${asks ? ' q' : ''}`}>
      <div className={`gx-ch${q.headed ? ' up' : ''}`}>
        <button type="button" aria-pressed={asks} onClick={() => setAsks(!asks)}>
          {asks ? 'Show them all' : 'Test yourself'}
        </button>
      </div>
      <div
        ref={table}
        className="g-words"
        onClickCapture={(e) => void (show(e.target) && e.preventDefault())}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && show(e.target)) e.preventDefault();
        }}
        dangerouslySetInnerHTML={{ __html: q.html }}
      />
    </div>
  );
}

/** The way from a practice to the same thing done for real. */
export const Yours = ({ yours: y }: { readonly yours: Of<'yours'> }) => (
  <a className="gp-go" href={y.href}>
    {y.label}
    <Icon name="right" size={16} />
  </a>
);
