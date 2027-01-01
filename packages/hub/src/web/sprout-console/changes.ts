/**
 * Who changed what of Sprout's settings, in words, and the way back: each
 * change is an audit row that holds what was there before and after, so the
 * page says it from the row, and Undo puts back what is still as that
 * change left it.
 */
import { isDeepStrictEqual } from 'node:util';
import { audit, listAudit, type AuditRow } from '../../audit.ts';
import type { Principal } from '../../auth/principal.ts';
import type { AppContext } from '../../context.ts';
import { maybe } from '../../db/db.ts';
import { badRequest, conflict, forbidden, notFound } from '../../http.ts';
import { hubPolicy, saveTurnCaps, TurnCapsSchema, turnCapsOf } from '../../hub-settings.ts';
import { orgLimits, OrgLimitsSchema, setOrgLimits } from '../../revise/limits.ts';
import { can, overrides } from '../../roles.ts';
import { EFFORTS, type Effort } from '../../sprout/contract.ts';
import { EFFORT_LABELS } from '../../sprout/levels.ts';
import { RETENTION_KEY, retentionDays } from '../../sprout/retention.ts';
import { dayWords, type Wave } from '../../sprout/rollout.ts';
import { restoreSettings } from '../../sprout/settings.ts';
import { setOrgSetting } from '../../org-settings.ts';
import { modelWord } from './facts.ts';

type Bag = Readonly<Record<string, unknown>>;
const bag = (v: unknown): Bag => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Bag) : {});
const list = (v: unknown): readonly string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const fresh = (a: readonly string[], b: readonly string[]): readonly string[] => a.filter((x) => !b.includes(x));
const few = (names: readonly string[]): string => (names.length <= 2 ? names.join(' and ') : `${names[0]} and ${names.length - 1} more`);
const money = (v: unknown): string => (typeof v === 'number' ? (Number.isInteger(v) ? `$${v.toLocaleString('en-US')}` : `$${v.toFixed(2)}`) : 'no limit');
const skillWord = (s: string): string => s.replace(/^[^:]*:/, '').replace(/[-_]+/g, ' ');

/** The keys of two sides that differ. */
const moved = (before: Bag, after: Bag): string[] => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !isDeepStrictEqual(before[k], after[k]));

/** Settings a change of says no more than its name. */
const PLAIN: Readonly<Record<string, string>> = {
  desk_read: "changed the Inbox's morning read",
  seat: 'changed what a bought seat costs',
  capacity: 'changed the servers to plan with',
  hosts: 'changed where a chat runs',
  persona: 'changed the persona chats start with',
  people: 'changed whose chats start on which model',
  rest: 'changed when everyone else starts',
  rollout: 'changed how people start and how new versions arrive',
  tell_admins: 'changed what admins are told',
  at_limit: 'changed what happens at a limit',
};

function waveWords(before: readonly Wave[], after: readonly Wave[]): string {
  const added = after.find((w) => !before.some((b) => b.name === w.name));
  const gone = before.find((b) => !after.some((w) => w.name === b.name));
  if (added && gone) return `renamed ${gone.name} to ${added.name}`;
  if (added) return `added the wave ${added.name}`;
  if (gone) return `took the wave ${gone.name} away`;
  const w = after.find((x) => !isDeepStrictEqual(x, before.find((b) => b.name === x.name)));
  const was = before.find((b) => b.name === w?.name);
  if (!w || !was) return 'changed the waves';
  if (w.starts !== was.starts) return w.starts ? `had ${w.name} start ${dayWords(w.starts)}` : `took the date off ${w.name}`;
  return w.pilot !== was.pilot ? `made ${w.name} ${w.pilot ? '' : 'no longer '}the pilot` : `changed who is in ${w.name}`;
}

