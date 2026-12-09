/**
 * A mirror's tracker setup, kept as the tracker has it on every run
 * (VAN-3052, VAN-3101). Each kind the mapping places tickets into draws the
 * tracker's workflow as its lifecycle (`mirror-workflow.ts`), the mapping
 * maps each status to its own state, and each board is a shared view of
 * the kind's board (`mirror-boards.ts`). A mapping that changes owes a full
 * read, so every item takes its exact status on the next run; the tickets
 * of this run are written by the new mapping already. What did not come
 * across is kept on the mirror (`setup`), for its Settings and its answer.
 * A setup that changes nothing writes nothing.
 */
import type { TrackerSetup } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { boardViewsAt, keepBoardViews } from '../prefs/board-views.ts';
import { placeOf } from '../prefs/display.ts';
import { kindById, type KindRow } from '../tracking/kinds.ts';
import { parseMapping, type Mapping } from '../tracking/import-map.ts';
import { inKindTerms } from '../tracking/import-kinds.ts';
import { placedKinds } from './mirror-kind.ts';
import { liveMirrorBySource, writerOf } from './mirror.ts';
import { boardViews, mergedViews } from './mirror-boards.ts';
import { drawsWorkflow, drawWorkflow, kindStatuses, remapped, workflowOf, type Workflow } from './mirror-workflow.ts';
import type { SourceRow } from './repo.ts';

/** What the mirror keeps of its tracker's setup: when it was read, and each thing that did not come across. */
export interface MirrorSetup {
  readonly read?: string;
  readonly lines?: readonly string[];
}

/** Each field the mapping fills as a label, by its name in lower case as a board's filter names it: as the mapping names it, and a custom field by its id also by its name on the site. */
function labelFields(mapping: Mapping, setup: TrackerSetup): Map<string, { label: string; values?: Readonly<Record<string, string>> | undefined }> {
  const names = new Map((setup.fields ?? []).map((f) => [f.id.toLowerCase(), f.name.toLowerCase()]));
  const out = new Map<string, { label: string; values?: Readonly<Record<string, string>> | undefined }>();
  for (const [field, map] of Object.entries(mapping.labels)) {
    if (!map || !('label' in map)) continue;
    const l = { label: map.label, ...(map.values ? { values: map.values } : {}) };
    out.set(field.toLowerCase(), l);
    const name = names.get(field.toLowerCase());
    if (name && !out.has(name)) out.set(name, l);
  }
  return out;
}

/** The line every mirror's setup says: the tracker's transitions are not read. */
export const MOVES_LINE = "Jira's transitions are not read: every move between two states is drawn, for the team once it cuts over";

export interface SetupResult {
  /** The kinds whose lifecycle the tracker's workflow changed. */
  readonly drawn: readonly string[];
  readonly remapped: boolean;
  readonly views: number;
  readonly lines: readonly string[];
}

export async function applyTrackerSetup(ctx: AppContext, source: Pick<SourceRow, 'id' | 'org_id'>, setup: TrackerSetup): Promise<SetupResult | undefined> {
  const m = await liveMirrorBySource(ctx.db, source.id);
  if (!m) return undefined;
  const home = await kindById(ctx.db, m.kind_id);
  if (!home || !setup.statuses.length) return undefined;
  const p = writerOf(source, m);
  const { mapping, written } = await inKindTerms(ctx.db, m.org_id, parseMapping(m.mapping), home.address.split('/')[0]);
  const lines: string[] = [MOVES_LINE];
  const drawn: string[] = [];
  const flows = new Map<string, { kind: KindRow; w: Workflow }>();
  for (const kind of await placedKinds(ctx, m.workspace_id, home, mapping)) {
    const statuses = kindStatuses(setup, mapping, kind, home);
    if (!statuses.length) continue;
    const w = workflowOf(setup, statuses, kind, mapping);
    if (!w.states.length) continue;
    if (!drawsWorkflow(kind, w)) {
      await drawWorkflow(ctx, p, kind, w, mapping);
      drawn.push(kind.address);
    }
    flows.set(kind.address, { kind: (await kindById(ctx.db, kind.id)) ?? kind, w });
  }
  const text = remapped(m.mapping, mapping, new Map([...flows].map(([k, v]) => [k, v.w])), written);
  // A new mapping owes a full read, and starts the list of what it could not place again.
  if (text !== undefined) await ctx.db.query("update workspace_mirrors set mapping = $2, read_all = true, unmapped = '{}'::jsonb where workspace_id = $1", [m.workspace_id, text]);
  const ws = await maybe<{ slug: string; settings: Record<string, unknown> }>(ctx.db, 'select slug, settings from workspaces where id = $1', [m.workspace_id]);
  const by = `connector:${source.id}`;
  let views = 0;
  for (const { kind, w } of flows.values()) {
    if (!ws) break;
    const place = placeOf(ws.slug, kind.address);
    const before = boardViewsAt(ws.settings ?? {}, place);
    const states = new Map(setup.statuses.flatMap((s) => (w.stateOf.has(s.id) ? [[s.name.toLowerCase(), w.stateOf.get(s.id)!] as const] : [])));
    const categories = new Map<string, string[]>();
    for (const s of setup.statuses) if (w.stateOf.has(s.id)) categories.set(s.class, [...(categories.get(s.class) ?? []), w.stateOf.get(s.id)!]);
    const made = boardViews(setup, kind, w, { project: m.project, states, categories, people: mapping.people, labels: labelFields(mapping, setup) }, by, dayOf(), before);
    lines.push(...made.lines);
    views += made.views.length;
    const next = mergedViews(before, by, made.views);
    if (JSON.stringify(next) !== JSON.stringify(before)) await keepBoardViews(ctx.db, m.workspace_id, place, next);
  }
  await ctx.db.query('update workspace_mirrors set setup = $2 where workspace_id = $1', [m.workspace_id, JSON.stringify({ read: new Date().toISOString(), lines } satisfies MirrorSetup)]);
  ctx.log.info('mirror.setup.kept', { workspaceId: m.workspace_id, sourceId: source.id, statuses: setup.statuses.length, boards: setup.boards.length, drawn: drawn.length, remapped: text !== undefined, views, lines: lines.length });
  return { drawn, remapped: text !== undefined, views, lines };
}
