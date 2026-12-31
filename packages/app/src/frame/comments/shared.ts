/**
 * The comments everyone who reads a document or a record sees (VAN-3048),
 * as the app holds them: read once for a page, drawn on its words, over its
 * picture, and in its list, and read again after each act. While a person
 * waits for Sprout to answer in a thread, they are read again now and then;
 * on a document its open viewer hands over every change as it happens.
 */
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { anchorLabel } from '../../../../hub/src/page-comments/contract.ts';
import type { SharedAnchor } from '../../../../hub/src/page-comments/locate.ts';
import type { SharedComment, SharedComments } from '../../../../hub/src/page-comments/threads.ts';
import type { View } from '../../../../hub/src/web/views.ts';
import type { Everyone } from './comment-card.tsx';
import type { Placed } from './marks.tsx';
import type { HubPerson } from '../../../../viewer/src/hub.ts';
import { get, send } from '../../lib/api.ts';
import { reloadPage } from '../../lib/page-reload.ts';

/** What the comments are on: a document or a record, by its route. */
export interface SharedOn {
  readonly kind: 'document' | 'record';
  readonly api: string;
}

/** A first comment and its replies, oldest first. */
export interface SharedThread {
  readonly root: SharedComment;
  readonly replies: readonly SharedComment[];
}

export function documentOn(file: string): SharedOn {
  const [space = '', slug = ''] = file.split('/');
  return { kind: 'document', api: `/api/v1/workspaces/${encodeURIComponent(space)}/documents/${encodeURIComponent(slug)}` };
}
export const recordOn = (ref: string): SharedOn => ({ kind: 'record', api: `/api/v1/decisions/${encodeURIComponent(ref)}` });

/** What a page's comments are on; nothing on a page that is no document and no record. */
export const sharedOn = (view: View | undefined): SharedOn | undefined => (view?.kind === 'doc' ? documentOn(view.file) : view?.kind === 'record' ? recordOn(view.ref) : undefined);

/** The words of a document's page or a record that a comment everyone reads may sit on: never the frame around them. */
export const SHARED_BODY = '.v-read-page, [data-comment-body]';

/** The document or record of the page on screen, for the reader's own comments drawn over it. */
export const SharedHere = createContext<SharedOn | undefined>(undefined);

/** A comment not sent, as one for everyone (VAN-5068): once it is posted, `posted` takes the reader's own away. Nothing where its part is no part of a document or a record. */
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

const WAIT_MS = 4_000;
const WAIT_FOR_MS = 10 * 60_000;
const NONE: SharedComments = { comments: [], canEdit: false };
export const sharedKey = (on: SharedOn | undefined): readonly unknown[] => ['shared-comments', on?.api];

export function threadsOf(all: readonly SharedComment[]): readonly SharedThread[] {
  return all.filter((c) => !c.replyTo).map((root) => ({ root, replies: all.filter((c) => c.replyTo === root.id) }));
}

const last = (t: SharedThread): SharedComment => t.replies[t.replies.length - 1] ?? t.root;

/** Sprout was called by the last word of the thread, and has not answered yet. */
export function waitsOnSprout(t: SharedThread): boolean {
  const c = last(t);
  return !t.root.resolvedAt && !c.agent && /(^|\s)@sprout\b/i.test(c.text) && Date.now() - Date.parse(c.createdAt) < WAIT_FOR_MS;
}

export interface Shared {
  readonly threads: readonly SharedThread[];
  readonly canEdit: boolean;
}

export function useShared(on: SharedOn | undefined): Shared {
  const { data = NONE } = useQuery({
    queryKey: sharedKey(on),
    queryFn: ({ signal }) => get<SharedComments>(`${on!.api}/comments`, signal),
    enabled: on !== undefined,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchInterval: (q) => (threadsOf(q.state.data?.comments ?? []).some(waitsOnSprout) ? WAIT_MS : false),
  });
  return useMemo(() => ({ threads: threadsOf(data.comments ?? []), canEdit: data.canEdit }), [data]);
}

