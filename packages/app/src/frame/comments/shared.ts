/**
 * The notes everyone who reads a document or a record sees (VAN-5017), for
 * the parts of the app that stand outside the section that draws them: the
 * marks on the page's words and over its picture (VAN-3048), and the card
 * that writes one from a selection. The section puts its rows here, so a
 * note says the same wherever it is opened.
 */
import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SharedAnchor } from '../../../../hub/src/page-comments/locate.ts';
import type { NoteRow } from '../../../../hub/src/web/notes-model.ts';
import type { View } from '../../../../hub/src/web/views.ts';
import type { NoteScene } from '../../kit/note-row.tsx';
import { get, send } from '../../lib/api.ts';
import { reloadPage } from '../../lib/page-reload.ts';
import type { Everyone } from './comment-card.tsx';
import type { Placed } from './marks.tsx';

/** What the notes are on: a document or a record, by its route. */
export interface SharedOn {
  readonly kind: 'document' | 'record';
  readonly api: string;
}

export function documentOn(file: string): SharedOn {
  const [space = '', slug = ''] = file.split('/');
  return { kind: 'document', api: `/api/v1/workspaces/${encodeURIComponent(space)}/documents/${encodeURIComponent(slug)}` };
}
export const recordOn = (ref: string): SharedOn => ({ kind: 'record', api: `/api/v1/decisions/${encodeURIComponent(ref)}` });

/** What a page's notes are on; nothing on a page that is no document and no record. */
export const sharedOn = (view: View | undefined): SharedOn | undefined => (view?.kind === 'doc' ? documentOn(view.file) : view?.kind === 'record' ? recordOn(view.ref) : undefined);

/** The words of a document's page or a record that a note may sit on: never the frame around them. */
export const SHARED_BODY = '.v-read-page, [data-comment-body]';

/** The document or record of the page on screen, for the reader's own comments drawn over it. */
export const SharedHere = createContext<SharedOn | undefined>(undefined);

/** A value one part of the app sets and others read as it changes. */
function kept<T>(none: T) {
  let now = none;
  const heard = new Set<() => void>();
  const read = (): T => now;
  const subscribe = (l: () => void): (() => void) => {
    heard.add(l);
    return () => void heard.delete(l);
  };
  return {
    get: read,
    set(next: T | undefined): void {
      now = next ?? none;
      for (const l of heard) l();
    },
    use: (): T => useSyncExternalStore(subscribe, read, read),
  };
}

/** What a document's viewer shows: the view, every view it has, and the box selected. */
export interface Shown {
  readonly view?: string | undefined;
  readonly views: readonly string[];
  readonly node?: string | undefined;
}
export const shown = kept<Shown>({ views: [] });

/** The notes of the page on screen, and how its section draws one. */
interface Here {
  readonly rows: readonly NoteRow[];
  readonly scene?: NoteScene;
}
const NOBODY: Here = { rows: [] };
const here = kept(NOBODY);
export const useNotesHere = here.use;

/** Hands the page's notes to the marks on it, for as long as its section stands. `at` is the page and the view shown. */
export function useSayNotes(rows: readonly NoteRow[], scene: NoteScene, at: string): void {
  // The marks draw what the rows say; a scene made again on each draw is the same scene.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => here.set({ rows, scene }), [rows, scene.api, scene.canEdit, scene.after, at]);
  useEffect(() => () => here.set(undefined), []);
}

/** A comment not sent, as a note for everyone (VAN-5068): once it is posted, `posted` takes the reader's own away. Nothing where its part is no part of a document or a record. */
export function useOpenToAll(): (p: Pick<Placed, 'comment' | 'range'>, posted: () => void) => Everyone | undefined {
  const on = useContext(SharedHere);
  return ({ comment: { anchor }, range }, posted) => {
    if (!on || anchor.kind === 'picture' || anchor.kind === 'epic') return undefined;
    if (anchor.kind !== 'passage') return on.kind === 'document' ? { on, part: { view: anchor.view, anchor }, posted } : undefined;
    if (!range?.startContainer.parentElement?.closest(SHARED_BODY)) return undefined;
    const view = on.kind === 'document' ? shown.get().view : undefined;
    return { on, part: { ...(view ? { view } : {}), anchor }, posted };
  };
}

export interface NewShared {
  readonly text: string;
  readonly view?: string | undefined;
  readonly anchor?: SharedAnchor | undefined;
}

/** Writes a note on a part of the page, and reads the page's notes again. */
export function usePost(): (on: SharedOn, note: NewShared) => Promise<void> {
  const client = useQueryClient();
  return async (on, note) => {
    await send('POST', `${on.api}/comments`, note);
    await (here.get().scene?.after?.() ?? reloadPage(client));
  };
}

const LOOK_MS = 4_000;
const LOOK_FOR_MS = 10 * 60_000;

/** Reads a page again once Sprout has answered in a note on it, for a page that hears of no change by itself. */
export function useAwaitSprout(rows: readonly NoteRow[], api: string): void {
  const client = useQueryClient();
  const waits = rows.some((r) => r.sprout);
  const had = rows.flatMap((r) => r.said.map((s) => s.id)).join(' ');
  useEffect(() => {
    if (!waits) return;
    const known = new Set(had.split(' '));
    const until = Date.now() + LOOK_FOR_MS;
    const timer = setInterval(() => {
      void get<{ comments: readonly { readonly id: string }[] }>(api).then(
        ({ comments }) => {
          if (Date.now() < until && comments.every((c) => known.has(c.id))) return;
          clearInterval(timer);
          void reloadPage(client);
        },
        () => undefined,
      );
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [waits, had, api, client]);
}
