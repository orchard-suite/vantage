/**
 * Sprout where a person meets it on every page (VAN-5042 points 1 to 3):
 * the dock, a panel at the side of the page, and Sprout's place in the rail
 * and the phone's bar, which opens it (VAN-5044 point 6: nothing floats over
 * the content). The frame mounts both once, so the dock keeps
 * its conversation, its draft, and a turn at work as the person moves
 * between pages. The dock shows any conversation, and goes full screen to
 * Sprout's own page and back with nothing lost: the draft and the stream
 * live in the chat's stores, not in the dock. The dock opens on the person's
 * conversation for today, where Sprout is their chief of staff; its first
 * message of the day makes it (VAN-5042 point 5). Sprout never speaks first: the
 * dock waits for a person to open it. On a phone the dock is
 * a sheet over the page, above the tab bar (look-dock.ts).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ConversationSummary, PageRef } from '../../../hub/src/sprout/contract.ts';
import { SHOW_TOOLS, SPROUT_API, SPROUT_PAGE } from '../../../hub/src/sprout/contract.ts';
import { composerDrafts } from '../chat/composer/draft-store.ts';
import type { Conversation } from '../chat/state/conversation.ts';
import { addressOf } from '../chat/list/conversation-list.tsx';
import { useConversationList } from '../chat/list/use-list.ts';
import { useVisitTracking } from '../chat/list/use-list-clock.ts';
import { useConversation } from '../chat/state/store.ts';
import { ChatView } from '../chat/thread/chat-view.tsx';
import type { NewChatOffer } from '../chat/thread/new-chat-headline.tsx';
import { useEdgeWidth, type EdgeWidthSpec } from '../chat/panel/use-panel-width.ts';
import { ToastProvider } from '../chat/ui/toast.tsx';
import { Icon } from '../kit/icon.tsx';
import { get } from '../lib/api.ts';
import { here, navigate, useHere } from '../lib/router.ts';
import { dayOf } from '../../../hub/src/day.ts';
import { todayOf } from '../chat/list/sections.ts';
import { reasonIn } from './chief-news.tsx';
import { DockHeader } from './dock-header.tsx';
import { useChiefNews } from './use-chief-news.ts';
import { dock, NEW_CHAT, useDock, useHandIn, type DockStore } from './dock-store.ts';
import { leavePage, pageRefOf, runAct, takeSelection, watchSelection } from './page-acts.ts';
import type { GoPoints } from '../../../hub/src/go/acts.ts';
import type { PageDecl } from './page-sprout.ts';
import { aboutPage, dockedAs, TODAY_PAGE } from './sprout-address.ts';
import { aboutOf, useThingChat, type ThingChat } from './thing-chat.ts';
import { FACE_SAYS, faceOf, SproutFace } from './sprout-face.tsx';
import { NotSent } from './comments/not-sent.tsx';

/**
 * The dock's width on a wide screen: 400px at its narrowest, wider by a drag
 * on its left edge, as wide as leaves the page beside it room. The browser
 * keeps the width the person chose. A narrower dock is a closed one.
 */
const DOCK_MIN_WIDTH = 400;
/** The narrowest the page beside the dock gets while the dock widens. */
const DOCK_PAGE_MIN_WIDTH = 560;
const DOCK_WIDTH: EdgeWidthSpec = {
  key: 'sprout.dock-width',
  min: DOCK_MIN_WIDTH,
  initial: DOCK_MIN_WIDTH,
  // The dock runs to the frame's right edge, so the cap is the room between the page's left edge and there.
  maxOf: (_viewport, page) => {
    const frame = page?.parentElement;
    return page && frame ? Math.floor(frame.getBoundingClientRect().right - page.getBoundingClientRect().left) - DOCK_PAGE_MIN_WIDTH : Infinity;
  },
};

/**
 * The dock's frame: its width and the grip on its left edge. The chat is
 * its children, so a drag draws the frame again and never the chat.
 */