/** Everyone a comment there may mention. Asked for once somebody starts to write. */
export function usePeople(on: SharedOn, wanted: boolean): readonly HubPerson[] {
  return useQuery({ queryKey: ['shared-people', on.api], queryFn: ({ signal }) => get<{ people: HubPerson[] }>(`${on.api}/people`, signal), enabled: wanted, staleTime: 5 * 60_000 }).data?.people ?? [];
}

export interface NewShared {
  readonly text: string;
  readonly view?: string | undefined;
  readonly anchor?: SharedAnchor | undefined;
  readonly replyTo?: string | undefined;
}

export interface SharedActs {
  readonly post: (c: NewShared) => Promise<void>;
  readonly settle: (id: string, resolved: boolean, note?: string) => Promise<void>;
  /** Accepts or declines the edit a comment proposes; an accepted one is on the page when this answers. */
  readonly rule: (id: string, accept: boolean) => Promise<void>;
}

export function useSharedActs(on: SharedOn): SharedActs {
  const client = useQueryClient();
  const call = async (path: string, body: unknown): Promise<void> => {
    try {
      await send('POST', `${on.api}/comments${path}`, body);
    } finally {
      // A refusal is read again too: the thread moved on since it was drawn.
      await client.invalidateQueries({ queryKey: sharedKey(on) });
    }
  };
  return {
    post: (c) => call('', c),
    settle: (id, resolved, note) => call(`/${encodeURIComponent(id)}/resolve`, { resolved, ...(note ? { note } : {}) }),
    rule: async (id, accept) => {
      await call(`/${encodeURIComponent(id)}/edit`, { accept });
      // A document's viewer hears of its new version; a record's page is read again.
      if (accept && on.kind === 'record') await reloadPage(client);
    },
  };
}

/** What a document's viewer shows: the view, every view it has, and the box selected. */
export interface Shown {
  readonly view?: string | undefined;
  readonly views: readonly string[];
  readonly node?: string | undefined;
}

const NOTHING: Shown = { views: [] };
let now: Shown = NOTHING;
const heard = new Set<() => void>();
/** What the open document shows, kept here for the parts of the app that stand outside its page. */
export const shown = {
  get: (): Shown => now,
  set(next: Shown | undefined): void {
    now = next ?? NOTHING;
    for (const l of heard) l();
  },
};
const subscribe = (l: () => void): (() => void) => {
  heard.add(l);
  return () => void heard.delete(l);
};
export const useShown = (): Shown => useSyncExternalStore(subscribe, shown.get, shown.get);

/** The part a thread is on, in words; none for the whole of its page. */
export const partOf = (c: SharedComment): string | undefined => (c.anchor ? anchorLabel(c.anchor) : undefined);

/** What came of a settled thread: the line its settler left, else its last word. */
export function cameOf(t: SharedThread): string {
  if (t.root.settled) return t.root.settled;
  const said = t.replies.length ? plain(last(t)).replace(/\s+/g, ' ').trim() : '';
  if (said) return said.length > 140 ? `${said.slice(0, 139)}…` : said;
  return `Settled${t.root.resolvedLabel ? ` by ${t.root.resolvedLabel}` : ''}`;
}

const TOKEN = /<@([^<>\s]{1,200})>/g;
/** A comment's words with each mention as a name. */
export const plain = (c: SharedComment): string => c.text.replace(TOKEN, (_, id: string) => `@${c.mentionLabels[id] ?? 'someone'}`);

/** A comment's words in pieces, a mention apart from the rest. */
export function pieces(c: SharedComment): readonly { readonly text: string; readonly mention?: true }[] {
  const out: { text: string; mention?: true }[] = [];
  let from = 0;
  for (const m of c.text.matchAll(/<@([^<>\s]{1,200})>|(?<![^\s])@sprout\b/gi)) {
    if (m.index > from) out.push({ text: c.text.slice(from, m.index) });
    out.push({ text: m[1] ? `@${c.mentionLabels[m[1]] ?? 'someone'}` : m[0], mention: true });
    from = m.index + m[0].length;
  }
  if (from < c.text.length) out.push({ text: c.text.slice(from) });
  return out;
}
