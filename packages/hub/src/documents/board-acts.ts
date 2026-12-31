/**
 * What a whiteboard becomes (VAN-3056): its notes become items of a kind in
 * one move, each linked both ways, and its marks and arrows become the
 * boxes and relations of a diagram the engine lays out, which the board
 * then embeds. Both are acts a person takes on the board and an agent takes
 * by one tool.
 */
import { stringify } from 'yaml';
import { markRect } from '@vantage/layout/core';
import { markKind, type BoardMark, type BoardOp, type BoardShape, type BoardState } from '@vantage/model';
import { sha256 } from '../crypto.ts';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { whoOf } from '../decisions/write.ts';
import { badRequest, HttpError, notFound } from '../http.ts';
import { documentLink, itemLink } from '../text/links.ts';
import { findItem } from '../tracking/access.ts';
import { withRequired } from '../tracking/labels.ts';
import { link } from '../tracking/link-write.ts';
import { kindToFile } from '../tracking/projects.ts';
import { WRITTEN_TITLE_MAX } from '../tracking/state.ts';
import { put } from '../tracking/write.ts';
import { boardHead, boardOf, chosen, saveBoard } from './board.ts';
import type { DocumentRow } from './repo.ts';
import { saveDocument } from './save.ts';

/** The board an act is on, and the space it is in. */
export interface BoardAt {
  readonly document: DocumentRow;
  readonly space: string;
}

/** The most notes one act files. */
const ITEMS_MAX = 50;

/** Words cut to a length at a word, so a name never ends inside one. */
function cut(words: string, max: number): string {
  if (words.length <= max) return words;
  const at = words.slice(0, max + 1).lastIndexOf(' ');
  return words.slice(0, at > max / 2 ? at : max).replace(/[\s,;:.]+$/, '');
}

/** What a mark is called as an item or a box: its first line, or the first sentence of it when the line is long. */
export function shortName(words: string, max: number): string {
  const line = words.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  const sentence = line.length > max ? (/^.*?[.!?](?=\s)/.exec(line)?.[0] ?? line) : line;
  return cut(sentence, max).replace(/\.$/, '');
}

async function boardNow(ctx: AppContext, document: DocumentRow, view: string | undefined): Promise<BoardState & { readonly id: string; readonly title: string }> {
  const head = await boardHead(ctx, document);
  return boardOf(head.yaml, head.imports, view);
}

export interface FiledNote {
  readonly note: string;
  readonly key: string;
  readonly title: string;
  readonly url: string;
}

/** Files each chosen note as an item of a kind, links the item to its note, and puts the item on the note. A note that is an item already is left as it is. */
export async function notesToItems(ctx: AppContext, p: Principal, at: BoardAt, input: { readonly view?: string | undefined; readonly notes: readonly string[]; readonly kind: string }): Promise<{ readonly items: FiledNote[]; readonly already: readonly string[]; readonly version?: string; readonly board?: BoardState }> {
  const board = await boardNow(ctx, at.document, input.view);
  const marks = chosen(board, input.notes);
  const other = marks.find((m) => markKind(m) !== 'note');
  if (other) throw badRequest(`${other.id} is ${markKind(other) === 'embed' ? 'an' : 'a'} ${markKind(other)}: only a note becomes an item`);
  const fresh = marks.filter((m) => m.item === undefined);
  if (fresh.length > ITEMS_MAX) throw badRequest(`one act files at most ${ITEMS_MAX} notes, and this is ${fresh.length}`);
  const empty = fresh.find((m) => !m.note!.trim());
  if (empty) throw badRequest(`note ${empty.id} says nothing yet, so it has no title to be filed under`);
  const already = marks.flatMap((m) => (m.item === undefined ? [] : [m.item]));
  if (!fresh.length) return { items: [], already };
  const kind = await kindToFile(ctx, p, input.kind);
  if (!kind) throw notFound(`a kind of work named ${input.kind}`);
  const home = documentLink(ctx, at.space, at.document.slug);
  const items: FiledNote[] = [];
  const ops: BoardOp[] = [];
  let stopped: unknown;
  for (const m of fresh) {
    const words = m.note!.trim();
    const title = shortName(words, WRITTEN_TITLE_MAX);
    const from = `From a note on [${at.document.name.replace(/[[\]]/g, '')}](${home}#${encodeURIComponent(m.id)}).`;
    // The same note sent twice is one item, whatever stopped the first try.
    const key = `board:${at.document.id}:${m.id}:${(await sha256(words)).slice(0, 16)}`;
    try {
      const made = (await put(ctx, p, { kind: kind.address, title, body: [...(words === title ? [] : [words, '']), from, ''].join('\n'), labels: withRequired(kind.definition, {}), byHub: true }, key)).key;
      await link(ctx, p, made, { rel: 'box', target: `${at.space}/${at.document.slug}#${m.id}` }, `${key}:link`);
      ops.push({ op: 'set', id: m.id, to: { item: made } });
      const f = await findItem(ctx, p, made);
      items.push({ note: m.id, key: made, title: f.item.title, url: itemLink(ctx, kind.address.split('/')[0]!, made) });
    } catch (err) {
      stopped = err;
      break;
    }
  }
  // What was filed before a refusal is on its notes, so no item is left with nothing pointing at it.
  const saved = ops.length ? await saveBoard(ctx, p, at.document, { view: board.id, ops, message: `board: ${items.map((i) => i.key).join(', ')} from ${items.length === 1 ? 'a note' : `${items.length} notes`}` }) : undefined;
  if (stopped) {
    if (stopped instanceof HttpError && items.length) throw new HttpError(stopped.status, `${items.map((i) => i.key).join(', ')} filed, and then it stopped: ${stopped.message}`);
    throw stopped;
  }
  ctx.log.info('board.items', { documentId: at.document.id, kind: kind.address, items: items.length });
  return { items, already, ...(saved ? { version: saved.saved.version.id, board: saved.board } : {}) };
}

