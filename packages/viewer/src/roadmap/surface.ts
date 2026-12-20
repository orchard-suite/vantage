/**
 * A roadmap as a page of its own (VAN-3036, VAN-3125, VAN-3166): all of
 * its room goes to the items, in a body that scrolls natively and never
 * shrinks to fit, under a bar pinned on top with the look switch, the
 * filters, and how fresh it is. It opens on Builders, the schedule of the
 * builders, with Initiatives and Timeline beside it (VAN-3180); on the
 * timeline a lane opens its initiative as a path, and Back returns. The same surface stands on a
 * document, in place of the diagram canvas, and on the Work tab; a lineup
 * mounts it as lanes to put items in order. It reads from a source, draws
 * again when told something moved, opens an item in a sheet, and on
 * Builders a drag steers the work. Initiatives and Timeline's sheet open
 * the order sheet, which orders an initiative whole (VAN-5063).
 */
import type { RoadmapLook } from '@vantage/model';
import { isOpen, type RoadmapData, type RoadmapItem, type ScheduleData } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { alertEl } from '../editor/alert.ts';
import { recall, remember } from '../storage.ts';
import { fillCardSheet } from './card-sheet.ts';
import { installDrag, type Drop } from './drag.ts';
import { LookBar, type BarLook } from './look-bar.ts';
import { nudgeText } from './moves.ts';
import { INITIATIVES_GROUPS, renderInitiatives, type InitiativesGroup } from './initiatives.ts';
import { IN_CSS } from './initiatives-styles.ts';
import { fillOrderPick, fillOrderSheet } from './order-sheet.ts';
import { ORDER_EVENT } from './events.ts';
import { renderRanked } from './ranked.ts';
import { renderDock, renderSchedule, scheduleLegend, type Find } from './schedule.ts';
import { readsAsQuery } from '../../../hub/src/tracking/query.ts';
import { SC_CSS } from './schedule-styles.ts';
import { renderFlow } from './flow.ts';
import { renderLanes } from './lanes.ts';
import { renderFlight, renderPulse } from './flight.ts';
import { renderPath } from './path.ts';
import { fillSheet, type SheetMoves } from './sheet.ts';
import { syncPicks, type Picks } from './pick.ts';
import type { Place, RoadmapSource } from './source.ts';
import { RM_CSS } from './styles.ts';
import { renderTimeline, scaleFor, SCALES, type Scale } from './timeline.ts';

/** What the surface draws: a roadmap look, or on Orchestrate the running plan, which the page draws itself. */
export type SurfaceLook = RoadmapLook | 'plan';

export interface SurfaceOptions {
  /** The title in the bar: the view's, or the kind's name. */
  readonly title?: string;
  /** What it opens on: the schedule, the ranked list, the timeline, one initiative's path, the flow of waits, or a lineup's lanes; in the plan look the page draws the running plan, and the surface only its bar. */
  readonly look: SurfaceLook;
  /** Told when the reader switches the look, so a page can keep it in its address. */
  readonly onLook?: (look: BarLook) => void;
  /** The initiative a path follows, or the one the timeline opens on. */
  readonly outcome?: string;
  /** The page's picks: each open card, row, and bar carries a box for its acts on many items. */
  readonly picks?: Picks;
  /** A view of a list (VAN-3168): the list's tabs switch the look, so the bar shows no switch, and Ranked shows only this kind's items. */
  readonly view?: { readonly kind?: string };
  /** Told when the reader opens an initiative's path or goes back, so a page can keep it in its address. */
  readonly onOutcome?: (key: string | undefined) => void;
  /** On a map, the place opened to its initiatives (VAN-3126). */
  readonly place?: string;
  /** Told when the reader opens a place or goes back to every place. */
  readonly onPlace?: (id: string | undefined) => void;
  /** A page's own bar: the look bar joins it, so the page spends one row on controls. */
  readonly barAt?: HTMLElement;
  /** What the find opens on: words a key or a title holds, or a query in the words every list bar takes (VAN-3042). */
  readonly find?: string;
  /** Told when the reader changes the find, so a page can keep it in its address. */
  readonly onFind?: (text: string | undefined) => void;
  /** An item whose order sheet opens once the schedule is read: an initiative whole, a part from the top of its initiative (VAN-5063). */
  readonly start?: string;
  /** Told when that sheet closes, so a page can drop the start from its address and a reload opens no sheet. */
  readonly onStarted?: () => void;
}

