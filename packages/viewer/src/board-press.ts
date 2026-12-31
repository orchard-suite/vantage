/**
 * One press on a whiteboard, followed to its end (VAN-3056): moving marks,
 * sizing one, choosing those a drag sweeps over, laying a new one, and
 * drawing an arrow. Each shows where it stands as the hand moves, and
 * becomes one act when it lets go. Escape ends it with nothing done.
 */
import { RULES } from '@vantage/layout/style';
import type { BoardOp } from '@vantage/model/resolved';
import type { App } from './app.ts';
import type { Board } from './board.ts';
import { between, meets, middle, type BoardStage, type Place, type Spot } from './board-stage.ts';
import { DRAG_MIN } from './cite-pick.ts';
import { h } from './dom.ts';

/** Marks land on, and move by, whole steps of this many pixels, so rows line up without trying. */
const SNAP = 4;
export const snap = (n: number): number => Math.round(n / SNAP) * SNAP;

export interface PressHost {
  readonly app: App;
  readonly board: Board;
  readonly stage: BoardStage;
  readonly chosen: () => ReadonlySet<string>;
  readonly choose: (ids: Iterable<string>) => void;
  /** The controls follow what moved. */
  readonly place: () => void;
}

export class Presses {
  readonly area = h('div', 'v-board-area');
  readonly wire = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  /** The press under way: ends it, saving nothing, or puts it back over a picture drawn again. */
  under: { readonly cancel: () => void; readonly again?: () => void } | undefined;
  /** A drag just ended, so the click its release makes is no press on what lies there. */
  ended = false;

  constructor(private readonly host: PressHost) {
    this.wire.setAttribute('class', 'v-hands-wire');
    this.wire.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
  }

  /** `go` hears the press move once it is a drag; `done` hears where it ended, and whether it moved. */
  private follow(e: PointerEvent, go: (m: PointerEvent) => void, done: (u: PointerEvent, moved: boolean) => void, again?: () => void): void {
    const { app, board, place } = this.host;
    const life = new AbortController();
    let far = false;
    const stop = (): void => {
      life.abort();
      this.under = undefined;
      app.root.classList.remove('v-board-dragging');
      this.area.classList.remove('show');
      this.wire.classList.remove('show');
    };
    const cancel = (): void => {
      stop();
      board.show(undefined);
    };
    this.under = { cancel, ...(again ? { again } : {}) };
    const o = { signal: life.signal };
    window.addEventListener('pointermove', (m) => {
      if (!far && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < DRAG_MIN) return;
      far = true;
      app.root.classList.add('v-board-dragging');
      go(m);
      place();
    }, o);
    window.addEventListener('pointercancel', cancel, o);
    window.addEventListener('pointerup', (u) => {
      stop();
      this.ended = far;
      if (far) setTimeout(() => (this.ended = false), 0);
      done(u, far);
      place();
    }, o);
  }

  private spot(e: PointerEvent): Spot {
    return this.host.stage.spot(e.clientX, e.clientY);
  }

  /** Moves the marks chosen, by one of them. */
  move(mark: string, e: PointerEvent, done: (dx: number, dy: number) => void): void {
    const { board, stage, chosen, choose } = this.host;
    const from = this.spot(e), at = board.mark(mark)?.at;
    if (!at) return;
    let [dx, dy] = [0, 0];
    const again = (): void => stage.shift(board.now, chosen(), dx, dy);
    this.follow(e, (m) => {
      if (!chosen().has(mark)) choose(e.shiftKey ? [...chosen(), mark] : [mark]);
      const to = this.spot(m);
      [dx, dy] = [snap(at[0] + to.x - from.x) - at[0], snap(at[1] + to.y - from.y) - at[1]];
      again();
    }, (_, moved) => moved && (dx || dy) && done(dx, dy), again);
  }

  /** Chooses every mark a drag over empty board meets, beside those chosen before. */
  sweep(e: PointerEvent): void {
    const { board, stage, chosen, choose } = this.host;
    const from = this.spot(e), was = [...chosen()];
    this.follow(e, (m) => this.frame(between(from, this.spot(m))), (u, moved) => {
      if (!moved) return;
      const swept = between(from, this.spot(u));
      choose([...was, ...board.now.marks.flatMap((m) => {
        const p = stage.place(m.id);
        return p && meets(p, swept) ? [m.id] : [];
      })]);
    });
  }

  /** Where a new mark goes: a point, and the size it was drawn at when it was drawn. */
  lay(e: PointerEvent, done: (at: Spot, drawn: Place | undefined) => void): void {
    const from = this.spot(e);
    this.follow(e, (m) => this.frame(between(from, this.spot(m))), (u, moved) => done(from, moved ? between(from, this.spot(u)) : undefined));
  }

  /** Sizes a mark by its corner, drawn again as it goes. */
  size(id: string, e: PointerEvent): void {
    const { board, stage } = this.host;
    const mark = board.mark(id), was = stage.place(id);
    if (!mark || !was) return;
    const { min } = RULES.board;
    let to: BoardOp[] = [];
    this.follow(e, (m) => {
      const p = this.spot(m);
      const w = Math.max(min.w, snap(p.x - was.x));
      // A picture keeps its shape.
      const tall = mark.picture === undefined ? Math.max(min.h, snap(p.y - was.y)) : Math.round((w * was.h) / was.w);
      to = [{ op: 'set', id, to: { size: [w, tall] } }];
      board.show(to);
    }, (_, moved) => moved && board.act(to));
  }

  /** Draws an arrow from a mark or a point to where the press ends; `done` hears its end, or nothing when it went nowhere. */
  pull(from: string | Spot, e: PointerEvent, done: (to: string | Spot | undefined) => void): void {
    const { app, stage } = this.host;
    const start = typeof from === 'string' ? stage.place(from) : { ...from, w: 0, h: 0 };
    if (!start) return;
    const at = middle(start);
    const over = (m: PointerEvent): string | undefined => {
      const id = stage.markAt(m.clientX, m.clientY);
      return id === from ? undefined : id;
    };
    this.follow(e, (m) => {
      const room = app.main.getBoundingClientRect(), p = stage.screen({ ...at, w: 0, h: 0 });
      this.wire.firstElementChild!.setAttribute('d', `M${p.left - room.left} ${p.top - room.top}L${m.clientX - room.left} ${m.clientY - room.top}`);
      this.wire.classList.add('show');
      const to = over(m), place = to === undefined ? undefined : stage.place(to);
      if (place) this.frame(place);
      else this.area.classList.remove('show');
    }, (u, moved) => done(moved ? (over(u) ?? this.spot(u)) : undefined));
  }

  private frame(p: Place): void {
    const room = this.host.app.main.getBoundingClientRect(), r = this.host.stage.screen(p);
    Object.assign(this.area.style, { left: `${r.left - room.left}px`, top: `${r.top - room.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    this.area.classList.add('show');
  }
}
