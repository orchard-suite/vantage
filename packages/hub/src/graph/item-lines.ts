/**
 * What an item rests on, as lines of the one index (VAN-3221): what its
 * approval pinned, what met each done line, and, for a proposal, the
 * evidence in its block. The events stay the truth: the item's store puts
 * the first two here whenever the fold changed them.
 */
import type { SupportLine } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import type { ItemState } from '../tracking/state.ts';
import { fieldsOfLine, holdLines, type Holder, type NewLine } from './lines.ts';
import { settle } from './settle.ts';

type Pinned = Pick<ItemState, 'id' | 'orgId' | 'workspaceId' | 'footing' | 'ticks'>;

const holderOf = (s: Pick<ItemState, 'id' | 'orgId' | 'workspaceId'>): Holder => ({ kind: 'item', id: s.id, orgId: s.orgId, workspaceId: s.workspaceId });

/** Each thing the approval rests on, at the version it was judged. */
function pins(s: Pinned): NewLine[] {
  const f = s.footing;
  if (!f) return [];
  const line = (source_kind: 'item' | 'record' | 'thing' | 'standard', source: string, v: string | null): NewLine => ({ claim: s.id, place: '', slot: 'pin', kind: 'inference', source_kind, source, v });
  return [
    ...f.items.map((x) => line('item', x.id, x.v)),
    ...f.records.map((x) => line('record', x.id, x.v)),
    ...f.boxes.map((x) => line('thing', x.id, x.v)),
    ...(f.standard ? [line('standard', f.standard.scope, String(f.standard.v))] : []),
  ];
}

/** What met each done line: a commit proves it, a check tested it, and a note or a picture is what someone saw. */
const ticks = (s: Pinned): NewLine[] =>
  s.ticks.map((t) => {
    const e = t.evidence;
    const at = { claim: s.id, place: '', slot: 'tick' as const, about: t.text, v: null };
    if ('commit' in e) return { ...at, kind: 'proof', source_kind: 'code' as const, source: e.commit };
    if ('check' in e) return { ...at, kind: 'test', says: e.check };
    return { ...at, kind: 'observation', says: 'note' in e ? e.note : e.name };
  });

/** Puts an item's pins and ticks in the index, when the write changed them; `was` is the item before it. */
export async function holdItem(tx: Db, s: ItemState, was: Pinned | undefined): Promise<void> {
  const said = (x: Pinned | undefined): string => JSON.stringify([x?.footing ?? null, x?.ticks ?? []]);
  if (said(was) === said(s)) return;
  await holdLines(tx, holderOf(s), ['pin', 'tick'], [...pins(s), ...ticks(s)]);
}

/** One entry of a proposal's evidence: a support line, or words, which may be an address. */
export type Evidence = string | SupportLine;

/** A proposal's evidence as support lines: words that are no address are what its writer saw. */
export const evidenceLine = (e: Evidence): SupportLine => (typeof e !== 'string' ? e : /^\S+$/.test(e.trim()) ? { kind: 'observation', from: e.trim() } : { kind: 'observation', says: e });

/** The evidence of a proposal as a reader sees one line of it. */
export function evidenceText(e: Evidence): string {
  if (typeof e === 'string') return e;
  const words = [e.quote ? `"${e.quote}"` : '', e.says ?? ''].filter(Boolean).join(' ');
  return `${e.leaf ?? e.kind}: ${[words, e.from ? `(${e.from})` : ''].filter(Boolean).join(' ')}`;
}

/** Puts a proposal's evidence in the index. A line with a kind is held to its source, as every support line is; words, which may be an address, never refuse a proposal. */
export async function holdProposal(ctx: AppContext, tx: Db, h: { readonly id: string; readonly orgId: string; readonly workspaceId: string }, evidence: readonly Evidence[], writer: Principal | undefined): Promise<void> {
  const holder = holderOf(h);
  const line = (l: SupportLine): NewLine => ({ claim: h.id, place: '', slot: 'proposal', ...fieldsOfLine(l) });
  const settled = async (l: Evidence): Promise<NewLine[]> => {
    if (typeof l !== 'string') return settle(ctx, tx, { holder, slots: ['proposal'], writer }, [line(l)]);
    const [found] = await settle(ctx, tx, { holder, slots: ['proposal'] }, [line(evidenceLine(l))]);
    return [found!.written_as && !found!.source ? line({ kind: 'observation', says: l }) : found!];
  };
  const lines: NewLine[] = [];
  for (const e of evidence) lines.push(...(await settled(e)));
  await holdLines(tx, holder, ['proposal'], lines);
}
