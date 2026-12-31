/**
 * A tracker's components as a field of the mirror's kinds, each with a rule
 * for whom it assigns (VAN-3175, VAN-3176). A component whose default
 * assignee is its own becomes a rule that gives each new item in it to that
 * person. Where an item is in several, the tracker assigns by the first of
 * them by name, so the rules run in the other order and the first by name
 * has the last word. They run before the tracker's automation rules, as
 * there. The rules the mirror wrote are its own (`from`) and are replaced on
 * every read; one a person added stays. A component renamed or removed there
 * changes no ticket's own time, so the field owes its items a fill.
 */
import { componentValue, type TrackerSetup } from '@vantage/connectors';
import { KIND_RULES_MAX, KindRuleSchema, type KindRule } from '@vantage/model';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import type { Mapping } from '../tracking/import-map.ts';
import { kindById, type KindRow } from '../tracking/kinds.ts';
import { clauseText } from '../tracking/query.ts';
import { LIST_SEPARATOR } from '../tracking/state.ts';
import { trackerPeople, type TrackerOwner } from '../tracking/tracker-people.ts';
import { COMPONENTS_FIELD, dropChoices, keptComponents } from './mirror-kind.ts';
import { keepRules } from './mirror-rules.ts';
import type { MirrorRow } from './mirror.ts';

/** What each rule a component's assignee became says of where it came from, before the component's id. */
const COMPONENT_FROM = 'jira-component:';

type Components = NonNullable<TrackerSetup['components']>;

/** The label the mapping keeps components in, and a component's value there; undefined when the mapping leaves them out. */
export function componentLabel(mapping: Mapping): { readonly label: string; readonly valueOf: (name: string) => string | undefined } | undefined {
  const map = mapping.labels[COMPONENTS_FIELD];
  if (!map || !('label' in map)) return undefined;
  return { label: map.label, valueOf: (name) => (map.values ? map.values[componentValue(name)] : componentValue(name)) };
}

/** How a rule names the person or team an assignee is here. */
async function nameOf(ctx: AppContext, orgId: string, who: TrackerOwner): Promise<string | undefined> {
  if (who.kind === 'team') return who.name;
  const held = await maybe<{ email: string | null; address: string | null }>(ctx.db, 'select u.email, (select min(a.address) from person_addresses a where a.org_id = $1 and a.user_id = u.id) address from users u where u.id = $2', [orgId, who.id]);
  return held?.email ?? held?.address ?? undefined;
}

/** Writes the components' assignees into the mirror's kinds as rules, and answers what did not come across. Components that could not be read leave the rules written before. */
export async function mirrorComponents(ctx: AppContext, p: Principal, m: MirrorRow, kinds: readonly KindRow[], got: Components, mapping: Mapping): Promise<{ readonly written: number; readonly lines: readonly string[] }> {
  const lines = got.unread ? [`components: ${got.unread}`] : [];
  if (got.unread && !got.list.length) return { written: 0, lines };
  const field = componentLabel(mapping);
  const people = trackerPeople(ctx, p, mapping, {}, { make: true });
  const made: KindRule[] = [];
  for (const c of [...got.list].sort((a, b) => b.name.localeCompare(a.name))) {
    if (!c.assignee) continue;
    const lost = (why: string): void => void lines.push(`component ${c.name}: new items in it are not assigned here, as ${why}`);
    const value = field?.valueOf(c.name);
    if (!field || !value) {
      lost(field ? 'the mapping gives it no value' : 'the mapping leaves components out');
      continue;
    }
    const who = await people(c.assignee, m.site);
    const owner = who && (await nameOf(ctx, m.org_id, who));
    if (!owner) {
      lost(`the mapping leaves out ${c.assignee.name ?? 'whom it assigns to'}`);
      continue;
    }
    const rule = KindRuleSchema.safeParse({ id: `component-${c.id}`, name: `Assign new items in ${value}`.slice(0, 120), when: { on: 'created' }, if: clauseText({ field: 'label', value: `${field.label}=${value}` }), do: [{ owner }], from: `${COMPONENT_FROM}${c.id}` });
    if (rule.success) made.push(rule.data);
    else lost(`its rule does not fit here: ${rule.error.issues.map((i) => i.message).join('; ').slice(0, 300)}`);
  }
  let written = 0;
  for (const { id, address } of kinds) {
    const kind = await kindById(ctx.db, id);
    if (!kind) continue;
    const room = Math.max(0, KIND_RULES_MAX - (kind.definition.rules ?? []).filter((r) => !r.from?.startsWith(COMPONENT_FROM)).length);
    // The first by name run last, so those past the room are the first ones here.
    const kept = made.slice(Math.max(0, made.length - room));
    if (kept.length < made.length) lines.push(`components: ${made.length - kept.length} assign nobody on ${address}, as a kind keeps at most ${KIND_RULES_MAX} rules`);
    try {
      await keepRules(ctx, p, kind, kept, { from: COMPONENT_FROM, first: true, message: `whom the tracker's components assign: ${kept.length}` });
      written += kept.length;
    } catch (err) {
      if (!(err instanceof HttpError) || err.status >= 500) throw err;
      lines.push(`components of ${address}: whom they assign was not written: ${err.message}`);
    }
  }
  return { written, lines };
}

/** Takes off the kinds' field each component the tracker no longer lists and no item is in; a list read in part takes off none. */
export async function dropGoneComponents(ctx: AppContext, p: Principal, kinds: readonly KindRow[], got: Components, mapping: Mapping): Promise<readonly string[]> {
  const label = keptComponents(mapping);
  if (!label || got.unread || !got.list.length) return [];
  const listed = got.list.map((c) => componentValue(c.name));
  const lines: string[] = [];
  for (const { id, address } of kinds) {
    const kind = await kindById(ctx.db, id);
    const offered = kind?.definition.labels.find((l) => l.name === label && l.several)?.choices ?? [];
    if (!kind || offered.every((v) => listed.includes(v))) continue;
    const held = await ctx.db.query<{ v: string }>('select distinct unnest(string_to_array(labels ->> $2, $3)) as v from item_rows where kind_id = $1 and labels ? $2', [id, label, LIST_SEPARATOR]);
    try {
      await dropChoices(ctx, p, kind, label, new Set([...listed, ...held.map((r) => r.v)]));
    } catch (err) {
      if (!(err instanceof HttpError) || err.status >= 500) throw err;
      lines.push(`components of ${address}: the ones its tracker no longer has stay on the list: ${err.message}`);
    }
  }
  return lines;
}

/** Each component's value by its id, kept for the next read; one renamed or removed since the last makes the field's label owe its items a fill. */
export async function keepComponentNames(ctx: AppContext, m: MirrorRow, got: Components | undefined, mapping: Mapping): Promise<Readonly<Record<string, string>> | undefined> {
  const before = m.setup?.components;
  if (!got || (got.unread && !got.list.length)) return before;
  const now = Object.fromEntries(got.list.map((c) => [c.id, componentValue(c.name)]));
  const moved = Object.entries(before ?? {}).some(([id, value]) => (id in now ? now[id] !== value : !got.unread));
  const field = componentLabel(mapping);
  if (moved && field) await ctx.db.query('update workspace_mirrors set carried = array_remove(carried, $2) where workspace_id = $1', [m.workspace_id, field.label]);
  return now;
}