/** What a change of Sprout's settings did, one thing said and the rest counted. */
function settingsWords(before: Bag, after: Bag, title: (app: string) => string): string {
  const said = moved(before, after).map((key): string => {
    const [b, a] = [before[key], after[key]];
    if (key === 'web') {
      const [was, now] = [bag(b), bag(a)];
      if (was['on'] !== now['on'] && (was['on'] === true || now['on'] === true)) return `turned the web ${now['on'] ? 'on' : 'off'}`;
      const blocked = fresh(list(now['block']), list(was['block']));
      const freed = fresh(list(was['block']), list(now['block']));
      const only = fresh(list(now['allow']), list(was['allow']));
      const less = fresh(list(was['allow']), list(now['allow']));
      return blocked.length ? `blocked ${few(blocked)}` : freed.length ? `unblocked ${few(freed)}` : only.length ? `had it open only ${few(list(now['allow']))}` : list(now['allow']).length ? `took ${few(less)} off the only sites it may open` : 'let it open any site again';
    }
    if (key === 'records' && !isDeepStrictEqual(bag(a)['holds'] ?? [], bag(b)['holds'] ?? [])) return (bag(a)['holds'] as readonly unknown[] | undefined ?? []).length > (bag(b)['holds'] as readonly unknown[] | undefined ?? []).length ? 'put a hold on conversations' : 'took a hold off conversations';
    if (key === 'records') return bag(a)['mode'] === bag(b)['mode'] ? 'changed how records are kept' : bag(a)['mode'] === 'records' ? 'had conversations kept as records' : 'made conversations private';
    if (key === 'waves') return waveWords((b ?? []) as readonly Wave[], (a ?? []) as readonly Wave[]);
    if (key === 'apps') return `changed what Sprout may do in ${few(moved(bag(b), bag(a)).map(title))}`;
    if (key === 'models_off') return fresh(list(a), list(b)).length ? `turned ${few(fresh(list(a), list(b)).map(modelWord))} off` : `turned ${few(fresh(list(b), list(a)).map(modelWord))} on`;
    if (key === 'levels') {
      const off = (x: Bag): readonly Effort[] => EFFORTS.filter((e) => x[e] === false);
      const [now, was] = [off(bag(a)), off(bag(b))];
      const less = now.filter((e) => !was.includes(e));
      const names = (levels: readonly Effort[]): string => few(levels.map((e) => EFFORT_LABELS[e]));
      return less.length ? `turned ${names(less)} thinking off` : `turned ${names(was.filter((e) => !now.includes(e)))} thinking on`;
    }
    if (key === 'model') return `had chats start on ${modelWord(String(a ?? 'opus'))}`;
    if (key === 'skills') {
      const [off, on] = [fresh(list(bag(a)['off']), list(bag(b)['off'])), fresh(list(bag(b)['off']), list(bag(a)['off']))];
      return off.length ? `turned the skill ${few(off.map(skillWord))} off` : on.length ? `turned the skill ${few(on.map(skillWord))} on` : bag(a)['chief'] !== bag(b)['chief'] ? 'changed what the chief of staff follows' : 'changed which spaces write skills';
    }
    return PLAIN[key] ?? 'changed the settings';
  });
  return said.length > 1 ? `${said[0]}, and ${said.length - 1} more ${said.length === 2 ? 'change' : 'changes'}` : (said[0] ?? 'changed the settings');
}

const LIMIT: Readonly<Record<string, string>> = { dailyUsd: 'a day for each person', monthlyUsd: 'a month for each person', orgMonthlyUsd: 'a month for the organization', SPROUT_TURN_USD: 'for a Sprout answer', SPROUT_BIG_JOB_USD: 'for a long Sprout answer', SPROUT_BUILDER_USD: 'for one stretch of a builder' };

function wordsOf(r: AuditRow, title: (app: string) => string): string | undefined {
  const d = r.details;
  const [before, after] = [bag(d['before']), bag(d['after'])];
  switch (r.what) {
    case 'sprout.settings.save':
      return d['undo'] === true ? `undid a change: ${settingsWords(before, after, title)}` : settingsWords(before, after, title);
    case 'ai.limits.set':
    case 'sprout.turns.set': {
      const key = moved(before, after)[0] ?? '';
      return LIMIT[key] ? `set ${money(after[key])} ${LIMIT[key]}` : 'changed how many steps an answer may take';
    }
    case 'sprout.retention.set':
      return `set ${String(d['after'])} days`;
    case 'sprout.instructions.save':
      return r.target.endsWith('estate') ? 'saved your voice and rules' : undefined;
    case 'sprout.form.set':
      return 'changed the Your Sprout form';
    case 'sprout.persona.set':
      return 'changed a persona';
    case 'sprout.model.set':
      return `had chats start on ${modelWord(String(d['model'] ?? ''))}`;
    case 'sprout.trial.start':
      return `tried ${trialWord(d, r.target, title)} on the pilot`;
    case 'sprout.trial.give':
      return 'gave a new version to everyone';
    case 'sprout.trial.back':
      return 'went back to the version before';
    default:
      return undefined;
  }
}
const trialWord = (d: Bag, target: string, title: (app: string) => string): string => (typeof d['model'] === 'string' ? modelWord(d['model']) : target === 'sprout/rules' ? 'new rules' : `version ${String(d['version'] ?? '')} of ${title(target.replace(/^sprout\//, ''))}`);

export interface Change {
  readonly id: string;
  readonly who: string;
  readonly did: string;
  readonly at: Date;
  /** The reader may put it back, and nothing changed the same part since. */
  readonly undo: boolean;
}

