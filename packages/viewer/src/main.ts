/** Viewer entry: boots from the embedded bundle or from the server, which also streams reloads; hub bundles add the collaboration dock, the Export and Share dialogs, presence, and voice walkthroughs. */
import { App } from './app.ts';
import { LiveStream } from './stream.ts';
import { LiveViewPane } from './live-view-pane.ts';
import { movedHref, type Bundle, type BundleLent } from './bundle.ts';
import { Collab } from './collab.ts';
import { Talk } from './talk.ts';
import { wireDocumentActions } from './actions.ts';
import { startPresence } from './follow.ts';
import { wireEditor, type EditPanel } from './edit-panel.ts';
import { wirePageEdit, type PageEditHost } from './page-edit.ts';
import { lend, wanted } from './lend.ts';
import { reportError, reportReady } from './report.ts';
import { LayoutEngine, type EngineSource } from './engine.ts';
import { LIGHT } from '../../render/src/tokens.ts';
import type { LayoutKit } from '@vantage/render/engine';
import { withFiles } from './files.ts';
import { alive, atEnd, end } from './life.ts';
import type { ThreadsHost } from './comments.ts';
import { wireCite, type CiteControl, type CiteHost, type CiteMark } from './cite.ts';

/** Read while this script first runs: the viewer's own address, beside which the engine bundle sits. */
const viewerSrc = document.currentScript instanceof HTMLScriptElement ? document.currentScript.src : '';

/** The layout engine: inside the page for a file that stands alone, else beside the viewer script. */
function engineSource(): EngineSource | undefined {
  const text = document.getElementById('vantage-engine')?.textContent;
  if (text) return { text };
  if (!viewerSrc) return undefined;
  const url = new URL(viewerSrc);
  url.pathname = url.pathname.replace(/viewer\.js$/, 'engine.js');
  return { url: url.toString() };
}

/**
 * The hub's bundle: the stored body with this reader's fields (version,
 * render, hub panels, theme) from the X-Vantage-Reader header laid over it.
 * A bundle that lists its views has each view's entry read from its own
 * address, which names the entry's digest: the browser keeps an entry it
 * has, so a save brings only the views it changed.
 */
async function readBundle(url: string): Promise<Bundle> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`bundle answered ${res.status}`);
  const body = JSON.parse(withFiles(await res.text(), url)) as Bundle;
  const reader = res.headers.get('x-vantage-reader');
  const bytes = reader ? Uint8Array.from(atob(reader.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0)) : undefined;
  return bytes ? { ...body, ...(JSON.parse(new TextDecoder().decode(bytes)) as Partial<Bundle>) } : body;
}

/** The entries of a bundle's views, all of them or the ones named. */
async function readViews(bundle: Bundle, url: string, only?: ReadonlySet<string>): Promise<Bundle['views']> {
  if (!bundle.lazy) return only ? bundle.views.filter((v) => only.has(v.id)) : bundle.views;
  const base = besideBundle(url, 'view');
  const listed = bundle.views as unknown as readonly { id: string; digest: string }[];
  return Promise.all(
    listed.filter((v) => !only || only.has(v.id)).map(async (v) => {
      const u = new URL(base);
      u.searchParams.set('view', v.id);
      u.searchParams.set('d', v.digest);
      const r = await fetch(u);
      if (!r.ok) throw new Error(`view ${v.id} answered ${r.status}`);
      return JSON.parse(withFiles(await r.text(), url)) as Bundle['views'][number];
    }),
  );
}

async function fetchBundle(url: string): Promise<Bundle> {
  const bundle = await readBundle(url);
  const whole: Bundle = { ...bundle, views: await readViews(bundle, url), lazy: false };
  const lent = await borrow(whole, url);
  return lent.length ? { ...whole, lent } : whole;
}

/**
 * The pictures of other documents this one's pages are read beside
 * (VAN-3110), each read from its own document's bundle, so it is the
 * picture that document's readers see. A document this reader may not
 * open lends nothing, and its page reads alone.
 */
async function borrow(bundle: Bundle, url: string): Promise<BundleLent[]> {
  const asked = wanted(bundle.views);
  const here = new URL(url, location.href);
  const [workspace, document, ...rest] = (here.searchParams.get('file') ?? '').split('/');
  // A guest link names no workspace to read another document from.
  if (!asked.size || !workspace || !document || rest.length || workspace === 'g') return [];
  const lent = await Promise.all(
    [...asked].map(async ([other, ids]): Promise<BundleLent | undefined> => {
      const at = new URL(here);
      at.searchParams.set('file', `${workspace}/${other}`);
      try {
        const theirs = await readBundle(at.toString());
        if (theirs.pending) return undefined;
        return lend(other, await readViews(theirs, at.toString(), ids), theirs.kit);
      } catch (err) {
        reportError(err, 'lent');
        return undefined;
      }
    }),
  );
  return lent.filter((l): l is BundleLent => l !== undefined);
}

