/**
 * What this browser knows of one whiteboard (VAN-3056): the newest saved
 * board it has seen, and the acts a hand made since that the hub has not
 * taken yet. The board on the stage is always the first with the second
 * laid over it, so a save by someone else never takes back what a person
 * just did, and what they did is never sent twice.
 */
import { applyBoard, type BoardOp, type BoardState } from '@vantage/model/resolved';

/** What puts a board back as it was before some acts. A mark brought forward stays forward. */
export function undoOf(before: BoardState, ops: readonly BoardOp[]): BoardOp[] {
  const out: BoardOp[] = [];
  let board = before;
  for (const op of ops) {
    const back: BoardOp[] = [];
    if (op.op === 'add') {
      const was = board.marks.find((m) => m.id === op.mark.id);
      back.push(was ? { op: 'add', mark: was } : { op: 'drop', ids: [op.mark.id] });
    } else if (op.op === 'arrow') {
      const was = board.arrows.find((a) => a.id === op.arrow.id);
      back.push(was ? { op: 'arrow', arrow: was } : { op: 'drop', ids: [op.arrow.id] });
    } else if (op.op === 'set') {
      const was = board.marks.find((m) => m.id === op.id) as Readonly<Record<string, unknown>> | undefined;
      if (was) back.push({ op: 'set', id: op.id, to: Object.fromEntries(Object.keys(op.to).map((k) => [k, was[k] ?? null])) });
    } else if (op.op === 'drop') {
      const after = applyBoard(board, [op]);
      for (const mark of board.marks) if (!after.marks.some((m) => m.id === mark.id)) back.push({ op: 'add', mark });
      for (const arrow of board.arrows) if (!after.arrows.some((a) => a.id === arrow.id)) back.push({ op: 'arrow', arrow });
    }
    out.unshift(...back);
    board = applyBoard(board, [op]);
  }
  return out;
}

interface Act {
  readonly ops: readonly BoardOp[];
  readonly back: readonly BoardOp[];
}

export class BoardBook {
  /** Versions this board has moved past: a slow answer that brings one back is old news. */
  private readonly past = new Set<string>();
  private sent: BoardOp[] = [];
  private waiting: Act[] = [];
  private readonly done: Act[] = [];
  private shown: BoardState | undefined;

  constructor(private version: string | undefined, private base: BoardState) {}

  /** The board as this person has it now. */
  get now(): BoardState {
    return (this.shown ??= applyBoard(this.base, this.unsaved));
  }

  /** Everything done here is saved. */
  get settled(): boolean {
    return !this.sent.length && !this.waiting.length;
  }

  /** Every act the hub has not said it took, on its way or waiting. */
  get unsaved(): readonly BoardOp[] {
    return [...this.sent, ...this.waiting.flatMap((a) => a.ops)];
  }

  act(ops: readonly BoardOp[]): void {
    if (!ops.length) return;
    this.waiting.push({ ops, back: undoOf(this.now, ops) });
    this.shown = undefined;
  }

  /** Takes back the last act; one not sent yet is never sent. */
  undo(): boolean {
    // An undo that still waits to be sent is no act of its own to take back.
    const last = this.waiting.findLastIndex((a) => a.back.length);
    if (last >= 0) {
      this.waiting.splice(last, 1);
      this.shown = undefined;
      return true;
    }
    const saved = this.done.pop();
    if (!saved) return false;
    if (saved.back.length) this.waiting.push({ ops: saved.back, back: [] });
    this.shown = undefined;
    return true;
  }

  /** The acts to send now; none while others are on their way. */
  take(): readonly BoardOp[] | undefined {
    if (this.sent.length || !this.waiting.length) return undefined;
    this.done.push(...this.waiting.filter((a) => a.back.length));
    this.sent = this.waiting.flatMap((a) => a.ops);
    this.waiting = [];
    return this.sent;
  }

  /** The hub took what was sent; `board` is the whole board as saved. */
  saved(version: string, parent: string | null | undefined, board: BoardState): void {
    this.sent = [];
    if (parent) this.past.add(parent);
    this.move(version, board);
  }

  /** What was sent did not arrive, so it waits again; refused, it is let go. */
  failed(refused: boolean): void {
    if (!refused) this.waiting.unshift({ ops: this.sent, back: [] });
    this.sent = [];
    this.shown = undefined;
  }

  /** A version from the hub: takes it when it is not one this board has moved past. */
  learn(version: string | undefined, board: BoardState): void {
    if (version === undefined || version === this.version || !this.past.has(version)) this.move(version, board);
  }

  private move(version: string | undefined, board: BoardState): void {
    if (this.version !== undefined && this.version !== version) this.past.add(this.version);
    this.version = version;
    this.base = board;
    this.shown = undefined;
  }
}
