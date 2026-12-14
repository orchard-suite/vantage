/**
 * A cap that names what ends it lifts itself (VAN-3173). Steering takes
 * `until` beside `cap`: an item, or a decision record. The cap holds until
 * the item is done, or the record is deprecated, superseded, or declined.
 * Then the hub takes the cap, its `why`, and its `until` off in one write
 * of its own, audited with what ended it, and tells the person who set it.
 * A cap with no `until` stays until a person lifts it.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { audit } from '../audit.ts';
import { badRequest } from '../http.ts';
import { notifyPerson } from '../notify/notify.ts';
import { placedByRef, refOf } from '../decisions/repo.ts';
import { steeringOf, type ProgramLimits, type Rules } from './rules.ts';
import { STEERING } from './text.ts';

/** A record's statuses that end a cap waiting on it. */
const RETIRED = new Set(['deprecated', 'superseded', 'declined']);

/** What an `until` names, read now: whether it has come, and how to name it to a person. */
export interface Until {
  readonly ref: string;
  readonly title: string;
  readonly url: string;
  readonly ended: boolean;
  readonly workspaceId: string;
}

/** An `until` as the hub reads it: an item by key, else a record by its citation; undefined when it names neither. */
export async function untilOf(ctx: AppContext, orgId: string, ref: string): Promise<Until | undefined> {
  const key = ref.trim().toUpperCase();
  const item = await maybe<{ key: string; title: string; class: string; workspace_id: string; slug: string }>(
    ctx.db,
    'select i.key, i.title, i.class, i.workspace_id, w.slug from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = $2',
    [orgId, key],
  );
  const base = ctx.config.PUBLIC_URL;
  if (item) return { ref: item.key, title: item.title, url: `${base}/w/${item.slug}/work/${item.key}`, ended: item.class === 'done', workspaceId: item.workspace_id };
  const record = await placedByRef(ctx.db, orgId, key);
  if (!record) return undefined;
  const slug = (await maybe<{ slug: string }>(ctx.db, 'select slug from workspaces where id = $1', [record.workspace_id]))?.slug ?? '';
  return { ref: refOf(record), title: record.title, url: `${base}/w/${slug}/decisions/${refOf(record)}`, ended: RETIRED.has(record.status), workspaceId: record.workspace_id };
}

/** Every `until` a scope's rules name, at the scope and for each program. */
const untilsIn = (rules: Rules): string[] => [rules.until, ...Object.values(rules.programs ?? {}).map((x) => x.until)].filter((u): u is string => Boolean(u));

/** Refuses an `until` that names no item and no record the hub holds. */
export async function checkUntils(ctx: AppContext, orgId: string, scope: string, rules: Rules): Promise<void> {
  for (const u of untilsIn(rules)) if (!(await untilOf(ctx, orgId, u))) throw badRequest(`scopes.${scope}: until ${u} names no item and no decision record (guide#steering-a-department)`);
}

/** A program's limits with an ended cap taken off; the same object when nothing ended. */
function lifted(x: ProgramLimits, ended: ReadonlySet<string>): ProgramLimits {
  if (!x.until || !ended.has(x.until.toUpperCase())) return x;
  const { cap: _cap, why: _why, until: _until, ...rest } = x;
  return rest;
}

/** A scope's own cap, why, and until, as they stand. */
const pick = (r: Rules): Pick<Rules, 'cap' | 'why' | 'until'> => ({ ...(r.cap !== undefined ? { cap: r.cap } : {}), ...(r.why ? { why: r.why } : {}), ...(r.until ? { until: r.until } : {}) });

/** Takes off every cap whose `until` has come; answers how many it lifted. */
export async function liftEnded(ctx: AppContext, orgId: string): Promise<number> {
  const steering = await steeringOf(ctx.db, orgId);
  const named = [...new Set([...steering.values()].flatMap((s) => untilsIn(s.rules).map((u) => u.toUpperCase())))];
  if (!named.length) return 0;
  const read = new Map<string, Until>();
  for (const u of named) {
    const x = await untilOf(ctx, orgId, u);
    if (x?.ended) read.set(u, x);
  }
  if (!read.size) return 0;
  const ended = new Set(read.keys());
  let count = 0;
  for (const s of steering.values()) {
    const before = s.rules;
    const scopeEnds = before.until && ended.has(before.until.toUpperCase());
    const { cap: _cap, why: _why, until: _until, programs: _programs, ...rest } = before;
    const programs = Object.fromEntries(Object.entries(before.programs ?? {}).map(([id, x]) => [id, lifted(x, ended)] as const).filter(([, x]) => Object.keys(x).length));
    const after: Rules = { ...(scopeEnds ? rest : { ...rest, ...pick(before) }), ...(Object.keys(programs).length ? { programs } : {}) };
    const gone = untilsIn(before).filter((u) => ended.has(u.toUpperCase()));
    if (!gone.length) continue;
    await write(ctx.db, ctx, orgId, s.scope, before, after, gone.map((u) => read.get(u.toUpperCase())!));
    count += gone.length;
  }
  return count;
}

async function write(db: Db, ctx: AppContext, orgId: string, scope: string, before: Rules, after: Rules, by: readonly Until[]): Promise<void> {
  const setBy = await maybe<{ set_by: string | null }>(db, 'select set_by from steering where org_id = $1 and scope = $2', [orgId, scope]);
  await db.transaction(async (tx) => {
    await tx.query('update steering set rules = $3, set_at = now() where org_id = $1 and scope = $2', [orgId, scope, JSON.stringify(after)]);
    await audit(tx, ctx.log, { orgId, who: 'hub', what: 'steering.lift', surface: 'worker', target: STEERING, details: { scope, ended: by.map((u) => u.ref), before, after } });
  });
  ctx.metrics.steeringChanges.add(1);
  ctx.log.info('steering.lifted', { scope, ended: by.map((u) => u.ref) });
  if (!setBy?.set_by) return;
  for (const u of by)
    await notifyPerson(ctx, {
      orgId,
      userId: setBy.set_by,
      workspaceId: u.workspaceId,
      kind: 'proof',
      title: `A limit on ${scope} lifted`,
      body: `${u.ref} (${u.title}) ended, so the limit that waited on it is off. Nothing else in the steering changed.`,
      link: u.url,
      once: `lift:${scope}:${u.ref}`,
    });
}
