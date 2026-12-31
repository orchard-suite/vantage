/**
 * Named checks (VAN-3063). A kind declares a check, and a stage of its
 * delivery path names it as evidence. The hub calls nothing itself: each
 * run of the http connector a check names is handed the calls due, for every
 * open item that stands at a stage naming the check or one proof move
 * before it. The run's answers come back in its batch; each is kept as an
 * event on its item, with what it read, and the item is worked out again,
 * so a pass moves it on as any evidence does.
 */
import type { CheckAnswer, CheckCall } from '@vantage/connectors';
import type { KindCheck } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { SourceRow } from '../sources/repo.ts';
import { parseCommitTarget } from './commit-target.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import type { KindDef, KindRow } from './kinds.ts';
import type { Appended } from './notify-items.ts';
import type { ItemState } from './state.ts';
import { dueStepChecks, keepStepAnswer } from './step-checks.ts';
import { stepOfCheck } from './question-shape.ts';
import { append, HUB, stateById } from './store.ts';
import { turnWoken, wakeAnswered } from './wake.ts';
import { rework, tellReworked } from './worked.ts';
import { turnAnswered } from '../sprout/answer-back.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** The most calls one run is handed. */
const CALLS_MAX = 200;

/** Seconds a call may take when its check names none. */
const TIMEOUT = 10;

/** Whether a check names this connector: by its slug or name in the kind's own space, or as space/connector anywhere. */
export function namesConnector(ref: string, kindSpace: string, source: Pick<SourceRow, 'workspace_id' | 'slug' | 'name'>, sourceSpace: string): boolean {
  if (ref.includes('/')) return ref === `${sourceSpace}/${source.slug}`;
  return kindSpace === source.workspace_id && (ref === source.slug || ref === source.name);
}

/** The states where an item is checked for a check: each stage that names it, and each state a proof move leads from into one. */
export function checkedFrom(def: Pick<KindDef, 'states' | 'moves'>, check: string): Set<string> {
  const stages = def.states.filter((s) => s.evidence?.some((e) => e.check === check)).map((s) => s.id);
  const from = def.moves.filter((m) => stages.includes(m.to) && (m.who ?? []).includes('proof')).map((m) => m.from);
  return new Set([...stages, ...from]);
}

/** A template over the item filled in: {{key}} and {{commit}}, its newest commit as host/owner/name@sha. */
export function fill(text: string, item: Pick<ItemState, 'key' | 'links'>): string {
  const newest = item.links.flatMap((l) => (l.rel === 'proof' ? (parseCommitTarget(l.target) ?? []) : [])).sort((a, b) => b.at.localeCompare(a.at))[0];
  const values: Readonly<Record<string, string>> = { key: item.key, commit: newest ? `${newest.repository}@${newest.sha}` : '' };
  return text.replace(/\{\{\s*(key|commit)\s*\}\}/g, (_m, name: string) => encodeURIComponent(values[name] ?? '').replace(/%2F/g, '/').replace(/%40/g, '@'));
}

/** One call a check makes for an item. */
export function callOf(name: string, check: KindCheck, item: Pick<ItemState, 'key' | 'links'>): CheckCall {
  const body = check.body ? Object.fromEntries(Object.entries(check.body).map(([k, v]) => [k, fill(v, item)])) : undefined;
  return {
    item: item.key,
    check: name,
    ...(check.path ? { path: fill(check.path, item) } : {}),
    method: check.method ?? (body ? 'POST' : 'GET'),
    ...(body ? { body } : {}),
    read: check.read,
    pass: check.pass,
    timeout: check.timeout ?? TIMEOUT,
  };
}

/** The calls due on this connector's next run: every check that names it, for each open item standing where the check is read, and every open step whose check names it (VAN-3188). */
export async function dueChecks(db: Db, source: SourceRow): Promise<CheckCall[]> {
  const kinds = await db.query<KindRow>("select * from item_kinds where org_id = $1 and definition ? 'checks'", [source.org_id]);
  const space = (await workspaceById(db, source.workspace_id))?.slug ?? '';
  const calls: CheckCall[] = await dueStepChecks(db, source, space);
  for (const k of kinds) {
    for (const [name, check] of Object.entries(k.definition.checks ?? {})) {
      if (!namesConnector(check.connector, k.workspace_id, source, space)) continue;
      const states = [...checkedFrom(k.definition, name)];
      if (!states.length) continue;
      const ids = await db.query<{ id: string }>("select id from items where kind_id = $1 and state = any($2::text[]) and class = 'in-progress' order by updated_at desc limit $3", [k.id, states, CALLS_MAX]);
      for (const { id } of ids) {
        const s = await stateById(db, id);
        if (s && !s.discarded) calls.push(callOf(name, check, s));
        if (calls.length >= CALLS_MAX) return calls;
      }
    }
  }
  return calls;
}

/** Keeps each answer a run gave as an event on its item, and works each item out again; an answer for an item or a check the org does not have is this run's warning. */
export async function keepChecks(ctx: AppContext, source: SourceRow, answers: readonly CheckAnswer[]): Promise<{ kept: number; moved: string[]; warnings: string[] }> {
  const told: Appended[] = [];
  const warnings: string[] = [];
  const { woken, ...out } = await itemTransaction(ctx.db, async (tx) => {
    const rows = await tx.query<{ id: string; key: string }>('select id, key from items where org_id = $1 and key = any($2::text[])', [source.org_id, [...new Set(answers.map((a) => a.item))]]);
    const byKey = new Map(rows.map((r) => [r.key, r.id]));
    await lockItems(tx, rows.map((r) => r.id));
    const touched = new Set<string>();
    let kept = 0;
    for (const a of answers) {
      const id = byKey.get(a.item);
      let s = id ? await stateById(tx, id, true) : undefined;
      if (!s) {
        warnings.push(`check ${a.check} answered for ${a.item}, which no item is`);
        continue;
      }
      // A step's check is the step's own, not its kind's: a pass answers the step (VAN-3188).
      if (stepOfCheck(a.check) !== undefined) {
        const after = await keepStepAnswer(ctx, tx, source.org_id, s, a, source.slug, told);
        if (after !== s) {
          touched.add(after.id);
          kept++;
        }
        continue;
      }
      const kind = await maybe<KindRow>(tx, 'select * from item_kinds where id = $1', [s.kindId]);
      if (!kind?.definition.checks?.[a.check]) {
        warnings.push(`check ${a.check} answered for ${a.item}, whose kind declares no such check`);
        continue;
      }
      const members = await membersOf(tx, source.org_id, kind.definition);
      const data = { type: 'checked', check: a.check, pass: a.pass, connector: source.slug, ...(a.read !== undefined ? { read: a.read } : {}), ...(a.error ? { error: a.error } : {}) } as const;
      s = await append(tx, { orgId: source.org_id, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} ${a.pass ? 'passed' : 'failed'} check ${a.check}`, named: (x) => namedBy(kind.definition, x, members) });
      touched.add(s.id);
      kept++;
    }
    const moved = touched.size ? await rework(tx, source.org_id, touched, told) : [];
    return { kept, moved, woken: await wakeAnswered(tx, told) };
  });
  await tellReworked(ctx, told);
  await turnAnswered(ctx, told);
  await turnWoken(ctx, woken);
  return { ...out, warnings };
}
