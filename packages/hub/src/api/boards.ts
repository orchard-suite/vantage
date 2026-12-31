/** Acts on a whiteboard (VAN-3056): a hand's changes, notes filed as items, and marks made into a diagram. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { decodeAssets } from '../documents/assets.ts';
import { boardToDiagram, notesToItems } from '../documents/board-acts.ts';
import { BoardOpsSchema, saveBoard } from '../documents/board.ts';
import type { HubEnv } from '../web/env.ts';
import { body, scopedDocumentById } from './common.ts';
import { saveJson } from './documents.ts';
import type { OpenApiRegistry } from './openapi.ts';

const View = z.string().min(1).max(200).optional();
const Marks = z.array(z.string().min(1).max(200)).min(1).max(2000);

export function boardRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const board = '/documents/:id/board';

  reg.add({ method: 'post', path: board, summary: "Change a whiteboard: acts laid in order on the board as it stands now, saved as one version, so two people's changes both stay. Each act is { op: add, mark }, { op: set, id, to } (null takes a field off), { op: arrow, arrow }, { op: drop, ids }, or { op: front, ids }", tag: 'documents', params: ['id'], body: { view: 'the board, by its view id; the first when absent', ops: 'the acts', files: 'optional; pictures the acts add, by path, as the assets of a save' }, auth: 'author', responses: { '200': '{ document, version, status, board: { marks, arrows } }' } });
  app.post(board, async (c) => {
    const { p, document } = await scopedDocumentById(ctx, c, 'author');
    const input = await body(c, z.object({ view: View, ops: BoardOpsSchema, files: z.record(z.string().max(300), z.string()).optional() }));
    const r = await saveBoard(ctx, p, document, { view: input.view, ops: input.ops, files: await decodeAssets(ctx, p, input.files) });
    return c.json({ ...saveJson(r.saved), board: r.board });
  });

  reg.add({ method: 'post', path: `${board}/items`, summary: 'File notes of a whiteboard as items of a kind, each linked to its note, which then shows the item and its live state. A note that is an item already stays as it is', tag: 'documents', params: ['id'], body: { view: 'the board', notes: 'the ids of the notes', kind: 'the kind, as workspace/name' }, auth: 'author', responses: { '200': '{ items: [{ note, key, title, url }], already, version, board }' } });
  app.post(`${board}/items`, async (c) => {
    const { p, document, workspace } = await scopedDocumentById(ctx, c, 'author');
    const input = await body(c, z.object({ view: View, notes: Marks, kind: z.string().min(1).max(200) }));
    return c.json(await notesToItems(ctx, p, { document, space: workspace.slug }, input));
  });

  reg.add({ method: 'post', path: `${board}/diagram`, summary: 'Make a diagram of the chosen marks of a whiteboard and the arrows among them, laid out by the engine, in the same space, and put it on the board', tag: 'documents', params: ['id'], body: { view: 'the board', marks: 'the ids of the marks; every note and shape when absent', title: "the diagram's title" }, auth: 'author', responses: { '200': '{ address, url, boxes, relations, mark, version, board }' } });
  app.post(`${board}/diagram`, async (c) => {
    const { p, document, workspace } = await scopedDocumentById(ctx, c, 'author');
    const input = await body(c, z.object({ view: View, marks: Marks.optional(), title: z.string().trim().min(1).max(200).optional() }));
    return c.json(await boardToDiagram(ctx, p, { document, space: workspace.slug }, input));
  });

  return app;
}
