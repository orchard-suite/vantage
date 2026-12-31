/**
 * Acts on a whiteboard (VAN-3056). A person's drag, an agent's tool, and
 * the hub's own marks all come through here: each act is laid on the board
 * as it stands now, so two people on one board never undo each other, and
 * only the lines of the marks it touched change in the file.
 */
import { parseDocument, type YAMLSeq } from 'yaml';
import { z } from 'zod';
import { applyBoard, BoardArrowSchema, BoardMarkSchema, markKind, type BoardMark, type BoardOp, type BoardState, type ResolvedBoardView } from '@vantage/model';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { badRequest, HttpError, notFound } from '../http.ts';
import { canonicalJson } from '../canonical.ts';
import { loadStored, type ImportMap } from './model.ts';
import { incomingFiles } from './pages.ts';
import { documentById, headVersion, type DocumentRow, type VersionRow } from './repo.ts';
import { saveDocument, type SaveResult } from './save.ts';
import { whoOf } from '../decisions/write.ts';
import { spliceMap } from './steer.ts';
import { findView, sequence } from './yaml-refs.ts';

const Id = z.string().min(1).max(200);
export const BoardOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), mark: BoardMarkSchema }),
  z.object({ op: z.literal('set'), id: Id, to: z.record(z.string(), z.unknown()) }),
  z.object({ op: z.literal('arrow'), arrow: BoardArrowSchema.extend({ id: Id }) }),
  z.object({ op: z.literal('drop'), ids: z.array(Id).min(1).max(2000) }),
  z.object({ op: z.literal('front'), ids: z.array(Id).min(1).max(2000) }),
]);
export const BoardOpsSchema = z.array(BoardOpSchema).min(1).max(2000);

/** The whiteboards of a stored text; the one named, or the first. */
export function boardOf(yaml: string, imports: ImportMap, view: string | undefined): ResolvedBoardView {
  const boards = (loadStored(yaml, imports).model?.views ?? []).filter((v): v is ResolvedBoardView => v.kind === 'board');
  const hit = view === undefined ? boards[0] : boards.find((v) => v.id === view);
  if (!hit) throw badRequest(view === undefined ? 'this document holds no whiteboard' : `${view} is not a whiteboard of this document`);
  return hit;
}

/** The board's text with the acts laid on it, or the text itself where they change nothing. */
export function editBoard(yaml: string, imports: ImportMap, view: string | undefined, ops: readonly BoardOp[]): { readonly yaml: string; readonly board: BoardState } {
  const was = boardOf(yaml, imports, view);
  const board = applyBoard(was, ops);
  const doc = parseDocument(yaml, { keepSourceTokens: true });
  const target = findView(doc, was.id);
  const range = target.range;
  if (!range) throw badRequest('the board has no place in the file');
  const rewrite = <T extends { readonly id: string }>(key: 'marks' | 'arrows', before: readonly T[], after: readonly T[]): boolean => {
    if (canonicalJson(before) === canonicalJson(after)) return false;
    const seq: YAMLSeq = sequence(doc, target, key);
    const held = new Map(before.map((x, i) => [x.id, { text: canonicalJson(x), node: seq.items[i] }]));
    seq.items = after.map((x) => {
      const h = held.get(x.id);
      return h && h.text === canonicalJson(x) ? h.node : doc.createNode(x, { flow: true });
    });
    seq.flow = false;
    if (!seq.items.length) target.delete(key);
    return true;
  };
  const marks = rewrite('marks', was.marks, board.marks), arrows = rewrite('arrows', was.arrows, board.arrows);
  return { yaml: marks || arrows ? spliceMap(yaml, range[0], range[1], target) : yaml, board };
}

/** What an act did, in the words the history shows. */
export function boardMessage(ops: readonly BoardOp[]): string {
  const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
  const added = ops.flatMap((o) => (o.op === 'add' ? [markKind(o.mark)] : []));
  const said = [
    ...[...new Set(added)].map((k) => `add ${count(added.filter((x) => x === k).length, k)}`),
    ...(ops.some((o) => o.op === 'arrow') ? [`draw ${count(ops.filter((o) => o.op === 'arrow').length, 'arrow')}`] : []),
    ...(ops.some((o) => o.op === 'set' || o.op === 'front') ? [`change ${count(new Set(ops.flatMap((o) => (o.op === 'set' ? [o.id] : o.op === 'front' ? o.ids : []))).size, 'mark')}`] : []),
    ...(ops.some((o) => o.op === 'drop') ? [`take away ${ops.flatMap((o) => (o.op === 'drop' ? o.ids : [])).length}`] : []),
  ];
  return `board: ${said.join(', ')}`;
}

/** How often a save that lost a race is laid on the newer board and tried again. */
const TRIES = 4;

export interface BoardSave {
  readonly view?: string | undefined;
  readonly ops: readonly BoardOp[];
  readonly message?: string | undefined;
  /** Pictures the acts put on the board, by their path in the document. */
  readonly files?: Readonly<Record<string, Uint8Array>> | undefined;
}

/** The newest version of a board's document, whatever the row in hand says: another save may have landed since it was read. */
export async function boardHead(ctx: AppContext, document: Pick<DocumentRow, 'id'>): Promise<VersionRow> {
  const now = await documentById(ctx.db, document.id);
  const head = now && (await headVersion(ctx.db, now));
  if (!head) throw notFound('version');
  return head;
}

/** Lays acts on a board as it stands and saves one version. */
export async function saveBoard(ctx: AppContext, p: Principal, document: DocumentRow, input: BoardSave): Promise<{ readonly saved: Exclude<SaveResult, { status: 'conflict' }>; readonly board: BoardState }> {
  for (let n = 0; n < TRIES; n++) {
    const head = await boardHead(ctx, document);
    const { yaml, board } = editBoard(head.yaml, head.imports, input.view, input.ops);
    const r = await saveDocument(ctx, {
      orgId: p.orgId, workspaceId: document.workspace_id, documentId: document.id, yaml, message: input.message ?? boardMessage(input.ops), expectedVersionId: head.id,
      ...(input.files && Object.keys(input.files).length ? { files: incomingFiles(ctx, p.orgId, input.files) } : {}),
      authorUserId: p.userId, writer: p, who: whoOf(p), surface: p.surface,
    });
    if (r.status !== 'conflict') return { saved: r, board };
  }
  throw new HttpError(409, 'the board changed too fast to save on; try again');
}

/** The marks an act names, in the board's own order; one the board does not hold is refused by name. */
export function chosen(board: BoardState, ids: readonly string[]): BoardMark[] {
  const want = new Set(ids);
  const hit = board.marks.filter((m) => want.has(m.id));
  const lost = [...want].filter((id) => !hit.some((m) => m.id === id));
  if (lost.length) throw badRequest(`the board has no mark ${lost.join(', ')}`);
  return hit;
}

