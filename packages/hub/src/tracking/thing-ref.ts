/**
 * A thing of the estate's catalog, named: by its kind and its key there. An
 * item's `about` link, the thing's page, and its address in the text space
 * all write it through here. Nothing here reads the catalog.
 */

/** The name the hub's own read of the catalog goes by in an `about` link. */
export const HUB_CATALOG = 'catalog';

const THING = /^([a-z][a-z0-9_]*):(.+)$/;

/** A thing in the catalog: its kind and its key there. */
export interface ThingRef {
  readonly kind: string;
  readonly key: string;
}

/** The thing an `about` link names; undefined for one that names no kind. */
export function thingOf(target: string): ThingRef | undefined {
  const m = THING.exec(target.slice(target.indexOf(':') + 1));
  return m ? { kind: m[1]!, key: m[2]! } : undefined;
}

/** A thing as an item of any space names it. */
export const aboutThing = (t: ThingRef): string => `${HUB_CATALOG}:${t.kind}:${t.key}`;

/** A thing's path, on the hub and in the text space alike: a key's slashes stay, so it reads as the catalog writes it. */
export const thingPath = (t: ThingRef): string => `catalog/${encodeURIComponent(t.kind)}/${t.key.split('/').map(encodeURIComponent).join('/')}`;
export const thingHref = (t: ThingRef): string => `/${thingPath(t)}`;
