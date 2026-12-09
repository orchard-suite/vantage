/**
 * Sprout where a person meets it on every page (VAN-5042 points 1 to 3):
 * the dock, a panel at the side of the page, and the pill at the foot of
 * the content that opens it. The frame mounts both once, so the dock keeps
 * its conversation, its draft, and a turn at work as the person moves
 * between pages. The dock shows any conversation, and goes full screen to
 * Sprout's own page and back with nothing lost: the draft and the stream
 * live in the chat's stores, not in the dock. The dock opens on the person's
 * conversation for today, where Sprout is their chief of staff; its first
 * message of the day makes it (VAN-5042 point 5). Sprout never speaks first: the
 * dock and the pill wait for a person to open them. On a phone the dock is
 * a sheet over the page, above the tab bar (look-dock.ts).
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ConversationSummary, PageRef } from '../../../hub/src/sprout/contract.ts';
import { SHOW_TOOLS, SPROUT_PAGE } from '../../../hub/src/sprout/contract.ts';
import { composerDrafts } from '../chat/composer/draft-store.ts';
import type { Conversation } from '../chat/state/conversation.ts';
import { addressOf } from '../chat/list/conversation-list.tsx';
import { useConversationList } from '../chat/list/use-list.ts';
import { useConversation } from '../chat/state/store.ts';
import { ChatView } from '../chat/thread/chat-view.tsx';
import { Menu, MenuGroup, MenuGroupLabel, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '../chat/ui/menu.tsx';
import { ToastProvider } from '../chat/ui/toast.tsx';
import { Icon } from '../kit/icon.tsx';
import { navigate } from '../lib/router.ts';
import { dayOf } from '../../../hub/src/day.ts';
import { dock, NEW_CHAT, todayOf, useDock, type DockStore } from './dock-store.ts';
import { leavePage, pageRefOf, runAct, takeSelection, watchSelection } from './page-acts.ts';
import type { PageDecl } from './page-sprout.ts';
import { FACE_SAYS, faceOf, SproutFace } from './sprout-face.tsx';

/** How many of the person's conversations the dock's menu lists; the rest are on Sprout's page. */
const RECENT = 8;

/** The dock's title for a new one-off, and for today's before its first message. */
const NEW_TITLE = 'New conversation';
const TODAY_TITLE = 'Today: chief of staff';

/** Goes full screen: Sprout's page, on the conversation the dock shows. The dock steps aside so one chat holds it. */
export function goFull(conversation: string | null, from: DockStore = dock): void {
  from.full(conversation, `${location.pathname}${location.search}`);
  navigate(conversation && conversation !== NEW_CHAT ? addressOf(conversation) : SPROUT_PAGE);
}

/** Back from full screen: the dock opens on the conversation shown, over the page it left, or the Desk. */
export function goDocked(conversation: string | null, from: DockStore = dock): void {
  const back = from.get().back;
  from.open(conversation);
  navigate(back && !back.startsWith(SPROUT_PAGE) ? back : '/');
}

/** Opens a thing beside the conversation: the page moves to it, and the conversation goes on in the dock (VAN-5042 point 11). */
export function openDocked(conversation: string | null, href: string, from: DockStore = dock): void {
  from.open(conversation);
  navigate(href);
}

/** The full-screen view's way back to the dock. */
export function DockButton({ conversation }: { readonly conversation: string | null }) {
  return (
    <button type="button" className="ib" aria-label="Back to the dock" title="Back to the dock" onClick={() => goDocked(conversation)}>
      <Icon name="shrink" size={15} />
    </button>
  );
}

/** The person's newest conversations, pinned first, for the dock's menu; today's has its own place above them. */
function recent(list: readonly ConversationSummary[], today: string | undefined): readonly ConversationSummary[] {
  return list
    .filter((c) => c.side !== true && c.settledAt === undefined && c.id !== today)
    .slice()
    .sort((a, b) => Number(b.pinnedAt !== undefined) - Number(a.pinnedAt !== undefined) || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, RECENT);
}