/** A box's name on a diagram is two or three words; what a note says past that is its description. */
const BOX_NAME = 48;
const SHAPES: Partial<Record<BoardShape, string>> = { cylinder: 'cylinder', cloud: 'cloud', hexagon: 'hexagon', document: 'document', diamond: 'diamond', ellipse: 'ellipse', pill: 'pill' };

/** The diagram a set of marks and the arrows among them say. */
export function diagramOf(board: BoardState, marks: readonly BoardMark[], title: string, itemUrl: (key: string) => string): { readonly yaml: string; readonly boxes: number; readonly relations: number } {
  const named = marks.filter((m) => markKind(m) !== 'picture' && !m.heading && (m.note ?? m.text ?? m.title ?? m.embed ?? '').trim());
  const boxes = new Set(named.map((m) => m.id));
  const nodes = named.map((m) => {
    const words = (m.note ?? m.text ?? m.title ?? m.embed)!.trim();
    const name = shortName(words, BOX_NAME);
    return {
      id: m.id,
      name,
      ...(words.replace(/\.$/, '') !== name ? { description: words } : m.embed !== undefined ? { subtitle: m.embed } : {}),
      ...(m.shape !== undefined && SHAPES[m.shape] ? { shape: SHAPES[m.shape] } : {}),
      ...(m.color !== undefined ? { color: m.color } : {}),
      ...(m.item !== undefined ? { url: itemUrl(m.item) } : {}),
    };
  });
  const relations = board.arrows.flatMap((a) => (typeof a.from === 'string' && typeof a.to === 'string' && a.from !== a.to && boxes.has(a.from) && boxes.has(a.to) ? [{ from: a.from, to: a.to, ...(a.label ? { label: a.label } : {}), ...(a.both ? { both: true } : {}) }] : []));
  const tied = new Set(relations.flatMap((r) => [r.from, r.to]));
  const alone = nodes.filter((n) => !tied.has(n.id)).map((n) => n.id);
  const view = { id: 'overview', title, kind: 'relation', ...(alone.length ? { include: { nodes: alone } } : {}), relations };
  return { yaml: stringify({ title, nodes, views: [view] }, { lineWidth: 0 }), boxes: nodes.length, relations: relations.length };
}

/** Where the diagram goes on the board: clear of all that is there, level with what it came from. */
function besideOf(board: BoardState, from: readonly BoardMark[]): [number, number] {
  const right = Math.max(...board.marks.map((m) => { const r = markRect(m); return r.x + r.w; }));
  return [Math.round(right + 80), Math.round(Math.min(...from.map((m) => m.at[1])))];
}

/** Makes a diagram of the chosen marks and the arrows among them, in the board's own space, and embeds it on the board. */
export async function boardToDiagram(ctx: AppContext, p: Principal, at: BoardAt, input: { readonly view?: string | undefined; readonly marks?: readonly string[] | undefined; readonly title?: string | undefined }): Promise<{ readonly address: string; readonly url: string; readonly boxes: number; readonly relations: number; readonly mark: string; readonly version: string; readonly board: BoardState }> {
  const board = await boardNow(ctx, at.document, input.view);
  const marks = input.marks?.length ? chosen(board, input.marks) : board.marks.filter((m) => markKind(m) === 'note' || markKind(m) === 'shape');
  const title = input.title?.trim() || `${at.document.name} diagram`;
  const keys = marks.flatMap((m) => (m.item === undefined ? [] : [m.item]));
  const spaces = new Map((keys.length ? await ctx.db.query<{ key: string; slug: string }>('select i.key, w.slug from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = any($2::text[])', [p.orgId, keys]) : []).map((r) => [r.key, r.slug]));
  const made = diagramOf(board, marks, title, (key) => itemLink(ctx, spaces.get(key) ?? at.space, key));
  if (!made.boxes) throw badRequest('none of those marks has words, so the diagram would have no box; choose notes or shapes that say something');
  // What sits on the board is already in this space, so it goes into an area the way the board did.
  const saved = await saveDocument(ctx, { orgId: p.orgId, workspaceId: at.document.workspace_id, name: title, yaml: made.yaml, message: `made from the whiteboard ${at.space}/${at.document.slug}`, authorUserId: p.userId, writer: p, placed: { carried: true }, who: whoOf(p), surface: p.surface });
  if (saved.status === 'conflict') throw new HttpError(409, 'the diagram was not made; try again');
  const address = `${at.space}/${saved.document.slug}`;
  const ids = new Set(board.marks.map((m) => m.id));
  let id = saved.document.slug;
  for (let n = 2; ids.has(id); n++) id = `${saved.document.slug}-${n}`;
  const mark: BoardMark = { id, embed: `${address}#overview`, title, at: besideOf(board, marks) };
  const put = await saveBoard(ctx, p, at.document, { view: board.id, ops: [{ op: 'add', mark }], message: `board: make the diagram ${address}` });
  ctx.log.info('board.diagram', { documentId: at.document.id, made: saved.document.id, boxes: made.boxes, relations: made.relations });
  return { address, url: documentLink(ctx, at.space, saved.document.slug), boxes: made.boxes, relations: made.relations, mark: id, version: put.saved.version.id, board: put.board };
}
