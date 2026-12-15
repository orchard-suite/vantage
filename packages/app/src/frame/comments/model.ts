/**
 * A person's comments on the page they read (VAN-5068): their layer, read
 * with the page and kept fresh while Sprout works a batch, and every change
 * saved to the hub the moment it is made, so a closed tab loses nothing.
 * The pages touched on this visit are remembered, so leaving asks only
 * after the person added or changed a comment.
 */
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { COMMENTS_API, type CommentDraft, type CommentLayer, type CommentPicture, type DraftPage, type PageComment } from '../../../../hub/src/page-comments/contract.ts';
import { SPROUT_API } from '../../../../hub/src/sprout/contract.ts';
import { startConversation, startToday } from '../../chat/state/api.ts';
import { get, send, sendForm } from '../../lib/api.ts';
import { dock, NEW_CHAT } from '../dock-store.ts';

export const layerKey = (page: string): readonly ['comments', string] => ['comments', page];
export const PAGES_KEY = ['comments', '#pages'] as const;
const EMPTY: CommentLayer = { drafts: [], sent: [] };
/** How often a page reads its layer again while Sprout has comments open. */
const WATCH_MS = 4_000;
/** How long after a send a batch is watched for its results. */
const WATCH_FOR_MS = 30 * 60_000;

/** The page as a comment names it: its address without the hash. */
export const bare = (href: string): string => href.split('#', 1)[0] ?? href;

/** A new comment's id, made here so saving it again is the same save. */
export const newCommentId = (): string => `c_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;

/** Whether a batch still waits on Sprout for an result, lately sent. */
const watching = (l: CommentLayer): boolean => l.sent.some((b) => Date.now() - Date.parse(b.sentAt) < WATCH_FOR_MS && b.comments.some((c) => c.result === 'open'));

/** The reader's layer on a page: their drafts and the batches lately sent from it. */
export function useCommentLayer(page: string | undefined): CommentLayer {
  const q = useQuery({
    queryKey: layerKey(page ?? ''),
    queryFn: ({ signal }) => get<CommentLayer>(`${COMMENTS_API}?page=${encodeURIComponent(page!)}`, signal),
    enabled: page !== undefined,
    staleTime: 30_000,
    refetchInterval: (query) => (query.state.data && watching(query.state.data) ? WATCH_MS : false),
  });
  return q.data ?? EMPTY;
}

/** Every page where the reader holds comments not sent. */
export function useDraftPages(): readonly DraftPage[] {
  const q = useQuery({ queryKey: PAGES_KEY, queryFn: ({ signal }) => get<{ pages: DraftPage[] }>(`${COMMENTS_API}/pages`, signal), staleTime: 60_000 });
  return q.data?.pages ?? [];
}

const touched = new Set<string>();
/** Whether the reader added or changed a comment on this page on this visit. */
export const touchedHere = (page: string): boolean => touched.has(page);
/** The visit to a page starts again: leaving it asks only after a new change. */
export const freshVisit = (page: string): void => void touched.delete(page);

function putLocal(client: QueryClient, page: string, change: (drafts: readonly PageComment[]) => readonly PageComment[]): void {
  client.setQueryData<CommentLayer>(layerKey(page), (l) => ({ ...(l ?? EMPTY), drafts: change(l?.drafts ?? []) }));
}

export interface Comments {
  /** Saves a comment, made or changed; the page shows it at once. */
  readonly save: (id: string, d: CommentDraft) => Promise<PageComment>;
  readonly remove: (c: PageComment) => Promise<void>;
  /** Sends every comment on the page to the dock's conversation as one message; answers the conversation it went to. */
  readonly send: (page: string, note: string) => Promise<string>;
}

export function useComments(): Comments {
  const client = useQueryClient();
  return {
    save: async (id, d) => {
      const now = new Date().toISOString();
      touched.add(d.page);
      putLocal(client, d.page, (all) => (all.some((c) => c.id === id) ? all.map((c) => (c.id === id ? { ...c, ...d, updatedAt: now } : c)) : [...all, { ...d, id, createdAt: now, updatedAt: now }]));
      try {
        const saved = await send<PageComment>('PUT', `${COMMENTS_API}/${id}`, d);
        putLocal(client, d.page, (all) => all.map((c) => (c.id === id ? saved : c)));
        return saved;
      } finally {
        void client.invalidateQueries({ queryKey: PAGES_KEY });
      }
    },
    remove: async (c) => {
      touched.add(c.page);
      putLocal(client, c.page, (all) => all.filter((x) => x.id !== c.id));
      await send('DELETE', `${COMMENTS_API}/${c.id}`).catch(() => undefined);
      void client.invalidateQueries({ queryKey: PAGES_KEY });
    },
    send: async (page, note) => {
      const at = dock.get().conversation;
      const id = at === null ? (await startToday()).id : at === NEW_CHAT ? (await startConversation()).id : at;
      await send('POST', `${SPROUT_API}/${encodeURIComponent(id)}/send`, { type: 'comments', page, ...(note.trim() ? { note: note.trim() } : {}), zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      touched.delete(page);
      // The dock opens on the conversation the comments went to.
      dock.open(at === NEW_CHAT ? id : at);
      await Promise.all([client.invalidateQueries({ queryKey: layerKey(page) }), client.invalidateQueries({ queryKey: PAGES_KEY })]);
      return id;
    },
  };
}

/** Keeps a picture in the reader's own store, for a comment to name. */
export function keepPicture(file: File): Promise<CommentPicture> {
  const form = new FormData();
  form.set('file', file);
  return sendForm<CommentPicture>(`${COMMENTS_API}/pictures`, form);
}

export const pictureUrl = (p: CommentPicture): string => `${COMMENTS_API}/pictures/${encodeURIComponent(p.id)}`;
