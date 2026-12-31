/**
 * Hub mode: the dock with the Steer, Comments, and History panels, the hub
 * client behind them, the box picker comments point with, reactions on
 * boxes with their
 * badges on the stage, the decision records that govern boxes (a badge,
 * a panel section, and links on doc pages), and the live refresh that keeps the stage, the
 * selection, and the panels in step with saves and reactions from anywhere.
 */
import { alive, atEnd } from './life.ts';
import type { App } from './app.ts';
import { firstView, type ViewerContext } from './bundle.ts';
import type { Bundle, BundleHub } from './bundle.ts';
import { button, h } from './dom.ts';
import { COMPACT } from './compact.ts';
import { HubClient, HubError, type HubPerson, type ReactionKind } from './hub.ts';
import { Reactions } from './reactions.ts';
import { Decisions } from './decisions.ts';
import { Plan } from './plan.ts';
import { Embeds } from './embeds.ts';
import { KeyLinker } from './keys.ts';
import { Linked } from './linked.ts';
import { go, parseRoute } from './router.ts';
import { SteerPanel } from './steer.ts';
import { CommentsPanel, type ThreadsHost } from './comments.ts';
import { HistoryPanel } from './history.ts';
import { Picker } from './pick.ts';
import { Hands } from './hands.ts';
import { Board } from './board.ts';
import { BoardHands } from './board-hands.ts';
import type { LayoutKit } from '@vantage/render/engine';
import type { SteerAction } from './steer-actions.ts';

const POLL_MS = 800;
const POLL_TRIES = 25;

