/**
 * Running now (VANW-7614): what stands on Sprout's servers this minute and
 * what fills first. Each node as a picture of its boxes, who is in each, how
 * the day went, and how people's own computers do. It reads what the shared
 * host and Tender last told (sprout/room/), shows an admin who and what
 * kind, and never a chat's title or words. A builder's item is named only to
 * an admin who may open it.
 */
import type { RoomBox } from '@vantage/host/contract';
import { accessibleWorkspaces } from '../../authz.ts';
import { dayOf, dayStart, minuteText, atText } from '../../day.ts';
import { computersNow, type OwnComputer } from '../../sprout/room/computers.ts';
import { freeOn, fits, leaner } from '../../sprout/room/fit.ts';
import { roomNow, sawNodes, slotsSince, waiting, type KeptRoom, type Slot } from '../../sprout/room/keep.ts';
import { ownersOf, shapeKinds, type BoxOwner } from '../../sprout/room/who.ts';
import { itemHref } from '../item-href.ts';
import { ROOM_LIVE, SPROUT_ROOM, sproutHref } from '../sprout-paths.ts';
import { link, pill, row, section, when, type Block, type ConsolePage, type Part, type Stat, type Tone } from './blocks.ts';
import type { BoxFill, BoxRow, Computer, Gauge } from './blocks-room.ts';
import type { At, Page } from './page-kit.ts';
import { dayPart, dayWords } from './room-day.ts';
import { fillOf, ghost, KIND, rack, shapeFor, totals, whoIn, type Facts } from './room-racks.ts';
import { ago, cores, gb, listed, many, one, pct, ran, share, sum } from './room-words.ts';

/** How often an open page is read again where nothing moved, so one the shared host went quiet on says so. */
const AGAIN_S = 60;
/** How long the shared host may say nothing before the page says so. */
const QUIET_MS = 180_000;
/** The share of its memory at which a box or a computer is near its end. */
const NEAR_BOX = 0.85;
const NEAR_FULL = 0.9;
/** Looks at a builder today, of half a minute each, before what they use says anything: half an hour of one. */
const LOOKS = 60;

const KINDS = ['chat', 'builder', 'job'] as const;
const NOUN: Readonly<Record<BoxFill, string>> = { chat: 'chat', builder: 'builder', job: 'job' };

const UNREAD = {
  nodes: 'Graft may not read the nodes, so only the boxes show here.',
  others: 'Graft may not read what else runs on the nodes, so the room left is not known.',
  use: 'Graft may not read what the boxes use, so only what each keeps shows here.',
  scale: 'Graft may not read whether the cluster can add a node.',
} as const;

/** The item a builder works on, for a reader who may open its space. */
const itemOf = (o: BoxOwner | undefined, open: ReadonlySet<string>): { readonly text: string; readonly href: string } | undefined => (o?.item && open.has(o.item.workspaceId) ? { text: `${o.item.key} ${o.item.title}`, href: itemHref(o.item.slug, o.item.key) } : undefined);

function stats(f: Facts, state: State): Stat[] {
  const { room } = f;
  const saw = sawNodes(room);
  const stands = (b: RoomBox): boolean => !saw || b.node !== undefined;
  const people = room.boxes.filter((b) => b.kind !== 'spare' && stands(b));
  const warm = room.boxes.filter((b) => b.kind === 'spare' && stands(b));
  const count = (k: BoxFill): number => people.filter((b) => fillOf(f, b) === k).length;
  const t = totals(room);
  const cpuFirst = t.keptCpu / (t.cpu || 1) >= t.keptMemory / (t.memory || 1);
  const known = t.cpu > 0 && !room.unread?.includes('others');
  const max = room.scale?.max;
  // Whom any of them could take, each once: one shape may be ready for two.
  const forWhom = KINDS.filter((k) => warm.some((b) => f.shapes(b.shape).has(k))).map((k) => `a ${NOUN[k]}`);
  const noBuilder = f.builder !== undefined && !warm.some((b) => f.shapes(b.shape).has('builder'));
  return [
    !saw ? { label: 'Nodes', value: 'Not told', says: 'Graft may not read them' } : { label: 'Nodes', value: String(room.nodes.length), says: max === undefined ? (room.unread?.includes('scale') ? 'If it can grow is not told' : 'A fixed number') : room.nodes.length >= max ? 'The most you allow' : `Can grow to ${max}`, ...(max !== undefined && room.nodes.length >= max ? { tone: 'bad' as const } : {}) },
    { label: saw ? 'Running for people' : 'Boxes for people', value: String(people.length), says: KINDS.flatMap((k) => (count(k) ? [many(count(k), NOUN[k])] : [])).join(', ') || 'Nobody has a box now' },
    { label: 'Warm boxes', value: String(warm.length), says: warm.length ? `${saw ? 'Ready for' : 'For'} ${listed(forWhom)}${noBuilder ? ', none for a builder' : ''}` : room.spares ? 'None is ready' : 'None are kept', ...(noBuilder && room.spares && state.id !== 'adding' ? { tone: 'bad' as const } : {}) },
    { label: 'Runs out first', value: !known ? 'Not told' : cpuFirst ? 'CPU' : 'Memory', says: !known ? (saw ? 'What other apps keep is not known' : '')  : cpuFirst ? `${share(t.keptCpu, t.cpu)} kept${t.usedCpu === undefined ? '' : `, ${share(t.usedCpu, t.cpu)} used`}` : `${share(t.keptMemory, t.memory)} kept${t.usedMemory === undefined ? '' : `, ${share(t.usedMemory, t.memory)} used`}` },
  ];
}