const UNDO = new Set(['sprout.settings.save', 'ai.limits.set', 'sprout.turns.set', 'sprout.retention.set']);
/** What only a Platform admin moves, whichever way. */
const platforms = (r: AuditRow): boolean => r.what === 'sprout.retention.set' || (r.what === 'ai.limits.set' && moved(bag(r.details['before']), bag(r.details['after'])).includes('orgMonthlyUsd')) || (r.what === 'sprout.settings.save' && moved(bag(r.details['before']), bag(r.details['after'])).includes('records'));

/** The parts a change moved, by a name no two kinds of change share. */
const partsOf = (r: AuditRow): string[] => (r.what === 'sprout.retention.set' ? ['keep_days'] : moved(bag(r.details['before']), bag(r.details['after'])).map((k) => `${r.what === 'sprout.settings.save' ? '' : `${r.what} `}${k}`));

export async function changesOf(ctx: AppContext, p: Principal, title: (app: string) => string, limit = 6): Promise<Change[]> {
  const [mine, org] = await Promise.all([listAudit(ctx.dbRead, p.orgId, p.userId, false, { target: 'sprout', limit: 40 }), listAudit(ctx.dbRead, p.orgId, p.userId, false, { target: `org:${p.orgId}`, limit: 40 })]);
  const rows = [...mine, ...org.filter((r) => UNDO.has(r.what))].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  const said = rows.flatMap((r) => {
    const did = wordsOf(r, title);
    return did ? [{ r, did }] : [];
  });
  const later = new Set<string>();
  const out: (Omit<Change, 'who'> & { readonly by: string })[] = [];
  for (const { r, did } of said) {
    const parts = UNDO.has(r.what) ? partsOf(r) : [];
    const undo = parts.length > 0 && !parts.some((x) => later.has(x)) && can(p, 'sprout', 'act') && (overrides(p) || !platforms(r));
    parts.forEach((x) => later.add(x));
    if (out.length < limit) out.push({ id: r.id, by: r.who, did, at: new Date(r.at), undo });
  }
  const names = new Map((await ctx.dbRead.query<{ id: string; name: string }>('select id, coalesce(display_name, email, subject) as name from users where id = any($1::text[])', [out.map((c) => c.by)])).map((u) => [u.id, u.name]));
  return out.map(({ by, ...c }) => ({ ...c, who: names.get(by) ?? 'Vantage' }));
}

/** Puts back what one change moved, where it is still as that change left it. */
export async function undoChange(ctx: AppContext, p: Principal, id: string): Promise<void> {
  if (!can(p, 'sprout', 'act')) throw forbidden("only a System admin changes Sprout's settings (VAN-2034)");
  const r = await maybe<AuditRow>(ctx.db, 'select id, who, what, surface, target, details, agent, run, run_kind, at from audit where org_id = $1 and id = $2', [p.orgId, id]);
  if (!r || !UNDO.has(r.what)) throw notFound(`change ${id}`);
  if (platforms(r) && !overrides(p)) throw forbidden('only a Platform admin puts that back');
  const [before, after] = [r.details['before'], r.details['after']];
  if (r.what === 'sprout.settings.save') return restoreSettings(ctx, p, bag(before), bag(after));
  const again = (): never => { throw conflict('That was changed again since, so it cannot be undone from here.'); };
  const told = (was: unknown, now: unknown): Promise<void> => audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: r.what, surface: p.surface, target: r.target, details: { before: was, after: now, undo: true } });
  if (r.what === 'sprout.retention.set') {
    const now = await retentionDays(ctx, p.orgId);
    if (now !== after || typeof before !== 'number') again();
    await setOrgSetting(ctx.db, p.orgId, RETENTION_KEY, before);
    return told(now, before);
  }
  const parts = moved(bag(before), bag(after));
  if (r.what === 'ai.limits.set') {
    const now = await orgLimits(ctx.db, ctx.config, p.orgId);
    if (parts.some((k) => !isDeepStrictEqual(bag(now)[k], bag(after)[k]))) again();
    const next = OrgLimitsSchema.safeParse({ ...now, ...Object.fromEntries(parts.map((k) => [k, bag(before)[k]])) });
    if (!next.success) throw badRequest('What was there before no longer fits the limits as they are now.');
    await setOrgLimits(ctx.db, p.orgId, p.userId, next.data);
    return told(now, next.data);
  }
  const now = await hubPolicy(ctx, p.orgId);
  if (parts.some((k) => !isDeepStrictEqual(bag(now)[k], bag(after)[k]))) again();
  const part = (of: unknown): Bag => Object.fromEntries(parts.map((k) => [k, bag(of)[k]]));
  await saveTurnCaps(ctx, p.orgId, TurnCapsSchema.parse(turnCapsOf({ ...now, ...part(before) })));
  return told(part(now), part(before));
}