export class Collab {
  private readonly client: HubClient;
  private readonly steer: SteerPanel;
  private readonly comments: CommentsPanel;
  private readonly history: HistoryPanel;
  private readonly picker: Picker;
  private readonly reactions: Reactions;
  private readonly decisions: Decisions;
  private readonly plan: Plan;
  private readonly keys: KeyLinker;
  private readonly embeds: Embeds;
  /** The controls on the picture itself, for a reader who may edit it. */
  private readonly hands: Hands | undefined;
  /** The whiteboards of the document, and the hand on the one shown. */
  private readonly board: Board;
  private readonly boardHands: BoardHands | undefined;
  private people: Promise<readonly HubPerson[]> | undefined;
  private readonly status: HTMLElement;
  private readonly bodies = new Map<string, HTMLElement>();
  private readonly tabs = new Map<string, HTMLButtonElement>();
  constructor(
    private readonly app: App,
    bundle: Bundle & { readonly hub: BundleHub },
    /** Fetches the bundle and applies it when it is newer; resolves to what the hub returned. */
    private readonly refresh: () => Promise<Bundle>,
    /** Versions this browser saved, here or in the app around it; a refresh to one of them is ours, any other is someone else's. */
    private readonly own: Set<string>,
    /** The app's threads, for the Comments panel. */
    private readonly threads?: ThreadsHost,
  ) {
    const hub = bundle.hub;
    const dock = app.dock!;
    this.client = new HubClient(hub);
    this.steer = new SteerPanel({ canEdit: hub.canEdit, send: async (a) => void (await this.send(a)), styles: () => this.client.styles() });
    this.picker = new Picker({ stage: () => ({ svg: app.main.querySelector<SVGSVGElement>('.v-stage > svg') ?? undefined, view: app.context.drawn }), highlight: (ids) => app.highlight(ids), changed: () => this.comments.render(app.context) });
    this.reactions = new Reactions({ toggle: (v, b, k, on, text) => this.react(v, b, k, on, text), select: (box) => this.select(box) });
    this.decisions = new Decisions({ select: (box) => this.select(box) });
    this.plan = new Plan({ select: (box) => this.select(box) });
    // A page is drawn after the context changes; its item links are filled in as they appear.
    this.keys = new KeyLinker(this.client);
    const linked = new Linked(this.client, (view) => firstView(app.bundle.views)?.id === view);
    void linked.show(app.root);
    this.embeds = new Embeds(this.client);
    const linking = new MutationObserver(() => {
      void this.keys.link(app.root);
      void linked.show(app.root);
      void this.embeds.draw(app.root);
      if (!app.root.querySelector('a.v-work-ref[data-item]:not([data-linked])')) return;
      this.plan.link(app.root);
      void this.itemStates();
    });
    linking.observe(app.root, { childList: true, subtree: true });
    atEnd(() => linking.disconnect());
    this.comments = new CommentsPanel({
      add: (v, t, text) => this.addComment(v, t, text),
      threads: this.threads,
      views: () => this.app.views.map((v) => v.id),
      picker: this.picker,
      people: () => (this.people ??= this.client.people().then((r) => r.people)),
      reactions: this.reactions,
    });
    this.history = new HistoryPanel({
      canEdit: hub.canEdit,
      restore: (v) => this.restore(v),
      diffSvgUrl: (a, b, view, theme) => this.client.diffSvgUrl(a, b, view, theme),
      diffChanges: async (a, b, view) => (await this.client.diffChanges(a, b, view)).changes,
      // On a phone the drawer would cover the diff it opened, so it steps aside.
      compared: () => {
        this.client.did('compared');
        if (matchMedia(COMPACT).matches) app.dockClose.click();
      },
    });
    const tabs = h('div', 'v-tabs');
    tabs.setAttribute('role', 'tablist');
    const panels: [string, HTMLElement][] = hub.canEdit ? [['Comments', this.comments.el], ['Steer', this.steer.el], ['History', this.history.el]] : [['Comments', this.comments.el], ['History', this.history.el]];
    for (const [name, el] of panels) {
      const tab = button(name, () => this.show(name), undefined, 'v-tab');
      tab.setAttribute('role', 'tab');
      tab.id = `v-tab-${name.toLowerCase()}`;
      el.id = `v-pane-${name.toLowerCase()}`;
      tab.setAttribute('aria-controls', el.id);
      el.setAttribute('aria-labelledby', tab.id);
      tabs.appendChild(tab);
      this.tabs.set(name, tab);
      el.classList.add('v-dock-body');
      el.setAttribute('role', 'tabpanel');
      this.bodies.set(name, el);
    }
    this.status = h('div', 'v-status');
    this.status.setAttribute('role', 'status');
    this.status.setAttribute('aria-live', 'polite');
    tabs.setAttribute('aria-label', 'Collaborate');
    const bar = h('div', 'v-tabs-bar');
    bar.append(tabs, app.dockClose);
    dock.append(bar, ...panels.map(([, el]) => el), this.status);
    app.main.append(this.history.overlay);
    this.show(panels[0]![0]);
    this.hands = hub.canEdit ? new Hands(app, { send: (a) => this.send(a), cited: (of) => this.client.cited(of), picker: this.picker }) : undefined;
    this.board = new Board(app, {
      client: this.client,
      own: (v) => void own.add(v),
      say: (text, tone) => this.say(text, tone),
      refresh: (stage) => this.readAgain(stage),
    });
    this.boardHands = this.hands && new BoardHands(app, this.board, { client: this.client, space: hub.workspace?.url.split('/w/')[1]?.split('/')[0], rest: this.hands, picking: () => this.picker.active });
    app.picker = this.boardHands ?? this.picker;
    app.onContext = (ctx) => this.onContext(ctx);
    app.onPresent = () => this.client.did('presented');
    this.onContext(app.context);
    void this.refreshComments();
    void this.refreshHistory().then(() => this.changedSince());
    addEventListener('hashchange', () => this.changedSince(), { signal: alive() });
    void this.refreshReactions();
    void this.refreshDecisions(bundle);
    void this.refreshPlan();
    // A new picture replaces the stage's children; the badges go back on it.
    const stage = this.stage();
    // Only a new picture counts: the badge layer is the stage's child too, and painting it must not paint again.
    if (stage) {
      const badges = new MutationObserver((records) => records.some((r) => [...r.addedNodes].some((n) => n instanceof SVGSVGElement)) && this.paint());
      badges.observe(stage, { childList: true });
      atEnd(() => badges.disconnect());
    }
  }

  /** Takes a live message about comments or reactions; answers false for one the bundle refresh handles. */
  live(data: string): boolean {
    let msg: { reactions?: unknown; comments?: unknown };
    try {
      msg = JSON.parse(data) as typeof msg;
    } catch {
      return false;
    }
    if (msg.comments === true) {
      void this.refreshComments();
      return true;
    }
    if (msg.reactions !== true) return false;
    void this.refreshReactions();
    void this.refreshComments();
    return true;
  }

  private select(box: string): void {
    const view = this.app.context.view?.id;
    if (view) go({ view, node: box });
  }

  private stage(): HTMLElement | null {
    return this.app.main.querySelector<HTMLElement>('.v-stage');
  }

