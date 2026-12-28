/**
 * The guide beside the page (VAN-5098): what the page the reader is on is
 * for, a film of it, the chapters that teach it, and each of its parts. It
 * takes the place of Sprout's dock, on every width, and Sprout can be asked
 * about the page from its foot. `GuideButton` opens it, and `GuideMark` is
 * the small question mark beside one part of a page.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { GuideHelp } from '../../../hub/src/web/guide-model.ts';
import type { View } from '../../../hub/src/web/views.ts';
import { useDismiss } from '../kit/controls.tsx';
import { Film } from '../kit/guide-media.tsx';
import { Icon } from '../kit/icon.tsx';
import { get } from '../lib/api.ts';
import { dock } from './dock-store.ts';
import { guide, useGuideOpen } from './guide-store.ts';
import { guidePageOf } from './page-guide.ts';
import { SproutFace } from './sprout-face.tsx';

const useHelp = (page: string | undefined, on: boolean) => useQuery({ queryKey: ['guide-help', page], queryFn: ({ signal }) => get<GuideHelp>(`/api/v1/help/${encodeURIComponent(page!)}`, signal), enabled: on && page !== undefined, staleTime: Infinity });

/** The question mark in a page's top bar. */
export function GuideButton() {
  const on = useGuideOpen();
  return (
    <button type="button" className={`g-hb${on ? ' on' : ''}`} aria-label="Guide to this page" title="Guide to this page" aria-pressed={on} onClick={() => guide.toggle()}>
      <Icon name="help" size={18} />
    </button>
  );
}

/** Words of a guide's page: its links go to its own pages, and open them in the app. */
const Words = ({ html }: { readonly html: string }) => <div className="g-words" dangerouslySetInnerHTML={{ __html: html }} />;

function Panel({ help: h }: { readonly help: GuideHelp }) {
  return (
    <>
      <div className="g-p">
        <h2>{h.title}</h2>
        <p>{h.line}</p>
        {h.film ? (
          <>
            <Film film={h.film} bar={false} />
            <div className="g-says">{`${h.film.says}${h.film.seconds ? `, ${Math.round(h.film.seconds)} seconds` : ''}`}</div>
          </>
        ) : null}
        {h.learn.length ? (
          <>
            <h3>Learn it</h3>
            {h.learn.map((l) => (
              <a key={l.href} className="g-row" href={l.href}>
                <Icon name="right" size={14} />
                {l.title}
                {l.no ? <small>{`Chapter ${l.no}`}</small> : null}
              </a>
            ))}
          </>
        ) : null}
        {h.parts.length ? (
          <>
            <h3>On this page</h3>
            {h.parts.map((p) => (
              <details key={p.id} className="g-part-of">
                <summary className="g-row">
                  <Icon name="right" size={14} />
                  {p.title}
                </summary>
                <Words html={p.says} />
              </details>
            ))}
          </>
        ) : null}
      </div>
      <div className="g-foot">
        <button type="button" className="g-ask" onClick={() => dock.handOver(`About ${h.title} in Vantage (${h.address}/${h.id} in the guide):`)}>
          <SproutFace state="resting" size={16} />
          Ask Sprout about this page
        </button>
      </div>
    </>
  );
}

export function GuideDock({ view }: { readonly view: View | undefined }) {
  const on = useGuideOpen();
  const page = view ? guidePageOf(view) : undefined;
  const { data, error } = useHelp(page, on);
  const at = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    if (on) {
      opener.current = document.activeElement;
      at.current?.focus();
    } else if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
  }, [on]);
  if (!on) return null;
  return (
    <aside ref={at} className="sdock g-dock" aria-label="Guide" tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) guide.close();
      }}
      // A link to one of the guide's own pages shows it whole, so the panel steps aside.
      onClick={(e) => {
        if (e.target instanceof Element && e.target.closest('a[href]')) guide.close();
      }}
    >
      <header className="sdock-head">
        <span className="sdock-face">
          <Icon name="book" size={18} />
        </span>
        <span className="sdock-title">
          <b>Guide</b>
        </span>
        <span className="sdock-acts">
          <a className="ib" href={data?.href ?? '/guide'} aria-label="Open the full page" title="Open the full page">
            <Icon name="expand" size={15} />
          </a>
          <button type="button" className="ib" aria-label="Close" title="Close" onClick={() => guide.close()}>
            <Icon name="close" size={15} />
          </button>
        </span>
      </header>
      {data ? <Panel key={data.id} help={data} /> : <div className="g-p">{error ? <p>{error.message}</p> : null}</div>}
    </aside>
  );
}

const TIP_GAP = 10;

/** A part of a page of Vantage's guide: `page#part`. */
export type GuideAt = `${string}#${string}`;

/** The question mark beside one part of a page: what that part does, in a few sentences, and the way to its place in the guide. `at` is `page#part`. */
export function GuideMark({ at }: { readonly at: GuideAt }) {
  const [page, part] = at.split('#') as [string, string];
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ readonly left: number; readonly top: number }>();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const { data } = useHelp(page, open);
  const says = data?.parts.find((p) => p.id === part);
  useDismiss(open, () => setOpen(false), button, tip);
  useLayoutEffect(() => {
    const b = open ? button.current?.getBoundingClientRect() : undefined;
    const t = tip.current?.getBoundingClientRect();
    if (!b || !t) return;
    const under = b.bottom + TIP_GAP + t.height <= window.innerHeight;
    setPlace({ left: Math.max(TIP_GAP, Math.min(b.left - 24, window.innerWidth - t.width - TIP_GAP)), top: under ? b.bottom + TIP_GAP : Math.max(TIP_GAP, b.top - TIP_GAP - t.height) });
  }, [open, says]);
  return (
    <>
      <button ref={button} type="button" className={`g-m${open ? ' on' : ''}`} aria-label="What this does" title="What this does" aria-expanded={open} {...(open ? { 'aria-controls': id } : {})} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(!open); }}>
        <Icon name="help" size={14} />
      </button>
      {open && says
        ? createPortal(
            <div ref={tip} id={id} className="g-tip" role="dialog" aria-label={says.title} style={place ?? { visibility: 'hidden' }}>
              <b>{says.title}</b>
              <Words html={says.says} />
              <a href={says.href} onClick={() => setOpen(false)}>
                Read more in the guide
              </a>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
