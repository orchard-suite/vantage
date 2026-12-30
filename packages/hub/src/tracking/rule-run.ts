/**
 * One run of a kind's rule (VAN-3176): what must hold is asked, then its
 * acts are made in order, with no model call. Each act is the verb a
 * person's own act calls (`write.ts`), so it is an event through the one
 * gate, made as the rule and named on the item's history. A run reaches
 * the items of its kind's space alone, and tells only people of this hub.
 *
 * A run's id comes from what started it, and each act carries the run and
 * its place as its idempotency key, and what steps of a rule asked is kept
 * on the run: a run cut short and tried again goes on from where it stood,
 * down the same path, and makes nothing twice.
 */
import type { KindRule, RuleAct } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { personByAddress, personLabels } from '../auth/people.ts';
import { sha256 } from '../crypto.ts';
import { dayOf } from '../day.ts';
import { HttpError } from '../http.ts';
import { leadsOf } from '../leads.ts';
import { notifyPerson } from '../notify/notify.ts';
import { flowHref } from '../web/flow-page.ts';
import { itemLink } from '../text/links.ts';
import { findItem, type Found } from './access.ts';
import { attests } from './gate.ts';
import { kindNamed, type KindRow } from './kinds.ts';
import { withRequired } from './labels.ts';
import { ownerLabels, ownerKey, teamsNamed } from './owner.ts';
import { matching } from './routine-fire.ts';
import { FILL, filedKind, ruleActor } from './rules.ts';
import type { LabelValue } from './state.ts';
import { tagsAfter } from './tags.ts';
import { isWorked } from './worked.ts';
import { link, move, note, put, type WriteAnswer } from './write.ts';

/** How deep rules may start one another before the hub stops the chain. */
export const RULE_DEPTH = 5;
/** How many runs in a row may fail before the hub stops a rule. */
export const RULE_FAILURES = 5;
/** The most items one act lands on. */
export const RULE_REACH = 200;

/** What started a run: an item event, the clock's minute, or a person's press. */
export type RuleCause = { readonly event: string; readonly type: string } | { readonly schedule: string } | { readonly press: string };

export interface RuleStart {
  readonly kind: KindRow;
  readonly space: { readonly id: string; readonly slug: string };
  readonly rule: KindRule;
  readonly cause: RuleCause;
  /** The item it runs on; none for a rule on a time with no find. */
  readonly item?: { readonly id: string; readonly key: string };
  /** The person who made the event or pressed, by id; none when nobody in person did. */
  readonly by?: string | null;
  /** How deep in a chain of rules it is; 1 for one no rule started. */
  readonly depth?: number;
}

/** What one run did: how many acts it made, and why it stopped where one was refused. */
export interface RuleRan {
  readonly run: string;
  readonly acts: number;
  readonly error?: string;
  /** It left the item alone: what must hold did not. */
  readonly held?: false;
  /** It ended before, and was asked for again: nothing was made, and it was counted then. */
  readonly again?: true;
}

type Target = { readonly id: string; readonly key: string };

const errorText = (err: unknown): string => (err as Error).message.slice(0, 1000);

/** The items an act lands on, from the item the run is on: those of the kind's own space, oldest first. */
async function targetsOf(db: Db, spaceId: string, itemId: string, on: RuleAct['on']): Promise<{ id: string; key: string }[]> {
  const to = (sql: string): Promise<{ id: string; key: string }[]> => db.query(`select i.id, i.key from items i where i.workspace_id = $2 and i.id in (${sql}) order by i.created_at, i.id limit ${RULE_REACH + 1}`, [itemId, spaceId]);
  const parent = "select target from item_links where item_id = $1 and rel = 'part-of'";
  const found =
    on === 'parent'
      ? await to(parent)
      : on === 'parts'
        ? await to("select item_id from item_links where target = $1 and rel = 'part-of'")
        : on === 'siblings'
          ? await to(`select item_id from item_links where rel = 'part-of' and item_id <> $1 and target in (${parent})`)
          : on === 'waits'
            ? await to("select item_id from item_links where target = $1 and rel = 'waits-on'")
            : on === 'waited-on'
              ? await to("select target from item_links where item_id = $1 and rel = 'waits-on'")
              : on === 'relates'
                ? await to("select target from item_links where item_id = $1 and rel = 'relates' union select item_id from item_links where target = $1 and rel = 'relates'")
                : await to('select $1::text');
  if (found.length > RULE_REACH) throw new HttpError(409, `it lands on more than ${RULE_REACH} items at once; narrow what it lands on`);
  return found;
}

