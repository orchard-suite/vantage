/**
 * The chat page as its tests mount it: a stand-in hub that records each
 * call, a stream of made-up events, and stores of its own.
 */
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  ConversationSummary,
  PageRef,
  Send,
  SproutAttachment,
  SproutHosts,
  SproutModels,
  SproutPersonas,
  SproutPlace,
} from "../../../../hub/src/sprout/contract.ts";
import type { StartPicks } from "../../../../hub/src/sprout/abilities.ts";
import { fakeConversations } from "../testing/stream.ts";
import { createDraftStore } from "../composer/draft-store.ts";
import { createFreshSessionArms } from "../composer/fresh-session.ts";
import { createAttachmentStore } from "../composer/attachment-store.ts";
import type { ChatShortcutCommands } from "../keys/use-chat-shortcuts.ts";
import { ToastProvider } from "../ui/toast.tsx";
import { LIST_KEY } from "../list/use-list.ts";
import type { SideChat } from "../panel/side-chat.ts";
import { ChatView } from "./chat-view.tsx";
import type { ChatApi } from "./chat-api.ts";
import type { PagePrefs } from "../../../../hub/src/prefs/model.ts";
import { FRAME_KEY, adopt, type FrameModel } from "../../lib/frame.ts";
import { testFrame } from "../../testing/frame.tsx";

export const summary = (
  over: Partial<ConversationSummary> = {},
): ConversationSummary => ({
  id: "c1",
  title: "",
  state: "done",
  model: "harbor-large",
  host: "sandbox",
  createdAt: "2026-01-05T09:00:00.000Z",
  updatedAt: "2026-01-05T09:00:00.000Z",
  seq: 0,
  ...over,
});

export interface Hub extends ChatApi {
  readonly calls: string[];
  /** The zone each message was sent with. */
  readonly zones: (string | undefined)[];
  /** The page each message was written on. */
  readonly pages: (PageRef | undefined)[];
  /** Set to refuse the next send with these words. */
  refuse: string | null;
  /** Holds every send until released. */
  hold: (() => void) | null;
}

export function hub(): Hub {
  const calls: string[] = [];
  const zones: (string | undefined)[] = [];
  const pages: (PageRef | undefined)[] = [];
  let made = 0;
  const h: Hub = {
    calls,
    zones,
    pages,
    refuse: null,
    hold: null,
    start: async (picks: StartPicks = {}, place?: SproutPlace, _about?: string, space?: string) => {
      calls.push(["start", picks.model, picks.effort, picks.persona && `as ${picks.persona}`, place?.host && `on ${place.host}${place.template ? `/${place.template}` : ''}`, space && `in ${space}`].filter(Boolean).join(" "));
      // The hub answers the conversation as it began: on the picks its place took.
      return summary({ id: `c${++made}`, ...(picks.model ? { model: picks.model } : {}), ...(picks.effort ? { effort: picks.effort } : {}), ...(picks.persona ? { persona: picks.persona } : {}), ...(place?.host ? { host: place.host } : {}) });
    },
    today: async (picks: StartPicks = {}) => {
      calls.push(["today", picks.model, picks.effort, picks.persona && `as ${picks.persona}`].filter(Boolean).join(" "));
      return summary({ id: `c${++made}`, title: "Chief of staff, Monday, January 5", day: "2026-01-05" });
    },
    send: async (id: string, what: Send) => {
      calls.push(
        `${what.type} ${id}${what.type === "rewind" ? ` ${what.message}` : ""}${what.type === "send" ? ` ${what.text}${what.now ? " now" : ""}${what.fresh ? " fresh" : ""}${what.attachments?.length ? ` +${what.attachments.map((a) => a.name).join(",")}` : ""}` : what.type === "effort" ? ` ${what.effort}` : what.type === "rate" ? ` ${what.turn} ${what.rating}` : what.type === "resume.drop" || (what.type === "resume" && what.turn) ? ` ${what.turn}` : what.type === "resume.later" ? ` ${what.turn} ${what.on}` : ""}`,
      );
      if (what.type === "send") {
        zones.push(what.zone);
        pages.push(what.page);
      }
      if (h.hold === null && h.refuse === null) return { id: "m1" };
      await new Promise<void>((release) => (h.hold = release));
      if (h.refuse !== null) throw new Error(h.refuse);
      return { id: "m1" };
    },
    attach: async (id: string, file: File) => {
      calls.push(`attach ${id} ${file.name}`);
      return {
        id: `${"a".repeat(64)}.png`,
        name: file.name,
        mimeType: file.type,
        size: file.size,
      };
    },
    file: async (id: string, attachment: SproutAttachment) => {
      calls.push(`file ${id} ${attachment.name}`);
      return new File(["# Orders"], attachment.name, {
        type: attachment.mimeType,
      });
    },
    fork: async (id: string, turn: string) => {
      calls.push(`fork ${id} ${turn}`);
      if (h.hold !== null)
        await new Promise<void>((release) => (h.hold = release));
      return summary({ id: `c${++made}`, title: "The shop fork" });
    },
    secret: async (id: string, ask: string, value: string) =>
      void calls.push(`secret ${id} ${ask} ${value.length}`),
    rename: async (id: string, title: string) =>
      void calls.push(`rename ${id} ${title}`),
    snooze: async (id: string, until: string) =>
      void calls.push(`snooze ${id} ${until}`),
    offerFacts: async () => ({ makers: [{ name: "deck-builder", title: "Build a deck" }], usd: 20, runs: { at: 1, of: 3 }, places: [{ id: "shop/work", name: "Shop, in Work" }], place: "shop/work" }),
    remove: async (id: string) => void calls.push(`remove ${id}`),
  };
  return h;
}

