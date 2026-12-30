/** The hub's own parts, each as one line of What runs: what the hub's facts say of each, and the computers Sprout runs on (VAN-5048). */
import type { OwnComputer } from '../../sprout/room/computers.ts';
import type { KeptRoom } from '../../sprout/room/keep.ts';
import type { BoxId, HubMapModel, MapBox } from '../hub-map-shape.ts';
import { PARTS, type PaneNeed, type PanePart, type PartId } from './shape.ts';

/** Each part, the box of the hub's facts it reads, and its name here. */
const BOX: Readonly<Partial<Record<PartId, { readonly box: BoxId; readonly name: string }>>> = {
  connectors: { box: 'connectors', name: 'Connectors' },
  agents: { box: 'agents', name: 'Agents' },
  keys: { box: 'tokens', name: 'Keys' },
  jobs: { box: 'jobs', name: 'Jobs' },
  index: { box: 'index', name: 'Search index' },
  database: { box: 'database', name: 'Database' },
  door: { box: 'door', name: 'Agent door' },
  files: { box: 'files', name: 'Files' },
  notices: { box: 'notices', name: 'Notices' },
  publications: { box: 'publications', name: 'Publications' },
  records: { box: 'records', name: 'Records' },
};

/** The part a box of the hub's facts is, where it is one. */
export const partOf = (box: string): PartId | undefined => PARTS.find((k) => BOX[k]?.box === box);

/** The box of the hub's facts a part reads. */
export const boxOf = (m: Pick<HubMapModel, 'boxes'>, id: PartId): MapBox | undefined => m.boxes.find((b) => b.id === BOX[id]?.box);

const tone = (b: Pick<MapBox, 'tone'>): PanePart['tone'] => (b.tone === 'bad' || b.tone === 'warn' ? b.tone : '');
const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
/** What a box says once its name and its number stand beside it. */
const LINE: Readonly<Partial<Record<PartId, (b: MapBox) => string>>> = {
  door: () => 'of tool calls fail',
  database: (b) => b.small,
  files: (b) => (b.tone === 'warn' ? b.status : b.small),
  notices: () => 'sent this week',
  records: (b) => (b.n === '0' ? 'no proposal waits' : b.n === '1' ? 'proposal waits' : 'proposals wait'),
};

/** The share of its memory at which a computer is near its end. */
export const NEAR_FULL = 0.9;
export type Node = KeptRoom['room']['nodes'][number];
export const memoryOf = (n: Node): number | undefined => (n.usedMemory !== undefined && n.memory ? n.usedMemory / n.memory : undefined);

export function computersPart(room: KeptRoom | undefined, own: readonly OwnComputer[]): PanePart {
  const nodes = room?.room.nodes ?? [];
  const full = nodes.filter((n) => (memoryOf(n) ?? 0) >= NEAR_FULL);
  const most = Math.max(0, ...nodes.map((n) => memoryOf(n) ?? 0));
  const line = full.length ? `${full.length} at ${Math.round(most * 100)}% memory` : nodes.length ? (own.length ? `run Sprout, and ${own.length} of people’s own` : 'run Sprout') : own.length ? 'of people’s own' : 'none told the hub yet';
  return { id: 'computers', name: 'Computers', n: String(nodes.length || own.length), line, tone: full.length ? 'warn' : '' };
}

export function partsOf(m: Pick<HubMapModel, 'boxes'>, computers: PanePart): PanePart[] {
  const by = new Map(m.boxes.map((b) => [b.id, b]));
  return PARTS.flatMap((id): PanePart[] => {
    const at = BOX[id];
    if (!at) return [computers];
    const b = by.get(at.box);
    return b ? [{ id, name: at.name, n: b.n, line: LINE[id]?.(b) ?? lower(b.status), tone: tone(b) }] : [];
  });
}

/** What a part of the hub raised opens that part's sheet, in place of a page of its own. */
export const partAct = (id: PartId, label: string): NonNullable<PaneNeed['act']> => ({ label, open: `part:${id}` });
