/**
 * The hub's pages as one app (VAN-5026): the frame stays mounted, and the
 * page under it is drawn from the model its address answers. Moving to
 * another page asks the hub for that model; the page shown stays until it
 * comes. An address the app cannot draw opens in full, and so does a page
 * another hub release answered that is not drawn yet, since this app's code
 * may not know its model. A page already drawn is never reloaded under the
 * reader: a newer release waits for their next move, or their own reload.
 * The reader's own stream reads the page and the frame again when
 * something of theirs moves.
 */
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Crumb, PageModel } from '../../hub/src/web/app-page.ts';
import { createSpaces } from '../../hub/src/web/create-model.ts';
import { errorWords, signInUrl } from '../../hub/src/web/page-error-words.ts';
import { pageKey, pageOf, readPage, send, type Fetched } from './lib/api.ts';
import { refreshFrame, useFrame, type FrameModel } from './lib/frame.ts';
import { useNamedCrumb } from './lib/late-crumb.ts';
import { namedByPlace } from './lib/one-person.ts';
import { reloadPage } from './lib/page-reload.ts';
import { navigate, settle, takeAsk, useHere } from './lib/router.ts';
import { pageFailed, pageRefused, pageShown } from './lib/telemetry.ts';
import { Rail, TabBar, atSprout, railOf, wearTheme } from './frame/rail.tsx';
import { SproutButton, SproutDock, type PageAt } from './frame/dock.tsx';
import { HubPulse } from './frame/hub-pulse.tsx';
import { GuideButton, GuideDock } from './frame/guide-dock.tsx';
import { useGuideOpen } from './frame/guide-store.ts';
import { dock, NEW_CHAT, useDock } from './frame/dock-store.ts';
import { SpacesPanel } from './frame/spaces.tsx';
import { TopBar, ViewingBanner, crumbsOf, overOf } from './frame/topbar.tsx';
import { ReleaseNotice } from './frame/release-notice.tsx';
import { Palette, type PaletteAct } from './frame/palette.tsx';
import { useRecent } from './frame/recent.tsx';
import { Create, type CreateAs, type CreateOpen } from './frame/create.tsx';
import { PinDialog, type PinWhat } from './widgets/pin.tsx';
import { HoverCards } from './kit/hover-card.tsx';
import { FileLinkCards } from './frame/file-link-cards.tsx';
import { BadgeDefs } from './kit/badge.tsx';
import { BadgeNewsCard } from './frame/badge-news.tsx';
import { BadgeCards } from './frame/badge-cards.tsx';
import { FaceCards } from './frame/face-cards.tsx';
import { PageView, viewKey } from './views/index.tsx';
import { declare } from './frame/page-sprout.ts';
import { PromptRuns, promptMode } from './frame/prompt-run.tsx';
import { PromptsContext } from './frame/prompts-context.ts';
import { PageCite, usePageQuoteReveal } from './frame/page-cite.tsx';
import { SharedHere, sharedOn } from './frame/comments/shared.ts';
import { SharedMarks } from './frame/comments/shared-marks.tsx';
import { bare as commentPageOf, useCommentLayer } from './frame/comments/model.ts';
import { CommentMarks, usePlaced } from './frame/comments/marks.tsx';
import { CommentsButton } from './frame/comments/tray.tsx';
import { LeaveAsk } from './frame/comments/leave.tsx';
import { SettingsShell } from './kit/settings.tsx';
import { ActsContext, Toast, useToast, type Acts } from './lib/acts.tsx';
import type { ItemCall } from './frame/palette-item.ts';
import { SURFACE_LAUNCHER_KEYS_ATTRIBUTE } from './chat/composer/focus-redirect.ts';
import { SPROUT_PAGE } from '../../hub/src/sprout/contract.ts';
import { isKeyCommand } from './chat/keys/keys.ts';
import { SpacePicker } from './chat/start/space-picker.tsx';
import { LIST_KEY } from './chat/list/use-list.ts';
import type { ConversationList } from './chat/state/api.ts';
import { spaceOfChat, useNewChat } from './chat/start/use-new-chat.ts';
import { hearPerson } from './lib/person-stream.ts';
import { useAtDesk } from './lib/on-page.ts';
import { useScroll } from './lib/use-scroll.ts';
import { SeenContext, useShown } from './lib/seen.ts';

