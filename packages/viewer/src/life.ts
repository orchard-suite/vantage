/**
 * The viewer's one lifetime on a page. The app opens one document after
 * another without a reload, so every window and document listener, timer,
 * stream, and observer the viewer starts while a document is mounted ends
 * when it unmounts. A listener passes `alive()` as its signal; anything
 * else hands its stop to `atEnd`. One document is mounted at a time.
 */
let controller = new AbortController();
let stops: (() => void)[] = [];

/** The signal a window or document listener passes, so it goes with the mount. */
export const alive = (): AbortSignal => controller.signal;

/** Runs `stop` once, when the mount ends: an interval, a stream, an observer, a change to the page around it. */
export function atEnd(stop: () => void): void {
  stops.push(stop);
}

/** Ends the mount: every listener goes, and every stop runs once, newest first. The next mount starts a new life. */
export function end(): void {
  controller.abort();
  const now = stops.reverse();
  stops = [];
  controller = new AbortController();
  for (const s of now) s();
}

/** Puts the viewer's theme, styles, and title on the page around it, and gives the page its own back when the mount ends. */
export function dressPage(theme: string, css: string, title: string): void {
  const was = { theme: document.documentElement.dataset['theme'], title: document.title };
  document.documentElement.dataset['theme'] = theme;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  document.title = title;
  atEnd(() => {
    style.remove();
    if (was.theme === undefined) delete document.documentElement.dataset['theme'];
    else document.documentElement.dataset['theme'] = was.theme;
    document.title = was.title;
  });
}