/** The address beside the bundle's: `/api/bundle` becomes `/api/bundle/<leaf>`. */
function besideBundle(url: string, leaf: string): URL {
  const u = new URL(url, location.href);
  u.pathname = u.pathname.replace(/\/api\/bundle$/, `/api/bundle/${leaf}`);
  return u;
}

/**
 * While the hub draws a newer version than the one on the stage, the
 * viewer reads that version's layout kit and lays the view on the stage
 * out itself, so the change shows at once; the hub's picture follows.
 */
function drawAhead(app: App, bundleUrl: string, source: EngineSource | undefined, boards: (version: string, kit: LayoutKit) => void): (bundle: Bundle) => void {
  let asked: string | undefined;
  return (bundle) => {
    const head = bundle.hub?.version;
    if (!bundle.drawing || !source || head === undefined || head === asked) return;
    asked = head;
    const u = besideBundle(bundleUrl, 'kit');
    u.searchParams.set('version', head);
    void fetch(u)
      .then(async (r) => (r.ok ? (JSON.parse(withFiles(await r.text(), bundleUrl)) as LayoutKit) : undefined))
      .then(async (kit) => {
        if (!kit) return;
        boards(head, kit);
        const engine = new LayoutEngine(kit, source);
        await app.drawAhead(engine).finally(() => engine.close());
      })
      .catch((err: unknown) => reportError(err, 'engine'));
  };
}

/** What a mount opens: the document's file, and a theme the address asked for. */
export interface ViewerMountOptions {
  readonly file: string;
  readonly theme?: string;
  /** The app's comments on the picture (VAN-5068): what is selected or picked goes to it, and its marks come back. */
  readonly cite?: CiteHost;
  /** The app's editor for a page (VAN-3046), offered to an author of the document. */
  readonly edit?: PageEditHost;
  /** An element of the app's that stands under the title, and hears when a newer version of the document is on the page. */
  readonly under?: { readonly el: HTMLElement; readonly moved: () => void };
  /** Hears the page a person reads, by its view's id: none while a picture, a deck, or the front card is shown. */
  readonly page?: (view: string | undefined) => void;
  /** A short mark of the app's that stands after a page's title, on its row. */
  readonly stamp?: HTMLElement;
  /** The threads everyone reads, which the app draws in the Comments panel (VAN-3048). */
  readonly threads?: ThreadsHost;
}

/** A mounted document: its teardown, and whether its YAML editor holds a change not yet saved. */
export interface ViewerMount {
  readonly stop: () => void;
  readonly unsaved: () => boolean;
  /** The reader's comments to draw on the picture. */
  readonly marks: (list: readonly CiteMark[]) => void;
  /** Starts or ends a deck's comment mode; false when no deck is shown. */
  readonly slideMode: (on: boolean) => boolean;
  /** Lights one comment's part and dims the others'; none lights nothing. */
  readonly light: (key: string | undefined) => void;
  /** Tells of a version the app saved here, so its refresh is not said to be someone else's. */
  readonly saved: (version: string) => void;
}

/** The bundle's entry for the app, on `window.vantageViewer`. */
export interface ViewerBundle {
  /** Mounts a document on the element; the answer takes it down again. */
  readonly mount: (el: HTMLElement, o: ViewerMountOptions) => ViewerMount;
}