interface State {
  readonly id: 'steady' | 'adding' | 'removing' | 'refused' | 'full';
  readonly text: string;
  readonly tone: Tone;
  readonly lead: string;
}

/** What the number of nodes does now, in a mark and a line. */
function stateOf(f: Facts): State {
  const { nodes, scale, unread, boxes } = f.room;
  const n = nodes.length;
  const run = `${n} ${n === 1 ? 'runs' : 'run'} now`;
  const steady = { id: 'steady', text: 'Steady', tone: 'ok' } as const;
  if (!scale) return { ...steady, lead: unread?.includes('scale') ? `${run}.` : `This cluster keeps ${many(n, 'node')} and adds none by itself.` };
  if (scale.state === 'adding') return { id: 'adding', text: 'Adding a node', tone: 'warn', lead: `${run} and ${Math.max(1, scale.target - n)} ${scale.target - n > 1 ? 'are' : 'is'} on ${scale.target - n > 1 ? 'their' : 'its'} way.` };
  if (scale.state === 'refused') return { id: 'refused', text: 'A node was refused', tone: 'bad', lead: `${run}. The cloud gave no new one, and the cluster tries again by itself.` };
  if (n >= scale.max) {
    const room = nodes.some((x) => ((free) => free === undefined || (f.builder !== undefined && fits(free, f.builder) > 0))(freeOn(f.room, x))) || boxes.some((b) => b.kind === 'spare' && b.node !== undefined && f.shapes(b.shape).has('builder'));
    const all = n === 1 ? 'The one node runs' : `All ${n} run`;
    return room || !f.builder ? { ...steady, lead: `${all}, the most you allow.` } : { id: 'full', text: 'No more nodes allowed', tone: 'bad', lead: `${all}. A new builder waits until one ends.` };
  }
  if (scale.state === 'removing') return { id: 'removing', text: 'Removing a node', tone: 'quiet', lead: `${run} and 1 is on its way out.` };
  return { ...steady, lead: `${run}. They can grow to ${scale.max} and never go under ${scale.min}.` };
}

/** What an admin should look at: someone who waits, room to gain, and a box that ran out of memory. */
function needs(f: Facts, kept: KeptRoom, today: readonly Slot[], state: State, open: ReadonlySet<string>, now: number): Part[] {
  const waits = waiting(kept.room).map((b) => {
    const kind = NOUN[fillOf(f, b)];
    const max = f.room.scale?.max;
    const how = state.id === 'adding' ? 'A node is on its way.' : max !== undefined && f.room.nodes.length >= max ? `A box has to end first, or you allow ${max === 3 ? 'a fourth' : 'another'} node.` : f.room.scale ? 'No node has room yet.' : 'A box has to end first, or you add a node.';
    return row(`${whoIn(f, b)} waits for ${kind === 'chat' ? 'a chat' : `a ${kind}`}`, `For ${ran(Math.max(60_000, now - Date.parse(b.since)))}. ${kind === 'builder' ? how.replace('A box has', 'A builder has') : how}`, pill('Waiting', 'warn'));
  });
  const looks = sum(today, (s) => s.looks);
  const used = looks >= LOOKS ? sum(today, (s) => s.used) / looks : undefined;
  const typical = f.room.nodes.find((n) => n.ready && n.otherCpu !== undefined);
  const lean = used !== undefined && f.builder && typical ? leaner(typical, f.builder, used) : undefined;
  const kills = [...kept.kills].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).flatMap((k) => {
    const o = f.owners.get(k.conversation);
    if (!o) return [];
    const item = itemOf(o, open);
    const at = dayOf(k.at) === dayOf(now) ? `at ${minuteText(k.at)}` : atText(k.at);
    return [row(`${o.who}’s ${NOUN[o.kind]} ran out of memory ${at}`, `It used all${k.memory ? ` ${gb(k.memory)}` : ' it may have'}${item ? ` on ${item.text}` : ''}. Its files are kept.`, pill('Stopped', 'bad'))];
  });
  return [
    ...waits,
    ...when(lean, row('Builders keep more CPU than they use', `Each keeps ${cores(f.builder?.cpu ?? 0)} and used ${one(used ?? 0)} on average today. At ${one(lean?.cpu ?? 0)} each, a node fits ${lean?.fits} of them, not ${lean?.now}.`, pill('Room to gain', 'ok'))),
    ...kills,
  ];
}