/** Whether an item matches a query, and every part of it another; a part the space does not hold matches nothing. */
async function holds(ctx: AppContext, p: Principal, item: { readonly id: string; readonly key: string }, want: { readonly if?: string | undefined; readonly parts?: string | undefined }): Promise<boolean> {
  if (want.if !== undefined && !(await matching(ctx, p, want.if, [item.id])).has(item.key)) return false;
  if (want.parts === undefined) return true;
  const parts = await ctx.db.query<{ id: string }>("select i.id from item_links l join items i on i.id = l.item_id where l.target = $1 and l.rel = 'part-of'", [item.id]);
  return parts.length > 0 && (await matching(ctx, p, want.parts, parts.map((x) => x.id))).size === parts.length;
}

/** The words a text may hold in braces, read from the item the run is on. */
interface Words {
  readonly of: (name: string) => string;
}

async function wordsOf(ctx: AppContext, start: RuleStart, f: Found | undefined): Promise<Words> {
  const i = f?.item;
  const people = await personLabels(ctx.db, [i?.askerId, start.by]);
  const owners = i?.owner ? await ownerLabels(ctx.db, [i.owner]) : undefined;
  const parentId = i?.links.find((l) => l.rel === 'part-of')?.target;
  const parent = parentId ? (await maybe<{ key: string }>(ctx.db, 'select key from items where id = $1', [parentId]))?.key : undefined;
  const own: Readonly<Record<string, string | undefined>> = {
    title: i?.title,
    key: i?.key,
    state: i ? (f!.kind.definition.states.find((s) => s.id === i.state)?.text ?? i.state) : undefined,
    url: i ? itemLink(ctx, start.space.slug, i.key) : undefined,
    owner: i?.owner ? owners?.get(ownerKey(i.owner)) : undefined,
    asker: i?.askerId ? people.get(i.askerId) : undefined,
    actor: start.by ? people.get(start.by) : undefined,
    parent,
    today: dayOf(),
  };
  return { of: (name) => own[name] ?? (i?.labels[name] === undefined ? '' : String(i.labels[name])) };
}

const DAY = 86_400_000;

