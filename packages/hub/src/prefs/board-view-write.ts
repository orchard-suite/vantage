/**
 * Making, changing, and removing one of a board's shared views (VAN-3101),
 * as the board route and an accepted proposal of setup (VAN-3179) both do
 * it: the view stands on the kind's states, the board keeps at most its
 * cap, and the act is audited. Who may do it is the caller's to check.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { audit } from '../audit.ts';
import { whoOf } from '../decisions/write.ts';
import { badRequest, notFound } from '../http.ts';
import { kindAmong, kindSlug, kindsIn, type KindRow } from '../tracking/kinds.ts';
import { parseQuery } from '../tracking/query.ts';
import { placeOf } from './display.ts';
import { BOARD_VIEWS_MAX, boardViewsAt, columnsProblem, keepBoardViews, type BoardView, type BoardViewInput } from './board-views.ts';

/** The place of one of the space's boards, a kind's slug or all, and that kind. */
export async function boardAt(ctx: AppContext, orgId: string, ws: Pick<AccessibleWorkspace, 'id' | 'slug'>, list: string): Promise<{ place: string; kind: KindRow | undefined }> {
  const kinds = await kindsIn(ctx.db, orgId, [ws.id]);
  const kind = list === 'all' ? undefined : await kindAmong(ctx.db, orgId, kinds, list, ws.slug);
  if (list !== 'all' && !kind) throw badRequest(`${ws.slug} holds no kind ${list}; name one of its kinds (${kinds.map((k) => kindSlug(k)).join(', ') || 'none'}) or all`);
  return { place: placeOf(ws.slug, kind?.address), kind };
}

/** Whether a view would stand on the board: its query parses and its columns fold the kind's states. Throws 400 with why. */
export function checkBoardView(kind: KindRow | undefined, input: BoardViewInput): void {
  if (input.query) parseQuery(input.query);
  const problem = columnsProblem(kind?.definition, input.columns);
  if (problem) throw badRequest(problem);
}

/** Makes or changes a view (`input`), or removes it (null). */
export async function writeBoardView(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, list: string, id: string, input: BoardViewInput | null): Promise<{ place: string; view?: BoardView; removed?: string }> {
  const { place, kind } = await boardAt(ctx, p.orgId, ws, list);
  const views = boardViewsAt(ws.settings, place);
  const was = views.find((v) => v.id === id);
  if (!input) {
    if (!was) throw notFound(`${place} view ${id}`);
    await keepBoardViews(ctx.db, ws.id, place, views.filter((v) => v.id !== id));
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'workspace.board-view.remove', surface: p.surface, target: `workspace:${ws.id}`, details: { place, view: id } });
    return { place, removed: id };
  }
  checkBoardView(kind, input);
  if (!was && views.length >= BOARD_VIEWS_MAX) throw badRequest(`a board keeps at most ${BOARD_VIEWS_MAX} views; remove one first`);
  const view: BoardView = { ...input, id, by: was?.by ?? p.userId, made: was?.made ?? new Date().toISOString(), ...(was?.opened ? { opened: was.opened } : {}) };
  await keepBoardViews(ctx.db, ws.id, place, was ? views.map((v) => (v.id === id ? view : v)) : [...views, view]);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'workspace.board-view', surface: p.surface, target: `workspace:${ws.id}`, details: { place, view: id, made: !was } });
  return { place, view };
}
