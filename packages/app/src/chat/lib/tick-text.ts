// upstream: t3code timeline.messages@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * A label that counts by the second without drawing the page again: one
 * clock for every such label, running only while one is on the page.
 */
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  timer ??= setInterval(() => {
    for (const each of listeners) each();
  }, 1000);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/**
 * Ref callback that writes `format(Date.now())` into a node and, while `live`,
 * rewrites it each second. Running timers update through the DOM so a
 * ticking label never re-renders the rows around it.
 */
export function tickTextContent(format: (nowMs: number) => string, live: boolean) {
  return (node: HTMLElement | null): (() => void) | undefined => {
    if (!node) return undefined;
    const write = (): void => {
      const text = format(Date.now());
      if (node.textContent !== text) node.textContent = text;
    };
    write();
    return live ? subscribe(write) : undefined;
  };
}
