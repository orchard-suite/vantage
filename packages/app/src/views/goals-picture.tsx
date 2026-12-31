/**
 * The Goals place's picture (VAN-5054): the cut's goals as the tree the
 * hub draws for this reader, read at the page's own width and theme, so a
 * phone gets a narrow tree and never a small one. A goal's words open it
 * in place. `PictureOut` gives the same picture as a PNG and as a deck slide.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PlacePicture } from '../../../hub/src/web/goals-place-model.ts';
import { getText, send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';

const DARK = '(prefers-color-scheme: dark)';

const dark = (): boolean => {
  const worn = document.documentElement.getAttribute('data-theme');
  return worn === 'dark' || (worn !== 'light' && matchMedia(DARK).matches);
};

function watchTheme(change: () => void): () => void {
  const worn = new MutationObserver(change);
  worn.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const system = matchMedia(DARK);
  system.addEventListener('change', change);
  return () => {
    worn.disconnect();
    system.removeEventListener('change', change);
  };
}

/** How long a width holds before the picture is read for it, so a window being dragged asks once. */
const SETTLE_MS = 120;

/** The width of the box the picture stands in, once it holds still. */
function useWidth(): [(el: HTMLDivElement | null) => void, number] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const read = (): void => setWidth(Math.round(el.clientWidth));
    read();
    const seen = new ResizeObserver(() => {
      clearTimeout(wait);
      wait = setTimeout(read, SETTLE_MS);
    });
    seen.observe(el);
    return () => {
      clearTimeout(wait);
      seen.disconnect();
    };
  }, [el]);
  return [setEl, width];
}

const withAsk = (href: string, ask: Readonly<Record<string, string>>): string => `${href}${href.includes('?') ? '&' : '?'}${new URLSearchParams(ask).toString()}`;

const useDark = (): boolean => useSyncExternalStore(watchTheme, dark, () => false);

/** What a reader takes away of the picture: the file, or a slide of it. */
export function PictureOut({ p, say }: { readonly p: PlacePicture; readonly say: (words: string | null) => void }) {
  const isDark = useDark();
  const [making, setMaking] = useState(false);
  const deck = (): void => {
    setMaking(true);
    send<{ url: string }>('POST', p.deck.at, p.deck.body)
      .then((made) => navigate(made.url))
      .catch((e: unknown) => say(e instanceof Error ? e.message : 'The deck could not be made.'))
      .finally(() => setMaking(false));
  };
  if (p.empty) return null;
  return (
    <span className="gpl-out">
      <a className="btn ghost sm" href={withAsk(p.png, { theme: isDark ? 'dark' : 'light' })} download>
        PNG
      </a>
      <button type="button" className="btn ghost sm" onClick={deck} disabled={making}>
        {making ? 'Making the deck' : 'Deck slide'}
      </button>
    </span>
  );
}

export function GoalsPicture({ p, none, say }: { readonly p: PlacePicture; readonly none: string; readonly say: (words: string | null) => void }) {
  const [box, width] = useWidth();
  const isDark = useDark();
  const [svg, setSvg] = useState<string | null>(null);
  const theme = isDark ? 'dark' : 'light';
  const said = useRef(say);
  said.current = say;

  useEffect(() => {
    if (p.empty || !width) return;
    const stop = new AbortController();
    getText(withAsk(p.svg, { width: String(width), theme, ground: 'none' }), stop.signal)
      .then(setSvg)
      .catch((e: unknown) => {
        if (!stop.signal.aborted) said.current(e instanceof Error ? e.message : 'The picture could not be read.');
      });
    return () => stop.abort();
  }, [p.svg, p.empty, width, theme]);

  // A goal in the picture is a link inside an SVG, which the app's own link handling does not see.
  const open = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.('a');
    const href = a?.getAttribute('href');
    if (!href) return;
    e.preventDefault();
    navigate(href);
  };

  if (p.empty) return <p className="none-here" dangerouslySetInnerHTML={{ __html: none }} />;
  return (
    <div className="gpl-pic">
      <div ref={box} className="gpl-tree" role="img" aria-label={p.label} aria-busy={svg === null} onClick={open} {...(svg !== null ? { dangerouslySetInnerHTML: { __html: svg } } : {})} />
    </div>
  );
}