function boxRows(f: Facts, kept: KeptRoom, open: ReadonlySet<string>, now: number): BoxRow[] {
  const people = kept.room.boxes.filter((b) => b.kind !== 'spare');
  const uses = (b: (typeof people)[number]): number => b.agentMemory ?? b.usedMemory ?? 0;
  return people
    .sort((a, b) => uses(b) - uses(a) || a.id.localeCompare(b.id))
    .map((b): BoxRow => {
      const o = b.conversation ? f.owners.get(b.conversation) : undefined;
      const fill = fillOf(f, b);
      const told = b.agentMemory ?? b.usedMemory;
      const near = told !== undefined && b.agentLimit !== undefined && told / b.agentLimit > NEAR_BOX;
      const top = Math.max(kept.tops[b.id] ?? 0, told ?? 0);
      const item = itemOf(o, open);
      const memory: Gauge = told === undefined ? { label: 'Agent memory', pct: 0, says: 'Not told' } : { label: 'Agent memory', pct: b.agentLimit ? pct(told, b.agentLimit) : 0, says: b.agentLimit ? `${gb(told)} of ${gb(b.agentLimit)}` : gb(told), ...(near ? { tone: 'warn' as const } : {}) };
      return {
        id: b.id,
        fill,
        who: whoIn(f, b),
        what: b.kind === 'other' ? 'A test of an agent' : o?.job ? `${KIND[fill]}: ${o.job}` : KIND[fill],
        ...(item ? { item } : {}),
        node: b.node === undefined ? (sawNodes(f.room) ? 'Waits for one' : 'Not told') : (f.names.get(b.node) ?? b.node),
        ran: ran(now - Date.parse(b.since)),
        memory,
        ...(near ? { pill: { text: 'Near its limit', tone: 'warn' as const } } : {}),
        top: top ? gb(top) : 'Not told',
        cpu: `${b.usedCpu === undefined ? '' : `${b.usedCpu < 0.05 ? 'Under 0.1' : one(b.usedCpu)} used, `}${cores(b.keepCpu)} kept`,
        // The host tells the agent's own ceiling and the whole box's use, so the two are never set one against the other.
        ...(b.cpuLimit ? { cpuSays: `Agent may use ${one(b.cpuLimit)}` } : {}),
      };
    });
}

function computer(c: OwnComputer, now: number): Computer {
  const base = { name: c.machine, who: `${c.who}. ${many(c.chats, 'chat')}.` };
  if (!c.said || !c.heardAt) return { ...base, gauges: [], says: 'Tender is not on this computer, so only the chat is known.', heard: `Chat seen ${ago(now - c.seenAt.getTime())} ago` };
  const { cpu, memory, disk } = c.said;
  const near = (part: number, of: number): { tone?: 'warn' } => (of > 0 && part / of > NEAR_FULL ? { tone: 'warn' } : {});
  const full = near(memory.used, memory.total).tone ? 'Memory nearly full' : near(disk.total - disk.free, disk.total).tone ? 'Disk nearly full' : undefined;
  const whole = (bytes: number): number => Math.round(bytes / 1024 ** 3);
  return {
    ...base,
    ...(full ? { pill: { text: full, tone: 'warn' as const } } : {}),
    gauges: [
      { label: 'CPU', pct: pct(cpu.used, cpu.cores), says: `${share(cpu.used, cpu.cores)} used`, ...near(cpu.used, cpu.cores) },
      { label: 'Memory', pct: pct(memory.used, memory.total), says: `${whole(memory.used)} of ${whole(memory.total)} GB`, ...near(memory.used, memory.total) },
      { label: 'Disk', pct: pct(disk.total - disk.free, disk.total), says: `${whole(disk.free)} GB free`, ...near(disk.total - disk.free, disk.total) },
    ],
    heard: `Heard ${ago(now - c.heardAt.getTime())} ago`,
  };
}