  private paint(): void {
    const stage = this.stage();
    if (stage?.querySelector(':scope > svg')) {
      this.reactions.paint(stage, this.app.context.view, this.app.context.drawn);
      this.decisions.paint(stage, this.app.context.view, this.app.context.drawn);
      this.plan.paint(stage, this.app.context.view, this.app.context.drawn);
    }
    this.hands?.redrawn();
    this.board.dress();
    this.boardHands?.redrawn();
  }

  /** The items a stage names and the things it embeds are read again: something moved. */
  private readAgain(stage: HTMLElement): void {
    for (const a of stage.querySelectorAll<HTMLElement>('a.v-work-ref[data-item]')) {
      this.asked.delete(a.dataset['item'] ?? '');
      delete a.dataset['linked'];
    }
    for (const f of stage.querySelectorAll<HTMLElement>('figure.v-embedded[data-asked]')) delete f.dataset['asked'];
    void this.itemStates();
    void this.embeds.draw(stage);
  }

  /** Items of a kind this document shows moved. */
  itemsMoved(): void {
    this.board.refresh();
  }

  /** The text of a version the hub still draws is here. */
  kitCame(version: string, kit: LayoutKit): void {
    this.board.kitCame(version, kit);
  }

  /** The items that plan changes to this document's boxes, and the state of every item its pages name. A reader the hub refuses simply sees none. */
  private async refreshPlan(): Promise<void> {
    try {
      const r = await this.client.plan();
      this.plan.set(r.items, r.lifecycle);
      this.asked.clear();
      this.paint();
      this.fillPanel(this.app.context);
    } catch {
      this.plan.set([]);
    }
  }

  /** The item keys a shown page names that the viewer has not asked about yet. */
  private readonly asked = new Set<string>();

  /** Asks the hub, as the reader, for the state of each item a shown page names, then links them. */
  private async itemStates(): Promise<void> {
    const keys = [...new Set([...this.app.root.querySelectorAll<HTMLElement>('a.v-work-ref[data-item]')].map((a) => a.dataset['item'] ?? ''))].filter((k) => k && !this.asked.has(k));
    if (!keys.length) return;
    for (const k of keys) this.asked.add(k);
    try {
      const r = await this.client.items(keys);
      // An item's page is found from any workspace's path: the hub sends the reader on to the one that holds it.
      for (const x of r.items) if ('card' in x) this.plan.addState(x.card.key, { state: x.card.stateText, class: x.card.class, title: x.card.title, url: this.client.itemUrl('~', x.card.key) });
      // A discarded item has no card; its key still reads as its pointer and opens what replaced it (VAN-3109).
      const gone = r.items.flatMap((x) => ('card' in x ? [] : [x.key]));
      if (gone.length) for (const [k, l] of Object.entries((await this.client.links(gone)).links)) if (l.aside) this.plan.addState(k, { state: l.aside, class: 'discarded', title: l.aside, url: l.url });
      this.plan.link(this.app.root);
    } catch {
      // A reader the hub refuses sees plain keys.
    }
  }

  /** The records that govern the document's boxes, and the ones its boxes and pages cite. A reader the hub refuses (a guest) simply sees none. */
  private async refreshDecisions(bundle: Bundle): Promise<void> {
    const cite = new Set<string>();
    for (const v of bundle.views) {
      for (const b of v.boxes) for (const d of b.decisions ?? []) cite.add(d);
      for (const d of v.doc?.decisions ?? []) cite.add(d);
    }
    try {
      const r = await this.client.decisions([...cite]);
      this.decisions.set(r.decisions, r.cited);
      this.paint();
      this.fillPanel(this.app.context);
    } catch {
      this.decisions.set([], {});
    }
  }

  /** Puts the hub's part of the box panel in its slot, and links the citations on a doc page. */
  private fillPanel(ctx: ViewerContext): void {
    const slot = this.app.root.querySelector<HTMLElement>('.v-panel .v-panel-hub');
    if (slot && ctx.node) {
      slot.replaceChildren();
      this.decisions.section(slot, ctx.node);
      this.plan.section(slot, ctx.node, (item) => this.client.itemUrl(item.workspace, item.key));
    }
    this.decisions.link(this.app.root);
    this.plan.link(this.app.root);
  }

  private async refreshReactions(): Promise<void> {
    try {
      this.reactions.set((await this.client.reactions()).reactions);
      this.paint();
      this.comments.render(this.app.context);
    } catch (err) {
      this.say(`Reactions could not be loaded: ${(err as Error).message}`, 'error');
    }
  }