function DockFrame({ at, face, resizable, onKeyDown, children }: { readonly at: RefObject<HTMLElement | null>; readonly face: string; readonly resizable: boolean; readonly onKeyDown: (e: KeyboardEvent<HTMLElement>) => void; readonly children: ReactNode }) {
  const size = useEdgeWidth(DOCK_WIDTH);
  const { rowRef } = size;
  const ref = useCallback(
    (el: HTMLElement | null) => {
      at.current = el;
      // The cap is measured from the page column the dock sits beside.
      rowRef(el?.parentElement?.querySelector<HTMLElement>(':scope > .main') ?? null);
    },
    [at, rowRef],
  );
  return (
    <aside ref={ref} className="sdock" aria-label="Sprout" data-face={face} onKeyDown={onKeyDown} style={resizable ? ({ '--dock-w': `${size.width}px` } as CSSProperties) : undefined}>
      {resizable ? <div role="separator" aria-orientation="vertical" aria-label="Resize Sprout" aria-valuenow={size.width} aria-valuemin={DOCK_MIN_WIDTH} className="sdock-grip" {...size.handle} /> : null}
      {children}
    </aside>
  );
}

/** The id of the conversation the dock names, once it has one; none for today's, which the list finds. */
const idOf = (conversation: string | null): string | null => (conversation === NEW_CHAT || aboutOf(conversation) !== undefined ? null : conversation);

/** Goes full screen: Sprout's page, on the conversation the dock shows. The dock steps aside so one chat holds it. */
export function goFull(conversation: string | null, today: string | undefined, from: DockStore = dock): void {
  from.full(conversation, here());
  navigate(fullAddress(conversation, today));
}

/** The full-screen address of a conversation as the dock names it. */
function fullAddress(conversation: string | null, today: string | undefined): string {
  const id = conversation ?? today;
  const about = aboutOf(conversation);
  return about !== undefined ? aboutPage(about) : id === undefined ? TODAY_PAGE : id === NEW_CHAT ? SPROUT_PAGE : addressOf(id);
}

/**
 * The full-screen view stands in for the dock, which is not drawn there: a
 * press that opens a conversation shows it here, and words handed to one go
 * into its draft. `on` is false once the person is on their way to another page.
 */
export function useStandsForDock({ on, docked, shown, thing, from = dock }: { readonly on: boolean; readonly docked: string | null; readonly shown: string | null; readonly thing: ThingChat | undefined; readonly from?: DockStore }): void {
  const { conversations, loading } = useConversationList();
  const today = useMemo(() => todayOf(conversations, dayOf())?.id, [conversations]);
  useLayoutEffect(() => (on ? from.takeFull({ shows: docked, show: (conversation) => navigate(fullAddress(conversation, today)) }) : undefined), [on, from, docked, today]);
  useEffect(() => {
    if (!thing?.conversation && !thing?.none) return;
    const kept = thing.conversation?.id;
    const to = from.found(thing.address, kept);
    navigate(fullAddress(to === undefined ? (kept ?? NEW_CHAT) : to, today), { replace: true });
  }, [from, thing?.address, thing?.conversation?.id, thing?.none]);
  const unsure = (docked === null && loading) || thing?.loading || thing?.conversation !== undefined || thing?.none;
  useHandOver(from, docked, unsure ? undefined : (shown ?? (thing ? docked! : '')), on);
}

/** Back from full screen: the dock opens on the conversation shown, over the page it left, or Today. */
export function goDocked(conversation: string | null, from: DockStore = dock): void {
  const back = from.get().back;
  from.dockOn(conversation);
  navigate(back && !back.startsWith(SPROUT_PAGE) ? back : '/');
}

/** Opens a thing beside the conversation: the page moves to it, and the conversation goes on in the dock (VAN-5042 point 11). */
export function openDocked(conversation: string | null, href: string, from: DockStore = dock): void {
  from.dockOn(conversation);
  navigate(href);
}

/** The conversation the full-screen view shows, as the dock names it. */
export function useFullConversation(): string | null {
  const at = useHere();
  const { conversations } = useConversationList();
  return useMemo(() => dockedAs(at, todayOf(conversations, dayOf())?.id), [at, conversations]);
}