function css(): void {
  if (document.getElementById('rm-css')) return;
  const style = h('style', undefined, RM_CSS + SC_CSS + IN_CSS);
  style.id = 'rm-css';
  document.head.appendChild(style);
}

/** How to read Initiatives, one press away. */
const INITIATIVES_HELP = 'Each line is an epic, numbered in its program\'s order. The meter shows what shipped; each dot is an open part, in the order its parts run. Press a dot to start that part from the top, with every part before it. Order it runs the whole epic as one order, a part at a time. A name opens what runs next, what shipped, and what crosses other work.';

/** The width a phone reads under, where the Schedule stacks its lanes. */
const PHONE = '(max-width: 760px)';
/** Where the page keeps whether the Schedule's shipped column is open. */
const SHIPPED_KEY = 'vantage.schedule.shipped';
/** How the reader last grouped Initiatives. */
const GROUP_KEY = 'vantage.initiatives.group';
const groupOf = (v: string | undefined): InitiativesGroup => INITIATIVES_GROUPS.find(([id]) => id === v)?.[0] ?? 'program';
const NO_SCHEDULE: ScheduleData = { now: new Date(0).toISOString(), programs: [], moves: [], times: '' };

export class RoadmapSurface {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  /** Beside the Schedule on a laptop: the lines ready to hand out, in view while the body scrolls. */
  private readonly dock: HTMLElement;
  private readonly sheet: HTMLElement;
  private readonly error: HTMLElement;
  private data: RoadmapData | undefined;
  /** What it draws now; the switch changes it. */
  private look: SurfaceLook;
  private sched: ScheduleData | undefined;
  private program: string | undefined;
  private words: Find | undefined;
  /** Counts the finds asked, so a query's keys that arrive after a newer find are dropped. */
  private finding = 0;
  /** The sheet open now is the start the page asked for. */
  private starting = false;
  /** It was taken down: a read that lands after opens nothing. */
  private shut = false;
  private phone = false;
  private readonly bar: LookBar | undefined;
  private scale: Scale | undefined;
  /** The initiative whose path is open, over the timeline. */
  private outcome: string | undefined;
  /** On a map, the place opened to its initiatives. */
  private opened: string | undefined;
  private readonly shelves = new Set<string>();
  private reading = 0;
  private openKey: string | undefined;
  /** What the last draw showed: a draw of the same thing is a newer copy, and keeps the reader's place. */
  private drawnAs: string | undefined;

