/**
 * The hub's browser bundles the app mounts (the viewer, the editor, the
 * roadmap): each loaded once for the life of the page from the hub's own
 * release, and found by the global it sets. One already on the page is used
 * as it is.
 */

const loading = new Map<string, Promise<unknown>>();

/** Loads `/<file>.js` of this release once and answers the global it sets, `window[name]`. */
export function loadBundle<T>(file: string, name: string, version: string): Promise<T> {
  const have = (): T | undefined => (window as unknown as Record<string, T | undefined>)[name];
  const now = have();
  if (now) return Promise.resolve(now);
  const started = loading.get(file);
  if (started) return started as Promise<T>;
  const load = new Promise<T>((ok, fail) => {
    const s = document.createElement('script');
    s.src = `/${file}.js?v=${encodeURIComponent(version)}`;
    s.onload = () => {
      const b = have();
      if (b) ok(b);
      else fail(new Error(`The ${file} did not load.`));
    };
    s.onerror = () => {
      loading.delete(file);
      fail(new Error(`The ${file} did not load.`));
    };
    document.head.appendChild(s);
  });
  loading.set(file, load);
  return load;
}
