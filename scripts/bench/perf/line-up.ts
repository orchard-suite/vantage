/**
 * The shared host's line held the way the runtime's leader holds it
 * (ORC-0077, "The conversation is the line's unit"), so the bench loads the
 * line as it is ridden. Order matters only inside one conversation, so what
 * the host says waits in a lane for each conversation, and several lanes go
 * up side by side, each lane on one batch at a time so its frames land in
 * order, a few batches at once. While a lane waits, the pieces of one
 * answer's text that follow each other merge into one frame, once the hub
 * says it takes them merged. The hello goes up alone, before anything else.
 * A command's reply goes up in its conversation's lane, in order with its
 * events. A batch the hub did not take goes again, ahead of what came since.
 * Batches go to each web process in turn, as a load balancer in front of
 * the hub spreads them; the commands come down from the first.
 */
import { eventData, parseCommand, type Wire } from '../../../packages/host/src/index.ts';

/** How many batches go up at once, the most lines one carries, and how long the line may be quiet before a beat goes up. */
const AT_ONCE = 4;
const MOST = 500;
const BEAT_MS = 15_000;
const RETRY_MS = 200;
const MERGED = 'merged';

/** Where each chat's message is on its way to its first piece, by conversation: when it was sent, its command came down, the host wrote the piece, the piece went up, and the hub took it. */
export interface Legs {
  send: number;
  /** The commands that came down for the conversation before its first piece, in order, each with when. */
  readonly commands: { readonly do: string; readonly at: number }[];
  command?: number;
  first?: number;
  up?: number;
  taken?: number;
}
export const legs = new Map<string, Legs>();

interface Piece {
  readonly turn: string;
  readonly block: number;
  readonly from: number;
  n: number;
  delta: string;
}

interface Waiting {
  readonly raw: string;
  readonly conversation: string;
  readonly piece?: Piece;
}

const lineOf = (w: Waiting): string => (w.piece && w.piece.from !== w.piece.n ? JSON.stringify({ conversation: w.conversation, n: w.piece.n, from: w.piece.from, event: { kind: 'text', turn: w.piece.turn, block: w.piece.block, delta: w.piece.delta } }) : w.raw);

interface Lane {
  readonly conversation: string;
  lines: Waiting[];
  flying: boolean;
}