/** The room as last told, with whose each box is. */
export async function roomFacts({ ctx, p }: Pick<At, 'ctx' | 'p'>): Promise<{ readonly kept: KeptRoom; readonly facts: Facts } | undefined> {
  const kept = await roomNow(ctx.dbRead, p.orgId);
  if (!kept) return undefined;
  const { room } = kept;
  const [owners, shapes] = await Promise.all([ownersOf(ctx.dbRead, p.orgId, [...room.boxes.flatMap((b) => b.conversation ?? []), ...kept.kills.map((k) => k.conversation)]), shapeKinds(ctx.dbRead, p.orgId, room)]);
  const [chat, builder] = [shapeFor(room, shapes, 'chat'), shapeFor(room, shapes, 'builder')];
  const names = new Map([...room.nodes].sort((a, b) => a.name.localeCompare(b.name)).map((n, i) => [n.name, `Node ${i + 1}`]));
  return { kept, facts: { room: { ...room, nodes: [...room.nodes].sort((a, b) => a.name.localeCompare(b.name)) }, owners, shapes, names, ...(chat ? { chat } : {}), ...(builder ? { builder } : {}) } };
}

export const runningPage: Page = async (a): Promise<ConsolePage> => {
  const { ctx, p, s } = a;
  const now = Date.now();
  const [found, computers, today, spaces] = await Promise.all([roomFacts(a), computersNow(ctx.dbRead, p.orgId), slotsSince(ctx.dbRead, p.orgId, dayStart(now)), accessibleWorkspaces(ctx.dbRead, p)]);
  const own: readonly Block[] = when(computers.length, section('computers', 'On people’s own computers', [{ kind: 'computers', computers: computers.map((c) => computer(c, now)) }], { says: 'These chats take no room on the nodes. Tender tells how each computer is doing.' }));
  const page = { title: 'Running now', says: '', again: AGAIN_S, live: `${SPROUT_ROOM}${ROOM_LIVE}` };
  if (!found) return { ...page, acts: [], blocks: [s.sharedHost ? { kind: 'note', by: 'Graft', text: 'Graft has not told what it runs yet. A Graft that can tells once a minute, and more often while this page is open.' } : { kind: 'note', text: 'No chat runs on a server here, so there are no nodes to show.' }, ...own] };
  const { kept, facts: f } = found;
  const open = new Set(spaces.map((w) => w.id));
  const saw = sawNodes(f.room);
  const age = now - kept.heardAt.getTime();
  const quiet = age > QUIET_MS;
  const state = stateOf(f);
  const look = needs(f, kept, today, state, open, now);
  const next = ghost(f, now);
  const day = dayPart(today, { now, ...(f.room.scale ? { max: f.room.scale.max } : {}) });
  const rows = boxRows(f, kept, open, now);
  const blocks: Block[] = [
    ...when(quiet, { kind: 'note' as const, tone: 'warn' as const, by: 'Graft', text: `Graft has said nothing for ${ago(age)}. This is the last it told.` }),
    // With no node read, the rest of what is not known of them goes without saying.
    ...(f.room.unread ?? []).filter((u) => saw || (u !== 'scale' && u !== 'others')).map((u) => ({ kind: 'note' as const, by: 'Graft', text: UNREAD[u] })),
    { kind: 'stats', stats: stats(f, state) },
    ...when(look.length, section('look', 'Needs a look', look)),
    ...when(saw, section('nodes', 'Nodes', [{ kind: 'racks', racks: [...f.room.nodes.map((n) => rack(f, n)), ...(next ? [next] : [])] }], { says: state.lead, acts: [pill(state.text, state.tone)] })),
    section('boxes', 'Who is in each box', [rows.length ? { kind: 'boxes', rows } : { kind: 'words', text: 'Nobody has a box now.', quiet: true }]),
    ...(day ? [section('today', 'Today', [day], { says: dayWords(today, f.room.scale?.max) })] : []),
    ...own,
  ];
  return { ...page, acts: [quiet ? pill(`${ago(age)} old`, 'warn') : pill(`Updated ${ago(age)} ago`, 'ok')], blocks };
};

/** The Service page's own line on the nodes, and the way to all of them; nothing where no shared host ever told. */
export async function nodesLine(a: Pick<At, 'ctx' | 'p'>): Promise<{ readonly part: Part; readonly act: ReturnType<typeof link> } | undefined> {
  const kept = await roomNow(a.ctx.dbRead, a.p.orgId);
  if (!kept) return undefined;
  const act = link('See each one', sproutHref('service/running'));
  if (!sawNodes(kept.room)) return { part: row('Nodes ready', 'Graft may not read them.', { kind: 'words', text: 'Not told' }), act };
  const { nodes } = kept.room;
  const t = totals(kept.room);
  return { part: row('Nodes ready', t.usedMemory === undefined ? undefined : `${share(t.usedMemory, t.memory)} of memory in use`, { kind: 'words', text: `${nodes.filter((n) => n.ready).length} of ${nodes.length}`, strong: true }), act };
}
