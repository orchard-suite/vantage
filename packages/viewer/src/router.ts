/** Hash routes: `#view`, `#view/node`, `#view/node?open=container`, `#view?level=<kind>`, a roadmap narrowed to one level (VAN-3051), `#view/node?since=<time>`, which shows what changed in the view since then, and `#view?note=<id>`, which opens a note on it. */
export interface Route {
  readonly view?: string;
  readonly node?: string;
  readonly open?: string;
  readonly since?: string;
  readonly level?: string;
  readonly note?: string;
}

export function parseRoute(hash: string): Route {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const q = raw.indexOf('?');
  const path = q >= 0 ? raw.slice(0, q) : raw;
  const params = new URLSearchParams(q >= 0 ? raw.slice(q + 1) : '');
  const [view, node] = path.split('/').map((s) => decodeURIComponent(s));
  const open = params.get('open');
  const since = params.get('since');
  const level = params.get('level');
  const note = params.get('note');
  return {
    ...(view ? { view } : {}),
    ...(node ? { node } : {}),
    ...(open ? { open } : {}),
    ...(since ? { since } : {}),
    ...(level ? { level } : {}),
    ...(note ? { note } : {}),
  };
}

export function formatRoute(r: Route): string {
  if (!r.view) return '#';
  let out = `#${encodeURIComponent(r.view)}`;
  if (r.node) out += `/${encodeURIComponent(r.node)}`;
  const kept = (['open', 'level'] as const).flatMap((k) => (r[k] ? [`${k}=${encodeURIComponent(r[k])}`] : []));
  return kept.length ? `${out}?${kept.join('&')}` : out;
}

/**
 * Moves within the document in place, so Back leaves the document in one
 * press instead of retracing every view. The move still fires hashchange,
 * so everything that listens for the reader's own moves hears it.
 */
export function go(r: Route): void {
  moveTo(formatRoute(r));
}

function moveTo(hash: string): void {
  const before = location.href;
  history.replaceState(history.state, '', hash);
  if (location.href !== before) dispatchEvent(new HashChangeEvent('hashchange', { oldURL: before, newURL: location.href }));
}

/** Same-page links (`#view/box`) inside the viewer move in place too, unless the reader asked for a new tab or window. */
export function moveInPlace(root: HTMLElement): void {
  root.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = e.target instanceof Element ? e.target.closest('a')?.getAttribute('href') : undefined;
    if (!href?.startsWith('#')) return;
    e.preventDefault();
    moveTo(href);
  });
}