/** Opens the document on `mount` and keeps it live until its life ends. `gone` says the mount ended while it loaded. */
async function open(mount: HTMLElement, file: string | null, theme: string | null, gone: () => boolean, edits: (p: EditPanel) => void, wired: (app: App, bundle: Bundle) => void = () => undefined, moved: () => void = () => undefined, own = new Set<string>(), threads?: ThreadsHost): Promise<void> {
  let bundle = window.__VANTAGE__;
  const bundleUrl = `/api/bundle${file ? `?file=${encodeURIComponent(file)}` : ''}${theme ? `${file ? '&' : '?'}theme=${theme}` : ''}`;
  if (!bundle) {
    bundle = await fetchBundle(bundleUrl);
  }
  if (gone()) return;
  const elsewhere = movedHref(bundle, location.hash);
  if (elsewhere !== undefined) return location.replace(elsewhere);
  const source = engineSource();
  const app = new App(bundle, mount, source);
  reportReady();
  const ahead = drawAhead(app, bundleUrl, source, (version, kit) => collab?.kitCame(version, kit));
  ahead(bundle);
  let shown: string | undefined = bundle.hub?.version;
  let shownRender = bundle.render;
  let collab: Collab | undefined;
  let editor: EditPanel | undefined;
  let talk: Talk | undefined;
  let watch: (now: Bundle) => void = () => undefined;
  /** Fetches the bundle; a newer rendered head goes on the stage and to the dock. A pending answer is left alone. */
  const refresh = async (): Promise<Bundle> => {
    const next = await fetchBundle(bundleUrl);
    if (next.pending || gone()) return next;
    if (next.hub?.version === undefined || next.hub.version !== shown || next.render !== shownRender) {
      shown = next.hub?.version;
      shownRender = next.render;
      app.update(next);
      collab?.onBundle(next);
      editor?.onBundle(next);
      talk?.onBundle(next);
      watch(next);
      moved();
    }
    ahead(next);
    return next;
  };
  if (bundle.hub && app.dock) collab = new Collab(app, { ...bundle, hub: bundle.hub }, refresh, own, threads);
  if (bundle.hub) wireDocumentActions(app, bundle.hub, bundle.title);
  if (bundle.hub?.canEdit) edits((editor = wireEditor(app, bundle.hub, bundle.theme)));
  if (bundle.recordings) talk = new Talk(app, bundle, (leaf) => besideBundle(bundleUrl, leaf));
  wired(app, bundle);
  if (bundle.live) {
    // A roadmap on the page hears when the items of the kinds it draws move (VAN-3036).
    const es = new LiveStream();
    watch = (now) => {
      const kinds = LiveViewPane.kinds(now.views, now.hub);
      const query = new URLSearchParams({ ...(file ? { file } : {}), ...(kinds.length ? { kinds: kinds.join(',') } : {}) }).toString();
      es.watch(`/api/events${query ? `?${query}` : ''}`);
    };
    watch(bundle);
    es.addEventListener('items', () => {
      app.live.refresh();
      collab?.itemsMoved();
    });
    es.addEventListener('message', (e) => {
      if (!collab?.live((e as MessageEvent<string>).data)) void refresh();
    });
    // A stream that ends (the pod it was on is stopping) reconnects; anything rendered in between is fetched once.
    let opened = false;
    es.addEventListener('open', () => {
      if (opened) void refresh();
      opened = true;
    });
    if (bundle.presence) startPresence(app, file, es);
  }
}

/** A blank page tells nobody anything; say what broke. */
function broke(mount: HTMLElement, err: unknown): void {
  reportError(err, 'boot');
  const pre = document.createElement('pre');
  pre.style.cssText = `padding:16px;font:13px/1.5 ui-monospace,Menlo,monospace;color:var(--bad-ink,${LIGHT.bad.ink});white-space:pre-wrap`;
  pre.textContent = `Vantage could not start.\n${err instanceof Error ? `${err.name}: ${err.message}\n${err.stack ?? ''}` : String(err)}`;
  mount.replaceChildren(pre);
}

/** Mounts a document for the app. One is mounted at a time; mounting another ends the first. */
function mountViewer(el: HTMLElement, o: ViewerMountOptions): ViewerMount {
  end();
  const life = alive();
  let editor: EditPanel | undefined;
  let cite: CiteControl | undefined;
  let marks: readonly CiteMark[] = [];
  let lit: string | undefined;
  const own = new Set<string>();
  const wired = (app: App, bundle: Bundle): void => {
    if (o.under) app.reader.under(o.under.el);
    if (o.stamp) app.reader.stamped(o.stamp);
    const { page } = o;
    if (page) app.reader.onPage((view) => page(view?.id));
    if (o.edit && bundle.hub?.canEdit) wirePageEdit(app, bundle.hub, o.edit);
    if (!o.cite) return;
    cite = wireCite(app, o.cite);
    cite.marks(marks);
    if (lit !== undefined) cite.light(lit);
  };
  open(el, o.file, o.theme ?? null, () => life.aborted, (p) => (editor = p), wired, o.under?.moved, own, o.threads).catch((err: unknown) => life.aborted || broke(el, err));
  return {
    marks: (list) => {
      marks = list;
      cite?.marks(list);
    },
    light: (key) => {
      lit = key;
      cite?.light(key);
    },
    slideMode: (on) => cite?.slideMode(on) ?? false,
    saved: (version) => void own.add(version),
    stop: () => {
      if (life.aborted) return;
      end();
      el.replaceChildren();
    },
    unsaved: () => !life.aborted && !!editor?.unsaved,
  };
}

declare global {
  interface Window {
    vantageViewer?: ViewerBundle;
  }
}

window.vantageViewer = { mount: mountViewer };

// A page the hub draws whole (a guest link, an export, an embed) mounts on its own element; the app mounts through vantageViewer.
const bare = document.getElementById('vantage');
if (bare && !bare.hasAttribute('data-app')) {
  const params = new URLSearchParams(location.search);
  open(bare, params.get('file'), params.get('theme'), () => false, () => undefined).catch((err: unknown) => broke(bare, err));
}