/** How long the app waits after a word on the reader's stream before it reads again, so a burst reads once. */
const SETTLE_MS = 300;
/** Wider than this, the Spaces panel sits beside the page and is remembered; narrower, it is a sheet over it. */
const WIDE = 1100;


/** Whether a key press belongs to a field the reader is typing in. */
const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** The shell's attributes for the look preferences away from their defaults, which the hub's styles read; times read the reader's form in kit/time.tsx. */
export function prefAttrs(frame: FrameModel): Record<string, string> {
  const p = frame.shell.prefs;
  const out: Record<string, string> = {};
  if (p['look.density'] === 'compact') out['data-density'] = 'compact';
  if (p['look.read'] !== 'comfortable') out['data-read'] = p['look.read'];
  if (!p['keys.hints']) out['data-keys'] = 'off';
  return out;
}

/**
 * A page that cannot be shown, in the frame: the hub's words for its status. A page that failed while it drew offers
 * to draw it again; going to the Desk from the Desk draws it again too, since the address does not change.
 */
function Refusal({ status, message, again }: { readonly status: number; readonly message?: string | undefined; readonly again?: () => void }) {
  const w = errorWords(status);
  return (
    <div className="empty-state">
      <div>
        <div className="title">{w.title}</div>
        <p>{message ? `${message.charAt(0).toUpperCase()}${message.slice(1)}.` : w.text}</p>
      </div>
      <div className="empty-acts">
        {again ? (
          <button type="button" className="btn primary" onClick={again}>
            Try again
          </button>
        ) : null}
        <a
          className="btn"
          href="/"
          onClick={(e) => {
            if (!again || location.pathname !== '/' || location.search) return;
            e.preventDefault();
            again();
          }}
        >
          Go to your Inbox
        </a>
      </div>
    </div>
  );
}

/** Catches a page that throws while it draws, reports it, and keeps the frame; a new address draws afresh by its key. */
class PageBoundary extends Component<{ readonly kind: string; readonly children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(error: Error): void {
    pageFailed(error, this.props.kind);
  }
  override render(): ReactNode {
    return this.state.failed ? <Refusal status={500} again={() => this.setState({ failed: false })} /> : this.props.children;
  }
}

/**
 * The page at the address, its model read from the hub; while the next one
 * loads, the one shown stays. `settled` is the answer for this address
 * itself, never the page kept from the last one. `loading` is only the wait
 * for a page not yet drawn: a live refresh of the page shown is no load.
 */
function usePage(href: string): { readonly fetched: Fetched | undefined; readonly settled: Fetched | undefined; readonly loading: boolean } {
  const client = useQueryClient();
  const q = useQuery({ queryKey: pageKey(href), queryFn: ({ signal }) => readPage(href, client.getQueryData<Fetched>(pageKey(href)), signal), placeholderData: keepPreviousData, staleTime: 30_000, retry: false });
  return { fetched: q.data, settled: q.isPlaceholderData ? undefined : q.data, loading: q.isPlaceholderData || q.isPending };
}

/** Listens on the reader's own stream and reads the page and the frame again a moment after a word. */
function useLive(): void {
  const client = useQueryClient();
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const stop = hearPerson('items', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        void reloadPage(client);
        void refreshFrame(client);
      }, SETTLE_MS);
    });
    return () => {
      clearTimeout(t);
      stop();
    };
  }, [client]);
}

