/**
 * The tracking tasks an agent runs on a loaded hub (VAN-0001), each timed
 * through the agent door as a person's own token calls it: take an item
 * from the queue, claim it, read it, move it, finish it, read a program,
 * read a forecast and a kind's flow, write a document and patch one line
 * of it, and the push to the catalog after a change. Each answer is also held to the size its budget allows
 * (VAN-0002): an answer past its budget fails the task, whatever its time.
 */
import { BUDGET } from '../../../packages/mcp/src/index.ts';
import type { Copy } from './copy.ts';
import type { Loaded } from './load.ts';
import type { Catalog } from './catalog.ts';

export interface TaskResult {
  readonly name: string;
  readonly runs: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
  /** The largest answer, in characters, and the budget it is held to. */
  readonly chars: number;
  readonly budget: number;
  readonly failures: readonly string[];
}

const pct = (xs: readonly number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]! : NaN;
};

/** One agent's MCP door into the hub, timing each call. */
export class Door {
  private id = 0;
  constructor(
    private readonly hub: string,
    private readonly token: string,
    private readonly run: string,
  ) {}

  async call(name: string, args: unknown): Promise<{ text: string; ms: number; error: boolean }> {
    const t0 = performance.now();
    const res = await fetch(`${this.hub}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'x-vantage-run': this.run }, body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method: 'tools/call', params: { name, arguments: args } }) });
    const raw = await res.text();
    const ms = performance.now() - t0;
    const json = raw.trimStart().startsWith('{') ? raw : (raw.split('\n').find((l) => l.startsWith('data:')) ?? '').slice(5);
    const r = JSON.parse(json) as { result?: { content: { text?: string }[]; isError?: boolean }; error?: { message: string } };
    return { text: r.result ? r.result.content.map((c) => c.text ?? '').join('\n') : (r.error?.message ?? raw), ms, error: !r.result || r.result.isError === true };
  }
}

interface Sample {
  ms: number;
  chars: number;
  failure?: string;
}

function result(name: string, budget: number, samples: readonly Sample[]): TaskResult {
  const ms = samples.map((s) => s.ms);
  const chars = Math.max(0, ...samples.map((s) => s.chars));
  const failures = samples.flatMap((s) => (s.failure ? [s.failure] : []));
  if (chars > budget) failures.push(`answered ${chars} characters, over its budget of ${budget}`);
  return { name, runs: samples.length, p50: pct(ms, 50), p95: pct(ms, 95), max: Math.max(...ms), chars, budget, failures: [...new Set(failures)].slice(0, 5) };
}

async function sample(door: Door, name: string, args: unknown, refuse?: RegExp): Promise<Sample> {
  const r = await door.call(name, args);
  const failed = r.error || (refuse?.test(r.text) ?? false);
  return { ms: r.ms, chars: r.text.length, ...(failed ? { failure: r.text.split('\n')[0]!.slice(0, 200) } : {}) };
}

export interface Subjects {
  /** Open items of the largest work kind, delegated so the queue offers them, one per run. */
  readonly open: readonly string[];
  /** The scope that most items serve, for the program read. */
  readonly scope: string;
  /** The roadmap item with the most parts under it, and its kind. */
  readonly roadmap: string;
  readonly kind: string;
}

/** Picks what the tasks act on from the loaded copy: the busiest kind, scope, and roadmap item. */
export function subjects(copy: Copy, loaded: Loaded, runs: number): Subjects {
  const count = <T>(xs: readonly T[]): T => [...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<T, number>())].sort((a, b) => b[1] - a[1])[0]![0];
  const roadmapKinds = new Set(copy.kinds.filter((k) => k.definition.root === 'roadmap-item').map((k) => k.prefix));
  const work = copy.items.filter((i) => !roadmapKinds.has(i.kind) && copy.kinds.find((k) => k.prefix === i.kind)?.definition.root === 'work-item');
  const kind = count(work.map((i) => i.kind));
  const open = work.filter((i) => i.kind === kind && i.state === copy.kinds.find((k) => k.prefix === kind)!.definition.states[0]!.id && !i.holders.length);
  const keys = loaded.keys.flatMap((m) => open.map((i) => m.get(i.key)!)).filter(Boolean).slice(0, runs);
  const parts = new Map<string, number>();
  for (const i of copy.items) for (const l of i.links) if (l.rel === 'part-of' && roadmapKinds.has(l.target.slice(0, l.target.lastIndexOf('-')))) parts.set(l.target, (parts.get(l.target) ?? 0) + 1);
  const top = [...parts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? copy.items.find((i) => roadmapKinds.has(i.kind))!.key;
  const scope = count(copy.items.flatMap((i) => (i.scope ? [i.scope] : [])));
  return { open: keys, scope, roadmap: loaded.keys[0]!.get(top)!, kind };
}

/** Runs every task `runs` times and the catalog push `pushes` times; `due` answers when each catalog push the hub queued became due, as Date.now(). */
export async function runTasks(door: Door, s: Subjects, catalog: Catalog | undefined, runs: number, pushes: number, due: () => Promise<number[]>, log: (line: string) => void): Promise<TaskResult[]> {
  const out: TaskResult[] = [];
  const queue: Sample[] = [];
  for (let i = 0; i < runs; i++) queue.push(await sample(door, 'vantage_tool', { tool: 'vantage_queue', arguments: { limit: 5 } }));
  out.push(result('queue: what an agent may pick up', BUDGET.answerChars, queue));

  const claim: Sample[] = [];
  const read: Sample[] = [];
  const move: Sample[] = [];
  const finish: Sample[] = [];
  for (const key of s.open) {
    claim.push(await sample(door, 'vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: key, claim: true }] } }, /refused|claimed by (?!you)/));
    read.push(await sample(door, 'vantage_read', { addresses: [key] }));
    move.push(await sample(door, 'vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: key, move: 'doing' }] } }, /refused/));
    finish.push(await sample(door, 'vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: key, finish: { move: 'done', summary: 'Done in the bench.', proof: ['commit 0000000'] } }] } }, /refused/));
  }
  out.push(result('claim an item', BUDGET.answerChars, claim));
  out.push(result('read the item it claimed', BUDGET.readChars, read));
  out.push(result('move it to doing', BUDGET.answerChars, move));
  out.push(result('finish it', BUDGET.answerChars, finish));
  log(`tasks: worked ${s.open.length} items`);

  const program: Sample[] = [];
  for (let i = 0; i < runs; i++) program.push(await sample(door, 'vantage_read', { addresses: [`program/${s.scope}`] }));
  out.push(result('program read: the busiest scope', BUDGET.programChars, program));

  const forecast: Sample[] = [];
  const flow: Sample[] = [];
  for (let i = 0; i < runs; i++) {
    forecast.push(await sample(door, 'vantage_read', { addresses: [`${s.roadmap}#forecast`] }));
    flow.push(await sample(door, 'vantage_outline', { address: `${s.kind}#flow` }));
  }
  out.push(result('forecast: the largest roadmap item', BUDGET.readChars, forecast));
  out.push(result("forecast: the busiest kind's flow", BUDGET.outlineChars, flow));

  // A document of twenty pages, each naming a box of another document, in the person's own workspace.
  const PAGES = 20;
  const book = (title: string) => `title: ${title}\nviews:\n${Array.from({ length: PAGES }, (_, i) => `  - id: p${i}\n    kind: doc\n    title: Page ${i}\n    file: pages/p${i}.md\n`).join('')}`;
  await door.call('vantage_write', { writes: Array.from({ length: PAGES }, (_, i) => ({ address: `~/bench-note-${i}`, text: `title: Note ${i}\nnodes:\n  - id: box\n    name: Box ${i}\n` })) });
  const made = await door.call('vantage_write', { writes: [{ address: '~/bench-book', text: book('Bench book') }, ...Array.from({ length: PAGES }, (_, i) => ({ address: `~/bench-book/pages/p${i}.md`, text: `# Page ${i}\n\nThe order goes through [[bench-note-${i}>box]].\n\nLine ${i} ends here.\n` }))] });
  if (made.error) log(`write: the bench book was refused: ${made.text.split('\n')[0]}`);
  const write: Sample[] = [];
  const patch: Sample[] = [];
  for (let i = 0; i < runs; i++) {
    write.push(await sample(door, 'vantage_write', { writes: [{ address: '~/bench-book', text: book(`Bench book ${i + 1}`) }] }, /not saved|refused/));
    patch.push(await sample(door, 'vantage_patch', { edits: [{ address: '~/bench-book/pages/p3.md', old: i % 2 ? 'Line three ends' : 'Line 3 ends', new: i % 2 ? 'Line 3 ends' : 'Line three ends' }] }, /not saved|refused/));
  }
  out.push(result('write: a document of twenty pages', BUDGET.answerChars, write));
  out.push(result('patch: one line of one of its pages', BUDGET.answerChars, patch));

  if (catalog) {
    const push: Sample[] = [];
    await catalog.settled();
    const before = catalog.pushes().length;
    for (let i = 0; i < pushes; i++) {
      const key = s.open[i % s.open.length]!;
      const t0 = performance.now();
      const sent = Date.now();
      await door.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: key, note: `Push ${i + 1}.` }, { item: key, move: 'doing', note: 'Reopened in the bench.' }] } });
      const commit = await catalog.nextCommit(sent, 60_000);
      push.push(commit ? { ms: performance.now() - t0, chars: 0 } : { ms: 60_000, chars: 0, failure: 'no push reached the catalog in 60 s' });
      await catalog.settled();
    }
    out.push(result('catalog push: a change, until the catalog commits it', Infinity, push));
    // The push itself: from when the hub's job became due (a few seconds after the change, so a burst pushes once) to the catalog's commit.
    const own = catalog.pushes().slice(before);
    const dues = await due();
    const work = own.flatMap((p) => {
      const d = dues.filter((t) => t <= p.at).sort((a, b) => b - a)[0];
      return d === undefined ? [] : [{ ms: p.at - d, chars: 0 }];
    });
    out.push({ ...result('catalog push: from due to committed', Infinity, work), name: `catalog push: from due to committed (${own.at(-1)?.entities ?? 0} entities)` });
  }
  return out;
}