/** A text with its words in braces filled in; a date takes days added to or taken from it, and a word the item has nothing for is left out. */
export function filled(text: string, words: Words): string {
  return text.replace(FILL, (_all, name: string, days: string | undefined) => {
    const v = words.of(name);
    if (!days || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    return new Date(Date.parse(v) + Number(days) * DAY).toISOString().slice(0, 10);
  });
}

/** Labels as a write takes them: texts filled in, and a number field's text as a number. */
function labelsOf(def: KindRow['definition'], set: Readonly<Record<string, string | number | null>>, words: Words): Record<string, LabelValue | null> {
  return Object.fromEntries(
    Object.entries(set).map(([name, v]) => {
      const text = typeof v === 'string' ? filled(v, words) : v;
      const l = def.labels.find((x) => x.name === name);
      const numeric = (l?.type === 'number' || l?.type === 'money') && typeof text === 'string' && text !== '' && !Number.isNaN(Number(text));
      return [name, text === '' ? null : numeric ? Number(text) : text];
    }),
  );
}

/** Who an act gives an item to, in the form a write takes: an address, a team, or null for nobody; undefined when it names someone the run does not have. */
function givenTo(who: string, item: Found['item'] | undefined, by: string | null | undefined): string | null | undefined {
  if (who === 'none') return null;
  if (who === 'asker') return item?.askerId ? `user:${item.askerId}` : undefined;
  if (who === 'actor') return by ? `user:${by}` : undefined;
  return who;
}

/** The people a notice names, by id: those of the item, the space's leads, a person by address, or a team's. */
async function heardBy(ctx: AppContext, start: RuleStart, who: readonly string[], item: Found['item'] | undefined): Promise<string[]> {
  const team = async (ids: readonly string[]): Promise<string[]> => (ids.length ? (await ctx.db.query<{ user_id: string }>('select distinct user_id from team_members where team_id = any($1::text[])', [[...ids]])).map((r) => r.user_id) : []);
  const out: string[] = [];
  for (const w of who) {
    if (w === 'owner') out.push(...(!item?.owner ? [] : item.owner.kind === 'user' ? [item.owner.id] : await team([item.owner.id])));
    else if (w === 'asker') out.push(...(item?.askerId ? [item.askerId] : []));
    else if (w === 'holders') out.push(...(item?.holders ?? []), ...(item?.claim ? [item.claim.userId] : []));
    else if (w === 'watchers') out.push(...(item?.watchers ?? []));
    else if (w === 'actor') out.push(...(start.by ? [start.by] : []));
    else if (w === 'leads') out.push(...(await leadsOf(ctx.db, await spaceRow(ctx.db, start.space.id))).map((l) => l.userId));
    else if (w.startsWith('team:')) {
      const ids = await teamsNamed(ctx.db, start.kind.org_id, w);
      if (!ids.length) throw new HttpError(404, `no team ${w.slice(5)} in this organization`);
      out.push(...(await team(ids)));
    } else {
      const id = await personByAddress(ctx.db, start.kind.org_id, w);
      if (!id) throw new HttpError(404, `no person ${w} in this organization`);
      out.push(id);
    }
  }
  return [...new Set(out)];
}

const spaceRow = async (db: Db, id: string): Promise<{ id: string; slug: string; owner_user_id: string | null }> => (await maybe(db, 'select id, slug, owner_user_id from workspaces where id = $1', [id]))!;

interface Making {
  readonly ctx: AppContext;
  readonly p: Principal;
  readonly start: RuleStart;
  readonly run: string;
  readonly words: Words;
}

/** Makes one act on one item, or on none for a run that has none; undefined when it names someone the item does not have. */
async function make(m: Making, a: RuleAct, step: string, target: Target | undefined): Promise<WriteAnswer | undefined> {
  const { ctx, p, start, words } = m;
  const idem = `rule:${m.run}:${step}:${target?.key ?? 'none'}`;
  const on = target ? await findItem(ctx, p, target.key) : undefined;
  const text = (t: string): string => filled(t, words);
  if (a.file) {
    const owner = a.file.owner === undefined ? undefined : givenTo(a.file.owner, on?.item, start.by);
    const under = a.file.link === 'parts' || a.file.link === 'part-of';
    const into = a.file.kind ? filedKind(start.kind.address, a.file.kind) : start.kind.address;
    const def = into === start.kind.address ? start.kind.definition : ((await kindNamed(ctx.db, start.kind.org_id, into))?.definition ?? start.kind.definition);
    // Work the hub files never fails for want of a label its kind requires.
    const given = Object.entries(labelsOf(def, a.file.set ?? {}, words)).filter((x): x is [string, LabelValue] => x[1] !== null);
    const labels = withRequired(def, Object.fromEntries(given), String(on?.item.labels['type'] ?? '') || undefined);
    const made = await put(ctx, p, { kind: into, title: text(a.file.title), byHub: true, ...(a.file.body ? { body: text(a.file.body) } : {}), labels, ...(owner !== undefined ? { owner } : {}), ...(a.file.tag ? { tags: tagsAfter([], a.file.tag) } : {}), ...(under && target ? { parent: target.key } : {}), ...(start.by ? { asker: start.by } : {}) }, idem);
    if (a.file.link && !under && target) await link(ctx, p, made.key, { rel: a.file.link, target: target.key }, `${idem}:link`);
    return made;
  }
  if (a.tell) {
    const say = text(a.tell.say);
    const people = await heardBy(ctx, start, a.tell.who, on?.item);
    if (!people.length) return undefined;
    const title = say.split('\n')[0]!.slice(0, 200);
    for (const userId of people) await notifyPerson(ctx, { orgId: p.orgId, workspaceId: start.space.id, userId, kind: 'rule', title, body: `${say}\n\n${start.rule.name}, a rule of ${start.kind.name}.`, ...(target ? { link: itemLink(ctx, start.space.slug, target.key), item: target.key } : {}), once: idem });
    if (!target) return { status: 'done', line: `told ${people.length}`, key: '' };
    const names = [...(await personLabels(ctx.db, people)).values()].join(', ');
    return note(ctx, p, target.key, `Told ${names}: ${say}`.slice(0, 4000), idem);
  }
  if (!on || !target) throw new HttpError(409, 'there is no item to change');
  const def = on.kind.definition;
  if (a.move) {
    if (on.item.state === a.move) return { status: 'unchanged', line: '', key: target.key };
    const via = def.moves.find((x) => x.from === on.item.state && x.to === a.move);
    if (via && isWorked(def) && attests(def, via)) throw new HttpError(409, `${target.key}'s state comes from its proof, so a rule never reports it done`);
    return move(ctx, p, target.key, { to: a.move, note: a.note ? text(a.note) : undefined }, idem);
  }
  if (a.set) return put(ctx, p, { item: target.key, labels: labelsOf(def, a.set, words) }, idem);
  if (a.title) return put(ctx, p, { item: target.key, title: text(a.title), byHub: true }, idem);
  if (a.tag) return put(ctx, p, { item: target.key, tags: tagsAfter(on.item.tags, a.tag) }, idem);
  if (a.owner) {
    const owner = givenTo(a.owner, on.item, start.by);
    return owner === undefined ? undefined : put(ctx, p, { item: target.key, owner }, idem);
  }
  if (a.link) {
    const to = a.link.to === 'parent' ? words.of('parent') : a.link.to;
    return to ? link(ctx, p, target.key, { rel: a.link.rel, target: to }, idem) : undefined;
  }
  return note(ctx, p, target.key, text(a.note!), idem);
}

const asRule = (start: RuleStart, run: string): Principal => ({ userId: ruleActor(start.kind.id, start.rule.id), orgId: start.kind.org_id, subject: start.rule.name, teamIds: [], surface: 'system', via: 'none', rule: { kindId: start.kind.id, workspaceId: start.space.id, id: start.rule.id, run } });

/** Runs a rule once. A refused act stops the rest, and the run keeps why; one that finds nothing to do leaves no run. */
export async function runRule(ctx: AppContext, start: RuleStart): Promise<RuleRan> {
  const { rule, cause, item } = start;
  const run = (await sha256(JSON.stringify([start.kind.id, rule.id, cause, item?.id ?? null]))).slice(0, 32);
  const p = asRule(start, run);
  const before = await maybe<{ ended_at: Date | null; acts: number; chose: Record<string, boolean> }>(ctx.db, 'select ended_at, acts, chose from rule_runs where id = $1', [run]);
  if (before?.ended_at) return { run, acts: before.acts, again: true };
  let acts = 0;
  let error: string | undefined;
  let kept = !!before;
  const keep = async (): Promise<void> => {
    if (kept) return;
    await ctx.db.query('insert into rule_runs (id, org_id, kind_id, rule_id, cause, depth) values ($1, $2, $3, $4, $5, $6) on conflict do nothing', [run, start.kind.org_id, start.kind.id, rule.id, JSON.stringify({ ...cause, ...(item ? { item: item.key } : {}), ...(start.by ? { by: start.by } : {}) }), start.depth ?? 1]);
    kept = true;
  };
  try {
    // A run that began goes on: its own acts may have moved the item past what had to hold.
    if (!before && item && !(await holds(ctx, p, item, rule))) return { run, acts: 0, held: false };
    if ((start.depth ?? 1) > RULE_DEPTH) throw new HttpError(409, `rules started one another ${RULE_DEPTH} deep, so the hub stopped the chain here`);
    const words = await wordsOf(ctx, start, item ? await findItem(ctx, p, item.key) : undefined);
    const chose = new Map(Object.entries(before?.chose ?? {}));
    /** Whether an item holds what steps of a rule ask, asked once a run: the steps themselves may change the answer. */
    const chosen = async (a: RuleAct, step: string, t: Target): Promise<boolean> => {
      if (a.if === undefined && a.parts === undefined) return true;
      const at = `${step}:${t.key}`;
      const had = chose.get(at);
      if (had !== undefined) return had;
      const yes = await holds(ctx, p, t, a);
      if (yes || a.else) {
        await keep();
        await ctx.db.query('update rule_runs set chose = chose || $2::jsonb where id = $1', [run, JSON.stringify({ [at]: yes })]);
      }
      return yes;
    };
    const each = async (steps: readonly RuleAct[], under: string, from: Target | undefined): Promise<void> => {
      for (const [n, a] of steps.entries()) {
        const step = `${under}${n}`;
        for (const t of from ? await targetsOf(ctx.db, start.space.id, from.id, a.on) : [undefined]) {
          if (a.do) {
            if (!t) throw new HttpError(409, 'there is no item for its steps to land on');
            const yes = await chosen(a, step, t);
            await each((yes ? a.do : a.else) ?? [], `${step}${yes ? '.' : '!'}`, t);
            continue;
          }
          if (t && !(await holds(ctx, p, t, a))) continue;
          await keep();
          if ((await make({ ctx, p, start, run, words }, a, step, t))?.status === 'done') acts++;
        }
      }
    };
    await each(rule.do, '', item);
  } catch (err) {
    if (!(err instanceof HttpError)) ctx.log.warn('rule.failed', { kind: start.kind.address, rule: rule.id, error: err as Error });
    error = errorText(err);
    await keep();
  }
  if (!kept) return { run, acts: 0 };
  if (!acts && !error && !before) await ctx.db.query('delete from rule_runs where id = $1', [run]);
  else await ctx.db.query('update rule_runs set ended_at = now(), acts = $2, error = $3 where id = $1', [run, acts, error ?? null]);
  ctx.log.info('rule.ran', { kind: start.kind.address, rule: rule.id, run, item: item?.key ?? null, acts, error: error ?? null });
  return { run, acts, ...(error ? { error } : {}) };
}

/**
 * Counts what a rule's runs did, all of one start together: a schedule's
 * run over many items fails once, however many refused it. Failing again
 * and again stops the rule, and its space's leads are told why.
 */
export async function tally(ctx: AppContext, start: Pick<RuleStart, 'kind' | 'space' | 'rule'>, ran: readonly RuleRan[]): Promise<void> {
  const fresh = ran.filter((r) => !r.again);
  const did = fresh.filter((r) => r.acts > 0).length;
  const error = fresh.find((r) => r.error)?.error;
  if (!did && !error) return;
  const row = (await ctx.db.query<{ failures: number; stopped_at: Date | null }>(
    `update kind_rules set runs = runs + $3, last_run_at = case when $3 > 0 then now() else last_run_at end,
            failures = case when $4::text is null then 0 else failures + 1 end, last_error = $4,
            stopped_at = case when $4::text is not null and failures + 1 >= ${RULE_FAILURES} then coalesce(stopped_at, now()) else stopped_at end
      where kind_id = $1 and rule_id = $2 returning failures, stopped_at`,
    [start.kind.id, start.rule.id, did, error ?? null],
  ))[0];
  if (!row?.stopped_at || !error) return;
  const link = new URL(`${flowHref(start.space.slug, start.kind.address)}#rules`, ctx.config.PUBLIC_URL).toString();
  for (const lead of await leadsOf(ctx.db, await spaceRow(ctx.db, start.space.id))) {
    await notifyPerson(ctx, { orgId: start.kind.org_id, workspaceId: start.space.id, userId: lead.userId, kind: 'rule', title: `The rule "${start.rule.name}" stopped`, body: `It failed ${row.failures} times in a row, so the hub stopped it. The last time: ${error}. Fix the rule or the item, then turn it on again on the lifecycle page of ${start.kind.name}.`, link, once: `rule-stopped:${start.kind.id}:${start.rule.id}:${row.stopped_at.toISOString()}` });
  }
}