function DockHeader({ conversation, today, title, face, onClose, from, inPane }: { readonly conversation: string | null; readonly today: string | undefined; readonly title: string; readonly face: ReturnType<typeof faceOf>; readonly onClose: () => void; readonly from: DockStore; readonly inPane: boolean }) {
  const { conversations } = useConversationList();
  const listed = useMemo(() => recent(conversations, today), [conversations, today]);
  return (
    <header className="sdock-head">
      <span className="sdock-face" title={FACE_SAYS[face]}>
        <SproutFace state={face} size={22} label={FACE_SAYS[face]} />
      </span>
      <Menu>
        <MenuTrigger className="sdock-title" aria-label={`${title}: open another conversation`} title={title}>
          <b dir="auto">{title}</b>
          <Icon name="chevron" size={12} />
        </MenuTrigger>
        <MenuPopup align="start">
          <MenuItem onClick={() => from.show(null)} {...(conversation === null ? { 'aria-current': 'true' } : {})}>
            Today: chief of staff
          </MenuItem>
          <MenuItem onClick={() => from.show(NEW_CHAT)}>New conversation</MenuItem>
          {listed.length ? (
            <>
              <MenuSeparator />
              <MenuGroup>
                <MenuGroupLabel>Your conversations</MenuGroupLabel>
                {listed.map((c) => (
                  <MenuItem key={c.id} onClick={() => from.show(c.id)} {...(c.id === conversation && conversation !== today ? { 'aria-current': 'true' } : {})}>
                    <span className="truncate">{c.title}</span>
                  </MenuItem>
                ))}
              </MenuGroup>
            </>
          ) : null}
          {inPane ? null : (
            <>
              <MenuSeparator />
              <MenuItem onClick={() => goFull(null, from)}>All conversations</MenuItem>
            </>
          )}
        </MenuPopup>
      </Menu>
      {/* A pane is the app's own panel: the app opens and closes it, and it has no page to fill. */}
      {inPane ? null : (
      <span className="sdock-acts">
        <button type="button" className="ib" aria-label="Full screen" title="Full screen" onClick={() => goFull(conversation ?? today ?? null, from)}>
          <Icon name="expand" size={15} />
        </button>
        <button type="button" className="ib" aria-label="Close Sprout" title="Close  Esc" onClick={onClose}>
          <Icon name="close" size={15} />
        </button>
      </span>
      )}
    </header>
  );
}

/** The page beside the dock: where it is, its title, and what it declares to Sprout. */
export interface PageAt {
  readonly href: string;
  readonly title: string;
  readonly decl: PageDecl;
}

/** Sprout's acts on the page as its calls arrive: never one made before the dock showed it, and each once. */
function usePageActs(conversation: Conversation | undefined, page: { readonly current: PageAt | undefined }): void {
  const since = useRef(new Date().toISOString());
  const ran = useRef(new Set<string>());
  useEffect(() => {
    for (const e of conversation?.entries ?? []) {
      if (e.kind !== 'tool' || e.name !== SHOW_TOOLS.act || e.at < since.current || ran.current.has(e.id)) continue;
      ran.current.add(e.id);
      if (page.current) runAct(e.input, page.current.decl, navigate);
    }
  }, [conversation, page]);
}

/** The words handed over from the page go into the shown conversation's draft, after what is there. */
function useHandOver(from: DockStore, draftKey: string, open: boolean): void {
  useEffect(() => {
    if (!open) return;
    const take = (): void => {
      const words = from.takeHanded();
      if (!words.length) return;
      const was = composerDrafts.read(draftKey).prompt;
      composerDrafts.setPrompt(draftKey, `${was.trimEnd()}${was.trim() ? ' ' : ''}${words.join(' ')} `);
    };
    take();
    return from.subscribe(take);
  }, [from, draftKey, open]);
}