/** A hub that has not answered which models it offers. */
const unread = (): Promise<SproutModels> => new Promise(() => undefined);

export function mount(
  over: {
    id?: string | null;
    summary?: ConversationSummary;
    configured?: boolean;
    models?: SproutModels;
    personas?: SproutPersonas;
    hosts?: SproutHosts;
    commands?: ChatShortcutCommands;
    addressOf?: (id: string) => string;
    sideChat?: SideChat;
    embedded?: boolean;
    page?: PageRef;
    today?: boolean;
  } = {},
) {
  const f = fakeConversations();
  const h = hub();
  const moves: string[] = [];
  const drafts = createDraftStore();
  const freshArms = createFreshSessionArms();
  const files = createAttachmentStore();
  const models = over.models;
  let id = over.id ?? null;
  // The app's root gives the chat a query client; the details card reads the list from it.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  // The app draws the chat inside its frame, which holds the reader's preferences.
  client.setQueryData(FRAME_KEY, adopt(testFrame()));
  client.setQueryData(LIST_KEY, {
    configured: true,
    conversations: over.summary ? [over.summary] : [],
  });
  const draw = () => (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ChatView
          conversationId={id}
          summary={over.summary}
          configured={over.configured ?? true}
          onOpen={(made) => {
            moves.push(`open ${made.id}`);
            id = made.id;
            view.rerender(draw());
          }}
          onNew={() => {
            moves.push("new");
            id = null;
            view.rerender(draw());
          }}
          onFork={(made) => {
            moves.push(`fork ${made.id}`);
            id = made.id;
            view.rerender(draw());
          }}
          api={h}
          from={f.conversations}
          drafts={drafts}
          files={files}
          freshArms={freshArms}
          readModels={models ? async () => models : unread}
          readPersonas={over.personas ? async () => over.personas! : () => new Promise(() => undefined)}
          readHosts={over.hosts ? async () => over.hosts! : () => new Promise(() => undefined)}
          {...(over.commands ? { commands: over.commands } : {})}
          {...(over.addressOf ? { addressOf: over.addressOf } : {})}
          {...(over.sideChat ? { sideChat: over.sideChat } : {})}
          {...(over.embedded ? { embedded: true } : {})}
          {...(over.today ? { today: true } : {})}
          {...(over.page ? { page: () => over.page } : {})}
        />
      </ToastProvider>
    </QueryClientProvider>
  );
  const view = render(draw());
  return {
    f,
    h,
    /** The reader's preferences change, as after a pick on their settings page. */
    prefer: (prefs: Partial<PagePrefs>) => {
      const frame = client.getQueryData<FrameModel>(FRAME_KEY)!;
      client.setQueryData(FRAME_KEY, { ...frame, shell: { ...frame.shell, prefs: { ...frame.shell.prefs, ...prefs } } });
    },
    drafts,
    files,
    moves,
    unmount: () => view.unmount(),
    show: (next: string | null) => {
      id = next;
      view.rerender(draw());
    },
  };
}
