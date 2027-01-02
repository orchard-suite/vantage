/**
 * "Tell an admin" (VAN-3225): what a person reports about Vantage becomes
 * their own request on the space the admins picked. The press is the whole
 * act, so the hub words the request: the tool, what the person added, and a
 * link only an admin opens, to where that tool's calls are shown. The same
 * person's second report of a tool opens the request that still waits. An
 * admin sends a tool on from the Control room the same way.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { people } from '../shared/facts.ts';
import { clip } from '../tracking/notices.ts';
import { faces, type ToolFace } from '../toolshed/faces.ts';
import { everybodyHolds } from '../toolshed/holdings.ts';
import { put } from '../tracking/write.ts';
import { adminPersonHref, paneHref } from '../web/admin-pane/paths.ts';
import { itemHref } from '../web/item-href.ts';
import { appTitles } from '../web/sprout-console/facts.ts';
import { reportsTo } from './desk.ts';

/** The most a person adds to a report. */
export const ADDED_MAX = 2000;
const TITLE = 80;
/** A tool's id, as the shed and the counts write it. */
export const TOOL_ID = /^[a-z0-9][a-z0-9._-]{0,79}$/;

/** A request that still waits, and the tool it is about. */
export interface Told {
  readonly tool: string;
  readonly key: string;
  readonly title: string;
  readonly href: string;
}

const waiting = (db: Db, where: string, params: readonly unknown[]): Promise<Told[]> =>
  db
    .query<{ tool: string; key: string; title: string; slug: string }>(
      `select r.tool, i.key, i.title, w.slug from problem_reports r join items i on i.id = r.item_id join workspaces w on w.id = i.workspace_id
        where r.org_id = $1 and ${where} and i.class not in ('done', 'parked') order by r.at desc`,
      [...params],
    )
    .then((rows) => rows.map((r) => ({ tool: r.tool, key: r.key, title: r.title, href: itemHref(r.slug, r.key) })));

/** What a person told the admins that still waits, the newest first. */
export const toldBy = (db: Db, orgId: string, userId: string): Promise<Told[]> => waiting(db, 'r.user_id = $2', [orgId, userId]);
/** What anybody told the admins about a tool that still waits. */
export const toldOf = (db: Db, orgId: string, tool: string): Promise<Told[]> => waiting(db, 'r.tool = $2', [orgId, tool]);

/** What people read for each tool, as the estate's shed words it. */
export async function toolFaces(ctx: AppContext, orgId: string): Promise<(id: string) => ToolFace> {
  const [folk, titles] = await Promise.all([people(ctx.dbRead, orgId), appTitles(ctx.dbRead, orgId)]);
  const { shed } = await everybodyHolds(ctx, orgId, folk);
  return faces(shed.state === 'read' ? shed.holds : undefined, titles);
}

export interface Report {
  readonly tool?: string | undefined;
  /** What the person added, in their own words. */
  readonly text?: string | undefined;
  /** An admin sends the tool on from the Control room, for everybody and not for themselves. */
  readonly sentOn?: true;
}

export interface Reported {
  readonly key: string;
  readonly href: string;
  /** The space it went to, by name. */
  readonly to: string;
  /** They had told the admins already, and that request still waits. */
  readonly already?: true;
}

/** Files one report for its person, or answers the request of theirs about the same tool that still waits. */
export async function tellAdmins(ctx: AppContext, p: Principal, r: Report): Promise<Reported> {
  const text = r.text?.trim() ?? '';
  if (!r.tool && !text) throw badRequest('say what is wrong');
  const { to } = await reportsTo(ctx.db, p.orgId);
  if (!to) throw badRequest('no space here takes reports: an admin names one in Hub settings, Notices');
  const had = r.tool ? (await toldBy(ctx.db, p.orgId, p.userId)).find((t) => t.tool === r.tool) : undefined;
  if (had) return { key: had.key, href: had.href, to: to.name, already: true };
  const name = r.tool ? (await toolFaces(ctx, p.orgId))(r.tool).name : undefined;
  const where = r.sentOn && r.tool ? paneHref({ sheet: `tool:${r.tool}` }) : adminPersonHref(p.userId, r.tool ? { see: 'tools', sheet: `tool:${r.tool}` } : {});
  const body = [
    name ? `${name} may have a problem${r.sentOn ? '.' : ' for the person who sent this.'}` : '',
    text ? `${name ? 'They added:\n\n' : ''}${text.split('\n').map((l) => `> ${l}`).join('\n')}` : '',
    `For admins: [${r.tool ? 'how its calls went, day by day' : 'what their agent holds'}](${ctx.config.PUBLIC_URL.replace(/\/$/, '')}${where}).`,
  ];
  const title = name ? `${name} may have a problem` : clip(text.split(/\n|(?<=[.!?])\s/)[0]!.trim(), TITLE);
  const a = await put(ctx, p, { kind: to.kind, title, body: body.filter(Boolean).join('\n\n'), byHub: true }, `report:${randomId()}`);
  if (r.tool)
    await ctx.db.query(
      'insert into problem_reports (user_id, tool, org_id, item_id) select $1, $2, $3, i.id from item_rows i where i.org_id = $3 and i.key = $4 on conflict (user_id, tool) do update set item_id = excluded.item_id, at = now()',
      [p.userId, r.tool, p.orgId, a.key],
    );
  ctx.log.info('admin-desk.reported', { orgId: p.orgId, by: p.userId, tool: r.tool, key: a.key, sentOn: !!r.sentOn });
  return { key: a.key, href: itemHref(to.slug, a.key), to: to.name };
}