  constructor(
    private readonly source: RoadmapSource,
    private readonly opts: SurfaceOptions,
  ) {
    css();
    // No bar of its own: the page around it names it and counts it, and the scale sits in the timeline's corner.
    this.el = h('div', 'rm');
    this.el.setAttribute('aria-label', opts.title ?? 'Roadmap');
    this.error = h('div', 'rm-said');
    this.body = h('div', 'rm-body');
    this.dock = h('aside', 'rm-dock');
    this.dock.hidden = true;
    this.dock.setAttribute('aria-label', 'Ready to start');
    const stage = h('div', 'rm-stage');
    stage.append(this.body, this.dock);
    this.sheet = h('aside', 'rm-sheet');
    this.sheet.hidden = true;
    // A panel over the page that keeps the page in reach: a dialog that is not modal.
    this.sheet.setAttribute('role', 'dialog');
    this.sheet.setAttribute('aria-label', 'Item');
    this.look = opts.look;
    const nudge = async (run: string, key: string): Promise<string | undefined> => (source.steer ? source.steer.nudge(run, nudgeText(key)) : 'This page cannot steer a builder.');
    this.bar = source.schedule && this.look !== 'lanes' && this.look !== 'flow' ? new LookBar({ look: (id) => this.switchTo(id), filter: (program, words) => void this.filter(program, words), nudge }, this.barLook(), { switch: !opts.view }) : undefined;
    const picks = opts.picks;
    this.unwatch = picks?.watch(() => syncPicks(this.el, picks));
    if (this.bar && opts.barAt) this.bar.joinInto(opts.barAt);
    if (opts.find) (this.bar?.find(opts.find), void this.filter(undefined, opts.find));
    if (opts.start) void this.start(opts.start);
    this.el.append(...(this.bar && !opts.barAt ? [this.bar.el] : []), this.error, stage, this.sheet);
    this.outcome = opts.look === 'timeline' ? opts.outcome : undefined;
    if (typeof matchMedia === 'function') {
      const phone = matchMedia(PHONE);
      this.phone = phone.matches;
      phone.addEventListener('change', () => ((this.phone = phone.matches), this.draw()));
    }
    const steer = source.steer;
    if (steer) {
      const self = this;
      installDrag(stage, {
        get data() {
          return self.sched ?? NO_SCHEDULE;
        },
        scroller: this.body,
        drop: (d) => this.drop(d),
      });
    }
    this.opened = opts.place;
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.sheet.hidden) this.closeSheet();
    });
    // The page's own Order act opens the picker, on a surface that may hand work out.
    if (source.steer && source.schedule) addEventListener(ORDER_EVENT, this.pickOrder);
  }

  /** Stops it: a read in flight is dropped, and it stops watching the picks and the page. */
  close(): void {
    this.shut = true;
    this.reading++;
    removeEventListener(ORDER_EVENT, this.pickOrder);
    this.unwatch?.();
    this.bar?.close();
    if (this.opts.barAt) this.bar?.el.remove();
  }

  private readonly unwatch: (() => void) | undefined;

  /** The page's picks, for a look's host, when it has them. */
  private pickOf(): { readonly picks?: Picks } {
    return this.opts.picks ? { picks: this.opts.picks } : {};
  }

  /** Whether it draws the builders' schedule, or a look of it. */
  private scheduled(): boolean {
    return (this.look === 'schedule' || this.look === 'ranked' || this.look === 'initiatives') && this.source.schedule !== undefined;
  }

  /** The look the switch marks: a path is the timeline opened on one initiative. */
  private barLook(): BarLook {
    return this.look === 'plan' || this.look === 'schedule' || this.look === 'ranked' || this.look === 'initiatives' ? this.look : 'timeline';
  }

  /** Switches the look, from the bar. */
  private switchTo(id: BarLook): void {
    if (id === this.barLook() && this.look !== 'path') return;
    this.look = id;
    this.outcome = undefined;
    this.drawnAs = undefined;
    this.closeSheet();
    this.bar?.show(id);
    this.opts.onLook?.(id);
    this.opts.onOutcome?.(undefined);
    this.body.scrollTo(0, 0);
    void this.load();
  }

  /** Reads what the look draws and draws it; a read that a newer one overtook is dropped. */
  async load(): Promise<void> {
    const n = ++this.reading;
    try {
      // The plan look's rows are the page's; the bar still reads the schedule, so what waits on the reader reads the same in every look.
      if (this.look === 'plan') {
        const d = this.source.schedule ? await this.source.schedule() : undefined;
        if (n !== this.reading) return;
        if (d) (this.sched = d, this.bar?.read(d, 'plan'));
        else this.bar?.readNow();
        this.bar?.explain(undefined);
        this.error.replaceChildren();
        this.body.replaceChildren();
        this.dock.hidden = true;
        return;
      }
      if (this.scheduled()) {
        const d = await this.source.schedule!();
        if (n !== this.reading) return;
        this.sched = d;
        this.bar?.read(d, this.barLook());
      } else {
        const data = await this.source.read(this.opened);
        if (n !== this.reading) return;
        this.data = data;
        this.bar?.readNow();
      }
      this.error.replaceChildren();
      this.draw();
    } catch (err) {
      if (n !== this.reading) return;
      this.say(err instanceof Error ? err.message : 'The items could not be read.');
    }
  }

  private say(text: string): void {
    this.error.replaceChildren(alertEl('bad', [text]));
  }

  private draw(): void {
    if (this.look === 'plan') return;
    if (this.scheduled()) return this.drawSchedule();
    this.dock.hidden = true;
    const data = this.data;
    if (!data) return;
    const timeline = (this.look === 'timeline' || this.look === 'schedule' || this.look === 'ranked' || this.look === 'initiatives') && this.outcome === undefined;
    if (timeline) this.scale ??= scaleFor(data);
    const as = `${this.outcome}\n${this.opened}\n${this.scale}`;
    const keep = as === this.drawnAs || !timeline ? { left: this.body.scrollLeft, top: this.body.scrollTop } : undefined;
    this.drawnAs = as;
    this.bar?.explain(undefined);
    const item = (k: string): void => this.item(k);
    const content =
      this.look === 'flow' && this.outcome === undefined
        ? renderFlow({ data, item })
        : this.look === 'lanes'
        ? renderLanes({ data, item, shelves: this.shelves, ...this.pickOf(), place: (k, lane, place) => void this.place(k, data.byHorizon ? lane : undefined, place), redraw: () => this.draw() })
        : timeline
          ? renderTimeline({ data, item, ...this.pickOf(), scale: this.scale ?? scaleFor(data), ...(keep ? { at: keep.left } : {}), open: (k) => this.follow(k), ...(data.byPlace ? { openPlace: (id: string) => void this.openPlace(id) } : {}), zoom: (step) => this.zoom(step), date: (k, s, e) => void this.date(k, s, e), scales: this.seg('Scale', SCALES, this.scale ?? scaleFor(data), (id) => ((this.scale = id), this.draw())) }, this.body)
          : renderPath({ data, item, ...((this.outcome ?? this.opts.outcome) ? { outcome: (this.outcome ?? this.opts.outcome)! } : {}), ...(this.look !== 'path' ? { back: () => this.follow(undefined) } : {}) });
    // An opened place keeps its way back to every place above its initiatives.
    const lane = this.opened !== undefined && timeline ? data.lanes.find((l) => l.id === this.opened) : undefined;
    // What is in flight comes first, in every look (VAN-3164).
    this.body.replaceChildren(...(this.opened !== undefined && timeline ? [this.placeBar(lane?.text ?? this.opened)] : []), ...(data.inFlight ? [renderFlight(data.inFlight, data.next ?? [], item)] : []), ...(data.pulse ? [renderPulse(data.pulse)] : []), content);
    if (keep) Object.assign(this.body, { scrollLeft: keep.left, scrollTop: keep.top });
    if (this.openKey) this.item(this.openKey);
  }

  /** Builders, Initiatives, or Ranked, under the reader's move, keeping where the reader scrolled. */
  private drawSchedule(): void {
    const d = this.sched;
    if (!d) return;
    const as = `${this.look}\n${this.phone}`;
    const keep = as === this.drawnAs ? { left: this.body.scrollLeft, top: this.body.scrollTop } : undefined;
    this.drawnAs = as;
    const kind = this.opts.view?.kind;
    const order = this.source.steer ? { place: (k: string, horizon: string | undefined, place: Place) => void this.place(k, horizon, place) } : {};
    const hand = this.source.steer ? { hand: (d: Exclude<Drop, { kind: 'refused' }>) => void this.drop(d) } : {};
    const open = recall(SHIPPED_KEY) === 'open';
    const shipped = { shippedOpen: open, toggleShipped: () => (remember(SHIPPED_KEY, open ? 'closed' : 'open'), this.drawSchedule()) };
    const host = { data: d, ...shipped, ...(this.program ? { program: this.program } : {}), ...(this.words ? { words: this.words } : {}), ...(kind ? { kind } : {}), ...this.pickOf(), ...order, ...hand, phone: this.phone, now: Date.parse(d.now), open: (k: string) => this.card(k) };
    if (this.look === 'initiatives') {
      this.bar?.explain(INITIATIVES_HELP);
      const lines = { data: d, ...(this.program ? { program: this.program } : {}), ...(this.words ? { words: this.words } : {}), ...(this.lineOpen ? { opened: this.lineOpen } : {}), toggle: (k: string) => ((this.lineOpen = this.lineOpen === k ? undefined : k), this.drawSchedule()), group: groupOf(recall(GROUP_KEY)), regroup: (g: InitiativesGroup) => (remember(GROUP_KEY, g), this.drawSchedule()) };
      this.body.replaceChildren(renderInitiatives(this.source.steer ? { ...lines, order: (p: string, k: string, upTo?: string) => this.order(p, k, upTo) } : lines));
    } else {
      this.bar?.explain(scheduleLegend(d, this.look === 'ranked'));
      this.body.replaceChildren(this.look === 'ranked' ? renderRanked(host) : renderSchedule(host));
    }
    const docked = this.look === 'schedule' && !this.phone ? renderDock(host) : undefined;
    const dockTop = keep ? this.dock.scrollTop : 0;
    this.dock.replaceChildren(...(docked ? [docked] : []));
    this.dock.hidden = !docked;
    this.dock.scrollTop = dockTop;
    if (keep) Object.assign(this.body, { scrollLeft: keep.left, scrollTop: keep.top });
    if (this.openKey) this.card(this.openKey);
  }

  /** The initiative opened to its lists, on Initiatives. */
  private lineOpen: string | undefined;

  /** Opens the order sheet for an initiative, whole or from its top up to a part (VAN-5063). */
  private order(program: string, stream: string, upTo?: string): void {
    const d = this.sched;
    const p = d?.programs.find((x) => x.id === program);
    const steer = this.source.steer;
    if (!d || !p || !steer) return;
    this.openKey = undefined;
    const send = async (ask: { readonly orders: string; readonly title: string; readonly goals: readonly string[] }): Promise<string | undefined> => {
      const why = await steer.handOut(ask.orders, ask.title, ask.goals);
      if (!why) void this.load();
      return why;
    };
    if (fillOrderSheet(this.sheet, d, p, stream, upTo, { send, close: () => this.closeSheet() })) return;
    this.closeSheet();
    this.say(`${stream} has no open part on this schedule.`);
  }

  /** Narrows the looks to a program and a find: words match a key or a title here, and a query is read by the hub into the keys it names. */
  private async filter(program: string | undefined, text: string | undefined): Promise<void> {
    this.program = program;
    this.opts.onFind?.(text);
    const ask = ++this.finding;
    if (!text || !readsAsQuery(text)) return ((this.words = text), this.draw());
    try {
      const keys = await this.source.find(text);
      if (ask !== this.finding) return;
      this.words = keys;
      this.error.replaceChildren();
    } catch (err) {
      if (ask !== this.finding) return;
      this.say(err instanceof Error ? err.message : 'The query could not be read.');
    }
    this.draw();
  }

  /** Opens the order sheet for one item: an initiative whole, a part from the top of its initiative up to it. */
  private async start(key: string): Promise<void> {
    const d = await this.withSchedule();
    if (!d || this.shut) return;
    const whole = d.programs.find((x) => x.streams.some((s) => s.key === key));
    const part = d.programs.find((x) => x.cards[key]?.stream);
    if (whole) this.order(whole.id, key);
    else if (part) this.order(part.id, part.cards[key]!.stream!, key);
    else this.say(`${key} has no open part a builder can take here.`);
    this.starting = !this.sheet.hidden;
    if (!this.starting) this.opts.onStarted?.();
  }

  /** Opens the sheet that picks an initiative to order, reading the schedule when the look has none. */
  private readonly pickOrder = (): void => {
    void this.withSchedule().then((d) => d && fillOrderPick(this.sheet, d, (p, k) => this.order(p, k), () => this.closeSheet()));
  };

  /** The schedule, read when the look has none; none when it cannot be read, said on the page. */
  private async withSchedule(): Promise<ScheduleData | undefined> {
    const read = this.source.schedule;
    if (!read) return undefined;
    try {
      return (this.sched ??= await read());
    } catch (err) {
      this.say(err instanceof Error ? err.message : 'The schedule could not be read.');
      return undefined;
    }
  }

  /** Opens the order sheet for an initiative from Timeline's sheet, reading the schedule when the look has none. */
  private async orderFrom(key: string): Promise<void> {
    const d = await this.withSchedule();
    if (!d) return;
    const p = d.programs.find((x) => x.streams.some((s) => s.key === key));
    if (!p) return this.say(`${key} is part of a larger epic, or has no open part a builder can take. Order it from Epics.`);
    this.order(p.id, key);
  }

  /** Opens a schedule card's sheet at once, then again with what the roadmap knows of the item. */
  private card(key: string): void {
    const d = this.sched;
    const found = d?.programs.flatMap((p) => (p.cards[key] ? [{ c: p.cards[key]!, p }] : []))[0];
    if (!d || !found) return this.closeSheet();
    const { c, p } = found;
    const lane = p.lanes.find((l) => l.cards.includes(key))?.title;
    const now = Date.parse(d.now);
    const again = this.openKey === key && !this.sheet.hidden;
    const top = again ? this.sheet.scrollTop : 0;
    this.openKey = key;
    const fill = (data: RoadmapData | undefined, reading: boolean): void => {
      if (this.openKey !== key) return;
      this.sheet.classList.remove('in-order');
      this.sheet.setAttribute('aria-label', 'Item');
      fillCardSheet(this.sheet, c, lane, now, () => this.closeSheet(), data, reading);
      this.sheet.scrollTop = top;
    };
    if (again && this.cardData) return fill(this.cardData, false);
    this.cardData = undefined;
    fill(undefined, true);
    this.source.one(key).then(
      (data) => ((this.cardData = data), fill(data, false)),
      () => fill(undefined, false),
    );
  }

  /** What the roadmap knows of the item whose card sheet is open. */
  private cardData: RoadmapData | undefined;

  /** Makes a drop on the schedule, then reads again; says why when the hub refuses. */
  private async drop(d: Exclude<Drop, { kind: 'refused' }>): Promise<void> {
    // A part in the middle opens the start from the top, and writes nothing yet.
    if (d.kind === 'start') return this.startFromTop(d.key, d.stream);
    const steer = this.source.steer;
    const why =
      d.kind === 'place'
        ? await this.source.place(d.key, d.horizon, d.place)
        : !steer
          ? 'This page cannot steer the work.'
          : d.kind === 'goal'
            ? ((await steer.moveGoal(d.key, d.from, d.to)) ?? (d.place ? await this.source.place(d.key, undefined, d.place) : undefined))
            : await steer.handOut(d.orders, d.title, d.goals, d.from);
    await this.load();
    if (why) this.say(why);
  }

  /** Opens the start from the top for a part in the middle (VAN-5063 point 2). */
  private startFromTop(key: string, stream: string): void {
    const p = this.sched?.programs.find((x) => x.cards[key]);
    if (p) this.order(p.id, stream, key);
  }

  /** Opens an initiative's path over the timeline, or goes back to the timeline. */
  private follow(key: string | undefined): void {
    this.outcome = key;
    this.opts.onOutcome?.(key);
    this.body.scrollTo(0, 0);
    this.draw();
  }

  /** Steps the scale, from the navigator: -1 shows more days, 1 fewer. */
  private zoom(step: -1 | 1): void {
    const now = SCALES.findIndex((s) => s.id === (this.scale ?? (this.data ? scaleFor(this.data) : 'month')));
    const next = SCALES[Math.min(SCALES.length - 1, Math.max(0, now - step))];
    if (!next) return;
    this.scale = next.id;
    this.draw();
  }

  /** Sets an item's plan from the tray, then reads again. */
  private async date(key: string, start: string, end: string): Promise<void> {
    const why = await this.source.date(key, start, end);
    if (why) return this.say(why);
    await this.load();
  }

  /** Opens a place of a map to its initiatives, or goes back to every place. */
  private async openPlace(id: string | undefined): Promise<void> {
    this.opened = id;
    this.outcome = undefined;
    this.scale = undefined;
    this.opts.onPlace?.(id);
    this.opts.onOutcome?.(undefined);
    this.body.scrollTo(0, 0);
    await this.load();
  }

  private placeBar(name: string): HTMLElement {
    const bar = h('div', 'rm-path-head rm-place');
    const back = h('button', 'rm-back', '← Whole map');
    back.type = 'button';
    back.addEventListener('click', () => void this.openPlace(undefined));
    const title = h('div', 'rm-path-title');
    title.appendChild(h('b', undefined, name));
    bar.append(back, title);
    return bar;
  }

  private seg<T extends string>(label: string, options: readonly { readonly id: T; readonly text: string }[], on: T, pick: (id: T) => void): HTMLElement {
    const seg = h('div', 'rm-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', label);
    for (const o of options) {
      const b = h('button', undefined, o.text);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(o.id === on));
      b.addEventListener('click', () => pick(o.id));
      seg.appendChild(b);
    }
    return seg;
  }

  private item(key: string): void {
    const i = this.data?.items.find((x) => x.key === key);
    if (!i || !this.data) return this.closeSheet();
    const top = this.openKey === key && !this.sheet.hidden ? this.sheet.scrollTop : 0;
    this.openKey = key;
    this.sheet.classList.remove('in-order');
    this.sheet.setAttribute('aria-label', 'Item');
    fillSheet(this.sheet, i, this.data, () => this.closeSheet(), this.movesOf(i));
    // An initiative orders whole from its sheet too (VAN-3180 point 7).
    if (this.source.steer && this.source.schedule && isOpen(i) && !i.parent && i.parts.total > i.parts.done) {
      const go = h('button', 'sc-act primary rm-order', 'Order it');
      go.type = 'button';
      go.addEventListener('click', () => void this.orderFrom(i.key));
      this.sheet.querySelector('.rm-open')?.before(go) ?? this.sheet.appendChild(go);
    }
    this.sheet.scrollTop = top;
  }

  /** For a person who writes the workspace: up and down among the open items of its lane, and to another horizon. */
  private movesOf(i: RoadmapItem): SheetMoves | undefined {
    const data = this.data;
    if (!data?.author || !isOpen(i)) return undefined;
    const lane = data.items.filter((x) => x.lane === i.lane && isOpen(x));
    const n = lane.findIndex((x) => x.key === i.key);
    const before = lane[n - 1];
    const after = lane[n + 1];
    return {
      ...(before ? { up: () => void this.place(i.key, undefined, { before: before.key }) } : {}),
      ...(after ? { down: () => void this.place(i.key, undefined, { after: after.key }) } : {}),
      lanes: data.byHorizon ? data.lanes.filter((l) => l.id !== i.lane).map((l) => ({ text: l.text, go: () => void this.place(i.key, l.id, 'last') })) : [],
    };
  }

  private closeSheet(): void {
    if (this.starting) ((this.starting = false), this.opts.onStarted?.());
    this.openKey = undefined;
    this.sheet.classList.remove('in-order');
    this.sheet.setAttribute('aria-label', 'Item');
    this.sheet.hidden = true;
  }

  private async place(key: string, lane: string | undefined, place: Place): Promise<void> {
    const why = await this.source.place(key, lane, place, this.data?.lineup);
    if (why) return this.say(why);
    await this.load();
  }
}
