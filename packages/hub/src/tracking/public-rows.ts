/**
 * The requests a list shows in public (VAN-3155): the open ones of the
 * spaces a person may file in, and the private ones that name them, each
 * as a row that says only what the public view says. A list asks for them
 * by `publicly`, so one that does not know how to show such a row never
 * holds one. A stakeholder of a space is shown its roadmap items the same
 * way (point 13).
 *
 * A filter must tell nothing the row does not. A query takes public rows in
 * only when every clause of it asks about what the public view shows, and
 * its words are looked for in the public part of the body alone.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { publicWhere, type Reach } from './access.ts';
import { PUBLIC_BODY } from './audience.ts';
import { kindById } from './kinds.ts';
import { publicLogs, shownLabels } from './public-log.ts';
import { publicActors } from './public-view.ts';
import type { Change, Row } from './read.ts';
import type { ItemState, LabelValue } from './state.ts';
import type { FindQuery } from './where.ts';

/** The clauses that ask only about what the public view shows, and those that shape the answer. */
const SHOWN: ReadonlySet<keyof FindQuery> = new Set(['publicly', 'kinds', 'bases', 'state', 'states', 'class', 'classes', 'holder', 'held', 'owner', 'open', 'keys', 'ids', 'workspaces', 'typed', 'after', 'limit', 'offset', 'uncounted']);
const SORTS: ReadonlySet<string> = new Set(['created', 'age', 'key', 'rank']);
const COUNTS: ReadonlySet<string> = new Set(['state', 'class', 'kind', 'holder', 'owner']);

/** Whether every clause of a query asks only about what the public view shows. Words are asked for in the open, never inside a clause that turns them round. */
function shownOnly(q: FindQuery, open: boolean): boolean {
  return (Object.entries(q) as [keyof FindQuery, unknown][]).every(([k, v]) => {
    if (v === undefined || SHOWN.has(k)) return true;
    switch (k) {
      case 'q':
        return open;
      // Whose request it is, is told only to them.
      case 'asker':
      case 'watcher':
        return v === 'me';
      // What a request is about is told where its reader was just shown the thing itself.
      case 'about':
        return q.about!.seen === true;
      case 'labels':
        return Object.keys(q.labels!).every((l) => l === 'type');
      case 'dates':
        return q.dates!.every((d) => d.field !== 'updated');
      case 'sort':
        return SORTS.has(q.sort!.by);
      case 'countBy':
        return COUNTS.has(q.countBy!);
      case 'countsBy':
        return q.countsBy!.every((c) => COUNTS.has(c));
      case 'any':
        return q.any!.every((x) => shownOnly(x, false));
      case 'not':
        return q.not!.every((x) => (Object.keys(x).length === 1 && x.not?.length === 1 ? shownOnly(x.not[0]!, open) : shownOnly(x, false)));
      default:
        return false;
    }
  });
}

/** The parts of a query every row must hold, whatever wraps them. */
const held = (q: FindQuery): FindQuery[] => [q, ...(q.not ?? []).flatMap((n) => (Object.keys(n).length === 1 && n.not?.length === 1 ? held(n.not[0]!) : []))];

/**
 * The condition that adds public rows to a list of items (aliased `i`), its
 * parameters pushed onto `params`; undefined when the query takes none in.
 * An open request, and a roadmap item a stakeholder reads, is listed where
 * a person looks for it, by its space, its kind, the thing it is about, or
 * its words, or once they
 * watch it, and never fills a list of their own work.
 */
export function publicArm(reach: Reach, q: FindQuery, params: unknown[]): string | undefined {
  if (!q.publicly || reach.appKinds || !shownOnly(q, true)) return undefined;
  const parts = held(q);
  const looks = parts.some((x) => x.kinds?.length || x.workspaces?.length || x.keys?.length || x.ids?.length || x.q?.trim() || x.typed?.trim() || x.watcher === 'me' || x.about);
  const pub = publicWhere(reach, params.length + 1, looks);
  params.push(...pub.params);
  const words = parts.flatMap((x) => (x.q?.trim() ? [x.q.trim()] : []));
  const said = words.map((w) => {
    params.push(w);
    return ` and to_tsvector('english', i.key || ' ' || i.title || ' ' || coalesce((select ${PUBLIC_BODY('b.text')} from item_bodies b where b.id = i.body_id), '')) @@ plainto_tsquery('english', $${params.length})`;
  });
  return `(${pub.sql}${said.join('')})`;
}

/** A row as the public view shows it. */
export async function publicRow(db: Db, r: Row, kindId: string, since: Date, labels: Readonly<Record<string, LabelValue>>): Promise<Row> {
  const def = (await kindById(db, kindId))?.definition;
  return {
    public: true,
    key: r.key,
    kind: r.kind,
    kindName: r.kindName,
    title: r.title,
    state: r.state,
    class: r.class,
    workspace: r.workspace,
    holders: r.holders,
    ...(r.owner ? { owner: r.owner } : {}),
    labels: def ? shownLabels(def, labels) : {},
    tags: [],
    // The day it moved to its state: the day its team last worked it is theirs to know.
    updated: dayOf(since),
    created: r.created,
  };
}

interface FeedRow { readonly id: string; readonly kind_id: string; readonly asker_id: string | null; readonly askers: readonly string[]; readonly labels: ItemState['labels']; readonly key: string; readonly address: string; readonly position: string; readonly actor_kind: string; readonly surface: string }

/** The feed's rows on requests the reader reads in public, by position: each as its public stream shows it, and none it does not show. */
export async function publicChanges(ctx: AppContext, reach: Reach, rows: readonly FeedRow[]): Promise<Map<number, Change[]>> {
  if (!rows.length) return new Map();
  const reader = { userId: reach.userId, teamIds: reach.teamIds };
  const items = new Map(rows.map((r) => [r.id, { id: r.id, kindId: r.kind_id, askerId: r.asker_id, askers: r.askers, labels: r.labels }]));
  const logs = await publicLogs(ctx.db, [...items.values()], reader);
  const out = new Map<number, Change[]>();
  for (const item of items.values()) {
    const mine = new Map(rows.filter((r) => r.id === item.id).map((r) => [Number(r.position), r]));
    const events = (logs.get(item.id)?.events ?? []).filter((e) => mine.has(e.position));
    const who = await publicActors(ctx, item, events, reader);
    for (const e of events) {
      const r = mine.get(e.position)!;
      out.set(e.position, [{ position: e.position, item: r.key, kind: r.address, type: e.data.type, at: e.at, actor: who(e), ...(e.agent ? { agent: 'an agent' } : {}), actorKind: r.actor_kind, surface: r.surface, data: e.data }]);
    }
  }
  return out;
}
