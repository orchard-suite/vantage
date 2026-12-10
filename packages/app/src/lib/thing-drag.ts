/**
 * A thing carried by a drag, from the card Sprout's conversation shows for
 * what it made to a place that keeps it (VAN-5042 point 11): a space in the
 * Spaces panel, or a folder of the Docs. Dropped, a document moves to that
 * space, and into the folder when it is one; its old address still finds it.
 * A record stays in its registry, so it is not carried.
 */
import { useState, type DragEvent } from 'react';
import { useActs } from './acts.tsx';
import { send } from './api.ts';

/** The drag's own type: no other drag carries it. */
export const THING_TYPE = 'application/x-vantage-thing';

export interface CarriedThing {
  /** `workspace/document`. */
  readonly address: string;
  readonly title: string;
}

/** Puts the thing on a drag, with its page as a link for anything else it is dropped on. */
export function carryThing(dt: DataTransfer, thing: CarriedThing, href: string): void {
  dt.setData(THING_TYPE, JSON.stringify(thing));
  dt.setData('text/uri-list', new URL(href, location.origin).href);
  dt.setData('text/plain', thing.title);
  dt.effectAllowed = 'move';
}

/** Whether a drag carries a thing; its data is read only on the drop. */
export const carriesThing = (dt: DataTransfer | null): boolean => Boolean(dt && [...dt.types].includes(THING_TYPE));

/** The thing a drop carries, or null for any other drop. */
export function droppedThing(dt: DataTransfer | null): CarriedThing | null {
  try {
    const t = JSON.parse(dt?.getData(THING_TYPE) || 'null') as Partial<CarriedThing> | null;
    return typeof t?.address === 'string' && typeof t.title === 'string' ? { address: t.address, title: t.title } : null;
  } catch {
    return null;
  }
}

/** Where a document lives, from its address; null for anything else, such as a record or a file in a person's own store (`files/<id>`). */
export function documentAt(address: string): { readonly workspace: string; readonly doc: string } | null {
  const [workspace, doc, ...rest] = address.split('/');
  return workspace && doc && !rest.length && workspace !== 'files' ? { workspace, doc } : null;
}

/** A file in a person's own store, from its address (`files/<id>`); null for anything else. */
export function fileAt(address: string): string | null {
  const id = address.startsWith('files/') ? address.slice('files/'.length) : '';
  return id && !id.includes('/') ? id : null;
}

/** Keeps the thing in a space, and in one of its folders when named; answers where it is now. */
export async function keepThing(thing: CarriedThing, space: string, folder?: string): Promise<string> {
  const at = documentAt(thing.address);
  if (!at) throw new Error(`${thing.title} is not a document, so it stays where it is.`);
  const doc = await send<{ id: string }>('GET', `/api/v1/workspaces/${encodeURIComponent(at.workspace)}/documents/${encodeURIComponent(at.doc)}`);
  let url = `/w/${encodeURIComponent(at.workspace)}/${encodeURIComponent(at.doc)}`;
  if (at.workspace !== space) url = (await send<{ url: string }>('POST', `/api/v1/documents/${doc.id}/move`, { workspace: space })).url;
  if (folder) await send('PUT', `/api/v1/documents/${doc.id}/folder`, { folderId: folder });
  return url;
}

/** A place a thing is dropped on: the props it takes, and whether a thing hovers over it now. */
export function useThingDrop(keep: (thing: CarriedThing) => void): { readonly over: boolean; readonly props: { onDragOver: (e: DragEvent) => void; onDragLeave: () => void; onDrop: (e: DragEvent) => void } } {
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e) => {
        if (!carriesThing(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e) => {
        setOver(false);
        const thing = droppedThing(e.dataTransfer);
        if (!thing) return;
        e.preventDefault();
        keep(thing);
      },
    },
  };
}

/** A place that keeps what is dropped on it: a space, or one of its folders. It says what it kept, and the page and the frame read again. */
export function useKeepHere(space: string, where: string, folder?: string): ReturnType<typeof useThingDrop> {
  const { say, refresh } = useActs();
  return useThingDrop((thing) => {
    keepThing(thing, space, folder).then(
      () => {
        say(`Kept ${thing.title} in ${where}.`);
        void refresh();
      },
      (e: unknown) => say(e instanceof Error && e.message ? e.message : 'That did not work.'),
    );
  });
}