  private async react(view: string, box: string, kind: ReactionKind, on: boolean, text?: string): Promise<void> {
    try {
      if (on) await this.client.addReaction(view, box, kind, text);
      else await this.client.removeReaction(view, box, kind);
      await this.refreshReactions();
      if (on && kind === 'wrong') await this.refreshComments();
    } catch (err) {
      this.say((err as Error).message, 'error');
      this.comments.render(this.app.context);
    }
  }

  /** Called after any bundle refresh; notices a head that moved and says whose save it was. */
  onBundle(bundle: Bundle): void {
    this.board.onBundle(bundle);
    const v = bundle.hub?.version;
    if (!v || v === this.client.version) return;
    this.client.version = v;
    if (this.own.has(v)) this.say('Saved and rendered.');
    else this.say('There is a newer version. The view refreshed; your selection is kept.', 'warn');
    void this.refreshHistory();
    void this.refreshDecisions(bundle);
    void this.refreshPlan();
  }

  private onContext(ctx: ViewerContext): void {
    this.picker.refresh();
    this.steer.render(ctx);
    this.comments.render(ctx);
    this.paint();
    this.fillPanel(ctx);
    this.history.render(ctx);
    this.hands?.context(ctx);
    this.boardHands?.context(ctx);
  }

  private show(name: string): void {
    for (const [n, el] of this.bodies) el.classList.toggle('show', n === name);
    for (const [n, tab] of this.tabs) {
      tab.classList.toggle('active', n === name);
      tab.setAttribute('aria-selected', String(n === name));
    }
  }

  private say(text: string, tone: 'ok' | 'warn' | 'error' = 'ok'): void {
    this.status.textContent = text;
    this.status.className = `v-status ${tone}`;
  }

  /** Saves one act and waits for its picture; answers why the hub refused it, or nothing. */
  private async send(action: SteerAction): Promise<string | undefined> {
    try {
      const r = await this.client.steer(action);
      if (r.status === 'unchanged') return void this.say('Nothing to change.');
      this.own.add(r.version.id);
      this.say(`Saved: ${r.message ?? r.version.message}. Rendering.`);
      await this.awaitVersion(r.version.id);
      return undefined;
    } catch (err) {
      await this.failed(err);
      return this.status.textContent ?? 'The save failed.';
    }
  }

  private async restore(version: string): Promise<void> {
    try {
      const r = await this.client.restore(version);
      if (r.status === 'unchanged') return this.say('That version is already the head.');
      this.own.add(r.version.id);
      this.say('Restored. Rendering.');
      await this.awaitVersion(r.version.id);
    } catch (err) {
      await this.failed(err);
    }
  }

  private async failed(err: unknown): Promise<void> {
    if (err instanceof HubError && err.status === 409) {
      this.say('The document changed since this view loaded. Reloading.', 'warn');
      await this.refresh();
      return;
    }
    this.say(err instanceof Error ? err.message : 'The save failed.', 'error');
  }

  /** Polls the bundle until the render of `id` is served; the SSE reload usually wins the race. */
  private async awaitVersion(id: string): Promise<void> {
    const life = alive();
    for (let i = 0; i < POLL_TRIES && this.client.version !== id; i++) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      if (life.aborted) return;
      if (this.client.version === id) break;
      await this.refresh();
    }
    if (this.client.version !== id) this.say('Saved. The picture is still rendering; it will appear when ready.', 'warn');
  }

  private async refreshComments(): Promise<void> {
    try {
      const { counts, ...all } = await this.client.comments();
      this.threads?.changed(all);
      this.app.setBadges(counts.byView, counts.total);
    } catch (err) {
      this.say(`Comments could not be loaded: ${(err as Error).message}`, 'error');
    }
  }

  /** Opens the comparison an address asks for: what changed in its view since a time. */
  private changedSince(): void {
    const { since } = parseRoute(location.hash);
    if (since) this.history.since(since);
  }

  private async refreshHistory(): Promise<void> {
    try {
      const { head, versions } = await this.client.versions();
      this.history.setVersions(head, versions);
    } catch (err) {
      this.say(`History could not be loaded: ${(err as Error).message}`, 'error');
    }
  }

  private async addComment(view: string, targets: readonly string[], text: string): Promise<void> {
    try {
      await this.client.addComment(view, targets, text);
      await this.refreshComments();
    } catch (err) {
      this.say((err as Error).message, 'error');
    }
  }

}