export function App() {
  const frame = useFrame();
  const client = useQueryClient();
  const bar = useHere();
  const href = pageOf(bar);
  const { fetched, settled, loading } = usePage(href);
  const first = useRef(true);
  /** The page last reported, so a live refresh of the same page is no route change. */
  const reported = useRef<string | null>(null);
  /** When the reader asked for the page at this address. */
  const asked = useRef(performance.now());
  const [wide, setWide] = useState(() => innerWidth > WIDE);
  const [panelOpen, setPanelOpen] = useState(frame.shell.prefs['spaces.open']);
  const [panelOver, setPanelOver] = useState(false);
  const [palette, setPalette] = useState<string | null>(null);
  const [create, setCreate] = useState<CreateOpen | null>(null);
  const [pin, setPin] = useState<PinWhat | null>(null);
  /** The last page in the app itself the reader saw: what a page over the app goes back to. */
  const [beneath, setBeneath] = useState<Crumb | undefined>(undefined);
  useLive();

  useEffect(() => {
    asked.current = performance.now();
  }, [href]);

  // What the address came to: another address the hub sent it on to, one the app cannot draw, a sign-in, or a refusal.
  useEffect(() => {
    if (!settled) return;
    if (settled.kind === 'elsewhere' || settled.kind === 'release') location.assign(settled.href);
    else if (settled.kind === 'error' && settled.status === 401) location.assign(signInUrl(bar));
    else if (settled.kind === 'error') pageRefused(settled.status);
    else if (settled.kind === 'page' && settled.href !== href) {
      client.setQueryData(pageKey(settled.href), settled);
      settle(settled.href);
    }
  }, [settled, href, bar, client]);

  const read = fetched?.kind === 'page' ? fetched.model : undefined;
  const opened = useMemo((): PageModel | undefined => read && namedByPlace(read, href), [read, href]);
  const model = useNamedCrumb(opened);
  // A chat's cards come over its stream, never with its page, so its page says nothing of when they were read.
  const seen = fetched?.kind === 'page' && fetched.model.view.kind !== 'sprout' ? fetched.seen : undefined;
  const cardSeen = (fetched?.kind === 'page' ? fetched.card : undefined) ?? seen;
  useShown(seen);
  const drawn = fetched?.kind === 'page' ? fetched.href : fetched?.href;
  /** The box the page scrolls in: the window itself never does. */
  const scrolls = useRef<HTMLDivElement>(null);
  useScroll(scrolls, href, loading ? undefined : drawn);

  useEffect(() => {
    if (!model || !drawn) return;
    document.title = model.title === 'Vantage' ? model.title : `${model.title} · Vantage`;
    if (reported.current === drawn) return;
    reported.current = drawn;
    pageShown(model.view.kind, first.current, performance.now() - asked.current);
    first.current = false;
  }, [model, drawn]);

  useEffect(() => {
    const size = (): void => setWide(innerWidth > WIDE);
    addEventListener('resize', size);
    return () => removeEventListener('resize', size);
  }, []);

  /** A guide has contents of its own on the left, so the Spaces panel opens over it, never beside it. */
  const reads = model?.view.kind === 'guide';
  const beside = panelOpen && !reads;
  const togglePanel = useCallback((): void => {
    if (innerWidth > WIDE && !reads) {
      const on = !panelOpen;
      setPanelOpen(on);
      send('PUT', '/api/v1/me/prefs', { 'spaces.open': on }).catch(() => undefined);
    } else setPanelOver((o) => !o);
  }, [panelOpen, reads]);

  const act = useCallback(
    (a: string): void => {
      const [verb, what, where, folder] = a.split(':');
      if (verb === 'create') setCreate({ form: (what || 'item') as CreateAs, ...(where ? { space: where } : {}), ...(folder ? { folder } : {}) });
      else if (verb === 'pin' && (what === 'item' || what === 'program') && where) setPin({ kind: what, ref: decodeURIComponent(where) });
      else if (verb === 'star' && what) {
        const on = !model?.actions?.find((x) => x.act === a)?.pressed;
        // Vantage's own guide is no document: its star is kept with the reader's place in it.
        (what === 'help' ? send('PUT', '/api/v1/help/place', { star: on }) : send(on ? 'PUT' : 'DELETE', `/api/v1/documents/${encodeURIComponent(what)}/star`))
          .then(() => reloadPage(client))
          .then(() => refreshFrame(client))
          .catch(() => undefined);
      }
    },
    [model, client],
  );

  const toast = useToast();
  // The page as it declares itself to Sprout, beside the dock (VAN-5042 point 10). A record is one page whatever list the reader came by, so what they say on it is kept under its own address.
  const pageAt = useMemo<PageAt | undefined>(() => (model && drawn ? { href: model.view.kind === 'record' ? model.view.href : drawn, title: model.title, decl: declare(model.view, model.title) } : undefined), [model, drawn]);
  usePageQuoteReveal(pageAt, loading, toast.say);
  // The reader's own comments on the page (VAN-5068): read with it, drawn on it, and counted on its header line.
  const commentPage = pageAt ? commentPageOf(pageAt.href) : undefined;
  const commentLayer = useCommentLayer(commentPage);
  const placed = usePlaced(commentLayer, !loading && pageAt !== undefined);
  // The comments everyone reads, on a document or a record (VAN-3048).
  const shares = useMemo(() => sharedOn(model?.view), [model?.view]);
  const acts = useMemo<Acts>(
    () => ({
      act,
      create: setCreate,
      say: toast.say,
      refresh: async () => {
        await reloadPage(client);
        await refreshFrame(client);
      },
    }),
    [act, toast.say, client],
  );

  // An item command from the palette lands through the same verbs as its page, then the page reads again.
  const itemAct = (c: ItemCall): void =>
    void send(c.method, c.url, c.body)
      .then(() => acts.refresh())
      .then(() => toast.say(c.done))
      .catch((e: unknown) => toast.say(e instanceof Error ? e.message : 'That did not land.'));

  const newChat = useNewChat(() => (atSprout(path) ? navigate(SPROUT_PAGE) : dock.open(NEW_CHAT)));
  const paletteAct = (a: PaletteAct): void => {
    if (a === 'panel') togglePanel();
    else if (a === 'chat') newChat(open ?? spaceOfChat(dock.onScreen(), client.getQueryData<ConversationList>(LIST_KEY)?.conversations ?? []));
    else if (a === 'theme') {
      const root = document.documentElement.getAttribute('data-theme');
      const dark = root === 'dark' || (!root && matchMedia('(prefers-color-scheme: dark)').matches);
      const t = dark ? 'light' : 'dark';
      wearTheme(t);
      send('PUT', '/api/v1/me/theme', { theme: t }).catch(() => undefined);
    } else act(a);
  };

  const place = model?.place ?? { kind: 'other' as const };
  const open = place.kind === 'workspace' ? place.slug : undefined;
  const spaces = createSpaces(frame.workspaces, frame.shell.spaces, open);
  const creates = spaces.length > 0;

  useEffect(() => {
    const keys = (e: KeyboardEvent): void => {
      if (isKeyCommand(e, 'commandPalette.toggle')) {
        e.preventDefault();
        setPalette((p) => (p === null ? '' : null));
        return;
      }
      if (e.key === 'Escape' && panelOver && !document.querySelector('dialog[open]')) {
        setPanelOver(false);
        return;
      }
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.key === '/') {
        e.preventDefault();
        setPalette('');
      } else if (e.key === '[') {
        e.preventDefault();
        togglePanel();
      } else if (e.key === 'c' && creates) {
        e.preventDefault();
        setCreate({});
      }
    };
    document.addEventListener('keydown', keys);
    return () => document.removeEventListener('keydown', keys);
  }, [panelOver, togglePanel, creates]);

  // A link such as /#create, which a guide's page ends a practice with, opens the form over the page it goes to.
  useEffect(() => {
    if (creates && takeAsk('create')) setCreate({});
  }, [href, creates]);

  // A link in the panel sheet closes it.
  useEffect(() => setPanelOver(false), [href]);

  const path = href.split(/[?#]/, 1)[0] ?? '';
  const here = railOf(place, model?.query !== undefined, path);
  // Sprout's own page is the full-screen chat; the dock stands aside there.
  const docks = !atSprout(path);
  const docked = useDock();
  const guided = useGuideOpen();
  const own = model ? crumbsOf(frame, model, open) : [];
  const top = overOf(own, model?.over, beneath);
  const shownLast = own[own.length - 1];
  useEffect(() => {
    if (!model || model.over || loading || drawn !== href || !shownLast) return;
    setBeneath((b) => (b?.href === href && b.label === shownLast.label ? b : { label: shownLast.label, href }));
  }, [model, loading, drawn, href, shownLast]);
  const shown = wide && !reads ? panelOpen : panelOver;
  useAtDesk(frame.shell.facts.desk === 'works');
  const recent = useRecent(frame.shell.recent, model?.recent);
  const settings = place.kind === 'account' || place.kind === 'admin';
  return (
    <PromptsContext value>
      <div className={`shell${beside ? ' panel-open' : ''}${panelOver ? ' panel-over' : ''}${(docks && docked.open) || guided ? ' dock-open' : ''}`} data-prompts={promptMode(frame)} {...prefAttrs(frame)} {...{ [SURFACE_LAUNCHER_KEYS_ATTRIBUTE]: creates ? '/[c' : '/[' }} aria-busy={loading || undefined}>
        <Rail frame={frame} on={here} sprout={<SproutButton form="rail" at={!docks} />} spaces={{ open: shown, within: open !== undefined, toggle: togglePanel }} recent={recent} path={path} />
        <SpacesPanel frame={frame} open={here ? undefined : open} node={here ? undefined : model?.node} onClose={togglePanel} onCreate={(o) => setCreate(o)} />
        <div className="main" ref={scrolls}>
          <TopBar
            notices={
              <>
                {frame.user.viewing ? <ViewingBanner v={frame.user.viewing} /> : null}
                <ReleaseNotice />
              </>
            }
            list={top.list} close={top.close} actions={model?.actions ?? []} comments={docks && commentPage ? <SharedHere value={shares}><CommentsButton page={commentPage} placed={placed} /></SharedHere> : null} creates={creates} settings={settings} pulse={frame.shell.prefs['bar.pulse'] === 'hide' ? null : <HubPulse />} guide={reads ? null : <GuideButton />} onPalette={() => setPalette(model?.query ?? '')} onCreate={() => setCreate({})} onAct={act} />
          <main className="wrap" id="main" data-sprout-cite="">
            {fetched?.kind === 'error' ? (
              <Refusal status={fetched.status} message={fetched.message} />
            ) : model ? (
              <PageBoundary key={viewKey(model.view.kind, drawn)} kind={model.view.kind}>
                <SeenContext value={cardSeen}>
                <ActsContext.Provider value={acts}>
                  {model.settings ? (
                    <SettingsShell nav={model.settings} asks={model.view.kind === 'sprout-console'}>
                      <PageView view={model.view} />
                    </SettingsShell>
                  ) : (
                    <PageView view={model.view} />
                  )}
                </ActsContext.Provider>
                </SeenContext>
              </PageBoundary>
            ) : null}
          </main>
        </div>
        {docks ? <SproutDock configured={frame.sprout.configured} page={pageAt} space={open} /> : null}
        <GuideDock view={model?.view} />
        <PromptRuns frame={frame} page={pageAt} space={open} docks={docks} loading={loading} say={toast.say} />
        {docks ? <PageCite page={pageAt} on={shares} /> : null}
        {docks && commentPage ? <SharedHere value={shares}><CommentMarks placed={placed} /></SharedHere> : null}
        {commentPage && shares && !loading ? <ActsContext.Provider value={acts}><SharedMarks on={shares} page={commentPage} /></ActsContext.Provider> : null}
        {docks && commentPage ? <LeaveAsk page={commentPage} drafts={commentLayer.drafts.length} /> : null}
      </div>
      <TabBar me={frame.user.id} on={here} shell={frame.shell} sprout={<SproutButton form="tab" at={!docks} />} hub={frame.user.hub} creates={creates} onPanel={togglePanel} onCreate={() => setCreate({})} />
      <Palette open={palette !== null} start={palette ?? ''} admin={frame.user.hub} leads={frame.user.leads} onClose={() => setPalette(null)} onAct={paletteAct} onItem={itemAct} />
      <SpacePicker />
      <Create spaces={spaces} makesSpaces={frame.user.makesWorkspaces} open={create} onClose={() => setCreate(null)} />
      {pin ? (
        <ActsContext.Provider value={acts}>
          <PinDialog what={pin} close={() => setPin(null)} />
        </ActsContext.Provider>
      ) : null}
      <HoverCards files={frame.files} />
      {frame.files ? <FileLinkCards stores={frame.files} /> : null}
      <BadgeDefs />
      <FaceCards />
      <BadgeCards />
      {frame.user.viewing ? null : <BadgeNewsCard me={frame.user.id} />}
      <Toast text={toast.text} />
    </PromptsContext>
  );
}