/** The full-screen view's way back to the dock. */
export function DockButton() {
  const conversation = useFullConversation();
  return (
    <button type="button" className="ib" aria-label="Back to the dock" title="Back to the dock" onClick={() => goDocked(conversation)}>
      <Icon name="shrink" size={15} />
    </button>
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

/**
 * The words handed over from the page go into the shown conversation's
 * draft, after what is there. They wait while the dock cannot yet tell which
 * conversation it shows, and while it moves to the one they are for, so they
 * never land in another one's draft. `drawn`: the conversation on screen, as the dock names it.
 */
function useHandOver(from: DockStore, drawn: string | null, draftKey: string | undefined, open: boolean): void {
  useEffect(() => {
    if (!open || draftKey === undefined) return;
    const take = (): void => {
      if (from.get().conversation !== drawn) return;
      const words = from.takeHanded();
      if (!words.length) return;
      const was = composerDrafts.read(draftKey).prompt;
      composerDrafts.setPrompt(draftKey, `${was.trimEnd()}${was.trim() ? ' ' : ''}${words.join(' ')} `);
    };
    take();
    return from.subscribe(take);
  }, [from, drawn, draftKey, open]);
}

/**
 * The dock: the chat, embedded, under its own short header. Each message
 * carries the page it was written on, what that page declares, and the
 * words selected on it, so Sprout knows where the person is; Sprout's acts
 * on the page run here as they arrive. In a pane inside an Office app
 * (VAN-5030), the app opens and closes it, so it has no close, no full
 * screen, and no way to the hub's pages.
 */
/** What the hub says of the conversation shown: from the reader's list, else read on its own, as for a run of another person's they joined from its item. */
function useSummary(id: string | null, listed: readonly ConversationSummary[]): ConversationSummary | undefined {
  const mine = id === null ? undefined : listed.find((c) => c.id === id);
  const read = useQuery({ queryKey: ['sprout-summary', id], queryFn: ({ signal }) => get<ConversationSummary>(`${SPROUT_API}/${encodeURIComponent(id!)}`, signal), enabled: id !== null && mine === undefined, staleTime: Infinity });
  return mine ?? read.data;
}

export function SproutDock({ configured, page, space, from = dock, inPane = false, pointsNow, starters }: { readonly configured: boolean; readonly page: PageAt | undefined; readonly space?: string | undefined; readonly from?: DockStore; readonly inPane?: boolean; readonly pointsNow?: ((conversation: string | null) => GoPoints | undefined) | undefined; readonly starters?: NewChatOffer }) {
  const state = useDock(from);
  const handIn = useHandIn(from);
  const { conversations, loading } = useConversationList();
  const forToday = state.conversation === null;
  const chief = useMemo(() => todayOf(conversations, dayOf()), [conversations]);
  const today = chief?.id;
  // Today's until the person picks another; a new one-off, or a thing's before its first message, is none.
  const thing = useThingChat(state.open ? aboutOf(state.conversation) : undefined);
  useEffect(() => {
    if (thing?.conversation || thing?.none) from.found(thing.address, thing.conversation?.id);
  }, [from, thing?.address, thing?.conversation?.id, thing?.none]);
  const shown = forToday ? (today ?? null) : idOf(state.conversation);
  const summary = useSummary(shown, conversations);
  const held = useConversation(shown, summary);
  const conversation = held?.conversation;
  const face = faceOf(conversation?.state, state.open, false);
  const at = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(null);
  const pageNow = useRef(page);
  pageNow.current = page;
  const readPage = useCallback((): PageRef | undefined => (pageNow.current ? pageRefOf(pageNow.current.href, pageNow.current.title, pageNow.current.decl, takeSelection()) : undefined), []);
  usePageActs(conversation, pageNow);
  // A conversation read in the dock is seen, as one read on Sprout's page is.
  useVisitTracking(state.open ? conversations.find((c) => c.id === shown) : undefined);
  // Today's conversation is unknown until the list is read, and a thing's until the hub answers.
  const unsure = (forToday && loading) || thing?.loading || thing?.conversation !== undefined || thing?.none;
  useHandOver(from, state.conversation, unsure ? undefined : (shown ?? (thing ? state.conversation! : '')), state.open);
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
    <DockFrame at={at} face={face} resizable={!inPane} onKeyDown={(e) => {
      if (!inPane && e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open],[role=menu]')) from.close();
    }}>
      <DockHeader shown={shown} forToday={forToday} chief={chief} title={conversation?.title || summary?.title || thing?.title} face={face} beside={space} onClose={() => from.close()} onFull={(id) => goFull(id, today, from)} from={from} inPane={inPane} />
      {inPane ? null : <NotSent />}
      <div className="sdock-chat">
        <ToastProvider active={shown}>
          <ChatView conversationId={shown} summary={summary} configured={configured} embedded page={readPage} pointsNow={pointsNow} starters={starters} today={forToday} about={thing} handIn={handIn && (handIn.to === 'today' ? forToday && !(handIn.agreed && loading) : state.conversation === NEW_CHAT) ? handIn : undefined} onHandedIn={(id) => from.answered(id)} onOpen={(made) => (forToday ? undefined : from.show(made.id))} onNew={() => from.show(NEW_CHAT)} onFork={(made) => from.show(made.id)} addressOf={addressOf} />
        </ToastProvider>
      </div>
    </DockFrame>
  );
}

/** Two taps of a finger closer than this are one double tap: a touch browser may report each as a first click. */
const DOUBLE_TAP_MS = 400;

/**
 * Sprout's place in the rail (`rail`) and on the phone's bar (`tab`). A
 * click opens and shuts the dock, and from full screen comes back to it. A
 * double-click goes full screen, and from full screen hides Sprout. The
 * first click of a double acts at once, so no single click ever waits; the
 * second finishes from where Sprout was before the first. It is one button
 * in every state, so the browser counts both clicks on the same thing.
 * While the dock is shut and Sprout works, its face says so, and a dot says
 * the chief of staff has news the person has not read.
 */
export function SproutButton({ form, at, from = dock }: { readonly form: 'rail' | 'tab'; readonly at: boolean; readonly from?: DockStore }) {
  const state = useDock(from);
  const { conversations } = useConversationList();
  const chief = useMemo(() => todayOf(conversations, dayOf()), [conversations]);
  const today = chief?.id;
  const news = useChiefNews(chief);
  const held = useConversation(state.open || at ? null : state.conversation === null ? (today ?? null) : idOf(state.conversation));
  const full = useFullConversation();
  /** Whether Sprout was full screen when the first click landed. */
  const wasFull = useRef(at);
  /** The last single tap of a finger, on the page's clock; none for a mouse, whose clicks the browser counts. */
  const tapped = useRef<number | null>(null);
  const touch = useRef(false);
  const press = (e: MouseEvent): void => {
    if (e.detail > 2) return;
    const second = e.detail === 2 || (touch.current && tapped.current !== null && e.timeStamp - tapped.current < DOUBLE_TAP_MS);
    tapped.current = touch.current && !second ? e.timeStamp : null;
    if (second) {
      if (wasFull.current) from.close();
      else goFull(from.get().conversation, today, from);
      return;
    }
    wasFull.current = at;
    if (at) goDocked(full, from);
    else from.toggle();
  };
  const face = state.open || at ? 'resting' : faceOf(held?.conversation.state, false, false);
  // The Inbox counts what waits; here a dot says the chief of staff has news not yet read.
  const dot = !state.open && !at && reasonIn(news, chief?.visitedAt).fresh ? <i className="chief-new" aria-hidden /> : null;
  const inner =
    form === 'rail' ? (
      <>
        <span className="ri">
          <SproutFace state={face} size={19} />
          {dot}
        </span>
        <span className="lbl">Sprout</span>
      </>
    ) : (
      <>
        <span className="tab-face">
          <SproutFace state={face} size={20} />
          {dot}
        </span>
        <span>Sprout</span>
      </>
    );
  const cls = form === 'rail' ? 'rb' : undefined;
  const title = at ? 'Back to the side panel. Double-click to hide Sprout' : `${state.open ? 'Close Sprout' : 'Open Sprout beside this page'}. Double-click for full screen`;
  return (
    <button type="button" className={cls} data-rail="sprout" {...(at ? { 'aria-current': 'page' as const } : { 'aria-pressed': state.open })} aria-label={`Sprout${face === 'resting' ? '' : `. ${FACE_SAYS[face]}`}${dot ? '. Your chief of staff has news' : ''}`} title={title} onPointerDown={(e) => { touch.current = e.pointerType === 'touch'; }} onKeyDown={() => { touch.current = false; }} onClick={press}>
      {inner}
    </button>
  );
}