/**
 * The dock: the chat, embedded, under its own short header. Each message
 * carries the page it was written on, what that page declares, and the
 * words selected on it, so Sprout knows where the person is; Sprout's acts
 * on the page run here as they arrive. In a pane inside an Office app
 * (VAN-5030), the app opens and closes it, so it has no close, no full
 * screen, and no way to the hub's pages.
 */
export function SproutDock({ configured, page, from = dock, inPane = false }: { readonly configured: boolean; readonly page: PageAt | undefined; readonly from?: DockStore; readonly inPane?: boolean }) {
  const state = useDock(from);
  const { conversations } = useConversationList();
  const forToday = state.conversation === null;
  const today = useMemo(() => todayOf(conversations, dayOf())?.id, [conversations]);
  // Today's until the person picks another; a new one-off is none.
  const shown = forToday ? (today ?? null) : state.conversation === NEW_CHAT ? null : state.conversation;
  const held = useConversation(shown, conversations.find((c) => c.id === shown));
  const conversation = held?.conversation;
  const title = forToday && !conversation ? TODAY_TITLE : conversation?.title || NEW_TITLE;
  const face = faceOf(conversation?.state, state.open, false);
  const at = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(null);
  const pageNow = useRef(page);
  pageNow.current = page;
  const readPage = useCallback((): PageRef | undefined => (pageNow.current ? pageRefOf(pageNow.current.href, pageNow.current.title, pageNow.current.decl, takeSelection()) : undefined), []);
  usePageActs(conversation, pageNow);
  useHandOver(from, shown ?? '', state.open);
  useEffect(() => (state.open ? watchSelection() : undefined), [state.open]);
  useEffect(() => leavePage, [page?.href]);

  // Opening moves the reader's keys into the dock; closing gives them back where they were.
  useEffect(() => {
    if (state.open) {
      opener.current = document.activeElement;
      const box = at.current?.querySelector<HTMLElement>('[contenteditable=true],textarea');
      box?.focus();
    } else if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
  }, [state.open]);

  if (!state.open) return null;
  return (
    <aside ref={at} className="sdock" aria-label="Sprout" data-face={face} onKeyDown={(e) => {
      if (!inPane && e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open],[role=menu]')) from.close();
    }}>
      <DockHeader conversation={forToday ? null : shown} today={today} title={title} face={face} onClose={() => from.close()} from={from} inPane={inPane} />
      <div className="sdock-chat">
        <ToastProvider>
          <ChatView conversationId={shown} configured={configured} embedded page={readPage} today={forToday} onOpen={(made) => (forToday ? undefined : from.show(made.id))} onNew={() => from.show(NEW_CHAT)} onFork={(made) => from.show(made.id)} addressOf={addressOf} />
        </ToastProvider>
      </div>
    </aside>
  );
}

/**
 * The pill at the foot of the content: Sprout's mark and the thing the
 * reader is on. It opens the dock. While the dock is shut and Sprout works,
 * its face says so.
 */
export function SproutPill({ thing, from = dock }: { readonly thing: string | undefined; readonly from?: DockStore }) {
  const state = useDock(from);
  const { conversations } = useConversationList();
  const today = useMemo(() => todayOf(conversations, dayOf())?.id, [conversations]);
  const held = useConversation(state.open ? null : state.conversation === null ? (today ?? null) : state.conversation === NEW_CHAT ? null : state.conversation);
  if (state.open) return null;
  const face = faceOf(held?.conversation.state, false, false);
  const says = thing ? `Ask Sprout about ${thing}` : 'Ask Sprout';
  return (
    <button type="button" className="spill" aria-label={face === 'resting' ? says : `${says}. ${FACE_SAYS[face]}`} title={says} onClick={() => from.open()}>
      <SproutFace state={face} size={18} />
      <span className="spill-t">
        Ask Sprout{thing ? <> about <b dir="auto">{thing}</b></> : null}
      </span>
    </button>
  );
}