/** Holds the host's line to the hub at `url` as its shared host, until `signal`. */
export async function holdLine(o: { readonly urls: readonly string[]; readonly token: string; readonly start: () => Wire; readonly signal: AbortSignal; readonly log: (line: string) => void }): Promise<void> {
  const route = (url: string): string => `${url.replace(/\/+$/, '')}/api/v1/shared-host/frames`;
  const at = route(o.urls[0]!);
  let turn = 0;
  const auth = { authorization: `Bearer ${o.token}` };
  const wire = o.start();
  const lanes = new Map<string, Lane>();
  const replies = new Map<string, string>();
  let merges = false;
  let flying = 0;
  let quietSince = Date.now();
  let failed: string | undefined;

  const add = (line: string): void => {
    const f = JSON.parse(line) as { re?: string; conversation?: string; n?: number; from?: number; event?: { kind?: string; turn?: string; block?: number; delta?: string } };
    let conversation = f.conversation ?? '';
    if (f.re !== undefined) {
      conversation = replies.get(f.re) ?? '';
      replies.delete(f.re);
    }
    const lane = lanes.get(conversation) ?? lanes.set(conversation, { conversation, lines: [], flying: false }).get(conversation)!;
    const e = f.event;
    const leg = legs.get(conversation);
    if (e?.kind === 'text' && leg?.command !== undefined && leg.first === undefined) leg.first = performance.now();
    if (e?.kind === 'text' && (f.n ?? 0) > 0 && e.block !== undefined) {
      const from = f.from ?? f.n!;
      const last = lane.lines.at(-1)?.piece;
      if (merges && last && last.turn === e.turn && last.block === e.block && last.n + 1 === from) {
        last.n = f.n!;
        last.delta += e.delta ?? '';
        return;
      }
      lane.lines.push({ raw: line, conversation, piece: { turn: e.turn ?? '', block: e.block, from, n: f.n!, delta: e.delta ?? '' } });
      return;
    }
    lane.lines.push({ raw: line, conversation });
  };

  /** The next batch: the lines that name no conversation alone, once nothing else flies; else every lane with none on its way, oldest first. */
  const take = (): Lane[] | undefined => {
    const loose = lanes.get('');
    if (loose && (loose.lines.length || loose.flying)) return loose.flying || [...lanes.values()].some((l) => l.flying) ? undefined : [loose];
    const out: Lane[] = [];
    let room = MOST;
    for (const l of lanes.values()) {
      if (room <= 0) break;
      if (l.flying || !l.lines.length) continue;
      out.push(l);
      room -= Math.min(room, l.lines.length);
    }
    return out.length ? out : undefined;
  };

  const send = (taken: Lane[]): void => {
    let room = MOST;
    const parts = taken.map((l) => {
      const n = Math.min(room, l.lines.length);
      room -= n;
      l.flying = true;
      return l.lines.splice(0, n);
    });
    flying++;
    quietSince = Date.now();
    const going = taken.map((l) => legs.get(l.conversation)).filter((l): l is Legs => l?.first !== undefined && l.up === undefined);
    for (const l of going) l.up = performance.now();
    const lines = parts.flat().map(lineOf);
    void fetch(route(o.urls[turn++ % o.urls.length]!), { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ lines }), signal: o.signal })
      .then(async (res) => {
        const text = await res.text();
        if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 160)}`);
        merges = ((JSON.parse(text) as { takes?: string[] }).takes ?? []).includes(MERGED);
        failed = undefined;
        for (const l of going) l.taken ??= performance.now();
        return true;
      })
      .catch((err: Error) => {
        if (!o.signal.aborted && failed === undefined) o.log(`line: the hub did not take ${lines.length} lines: ${err.message}`);
        failed = err.message;
        return false;
      })
      .then((ok) => {
        taken.forEach((l, i) => {
          l.flying = false;
          if (!ok) l.lines = [...parts[i]!, ...l.lines];
          const leg = legs.get(l.conversation);
          if (!ok && leg && leg.taken === undefined) delete leg.up;
          if (!l.lines.length) lanes.delete(l.conversation);
        });
        flying--;
        if (ok) pump();
        else setTimeout(pump, RETRY_MS);
      });
  };

  const pump = (): void => {
    if (o.signal.aborted) return;
    while (flying < AT_ONCE) {
      const taken = take();
      if (!taken) return;
      send(taken);
    }
  };

  const beat = setInterval(() => {
    if (flying === 0 && Date.now() - quietSince >= BEAT_MS) send([]);
  }, 1000);

  const up = (async () => {
    for await (const line of wire.lines) {
      add(line);
      queueMicrotask(pump);
    }
  })();

  // The hub's commands, as server-sent events; the line opens again when it drops.
  try {
    while (!o.signal.aborted) {
      try {
        const res = await fetch(at, { headers: { ...auth, accept: 'text/event-stream' }, signal: o.signal });
        if (!res.ok || !res.body) throw new Error(`${res.status} ${(await res.text()).slice(0, 160)}`);
        for await (const frame of eventData(res.body)) {
          const c = parseCommand(frame);
          if (c) {
            replies.set(c.id, c.conversation);
            const l = legs.get(c.conversation);
            if (l && l.first === undefined) l.commands.push({ do: c.do, at: performance.now() });
            if (l && l.command === undefined) l.command = performance.now();
          }
          wire.send(frame);
        }
      } catch (err) {
        if (o.signal.aborted) break;
        o.log(`line: the commands' stream dropped: ${(err as Error).message.slice(0, 160)}`);
        await Bun.sleep(RETRY_MS);
      }
    }
  } finally {
    clearInterval(beat);
    await wire.close();
    await up;
  }
}
