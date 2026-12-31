/**
 * The organization's time settings (VAN-3095), text at the address `time`:
 * when a working day runs and the hours it expects, the categories time off an item logs to,
 * and the charge lines each program names for each period, as the
 * organization's time system names them, and where a week is submitted
 * (VAN-3096), and the rate an hour that prices logged time against an
 * outcome's budget (VAN-0007). Everyone in the organization reads it; a
 * System admin writes it, and a scope's steward may change that scope's own
 * charge lines.
 */
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { audit, type Surface } from '../audit.ts';
import { sha256 } from '../crypto.ts';
import { badRequest, forbidden } from '../http.ts';
import { knownAs } from '../auth/people.ts';
import { listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';
import { can } from '../roles.ts';
import { queueTargets } from '../tracking/target-queue.ts';

/** The address of the settings. */
export const TIME = 'time';

/** The days of a week, Sunday first, as a timesheet lays them out. */
export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** The hours a workday expects when the organization names none: 8:00 Monday to Friday. */
export const DEFAULT_EXPECTED: Readonly<Record<Weekday, number>> = { sun: 0, mon: 8, tue: 8, wed: 8, thu: 8, fri: 8, sat: 0 };

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a day is YYYY-MM-DD');
const HOURS = z.number().min(0).max(24);
const SLUG = z.string().regex(/^[a-z0-9][a-z0-9-]{0,40}$/, 'an id is lower case letters, digits, and hyphens');

/** A charge line's keys, as the time system names them: the project, the task under it, its code, and the ids the time system reads. */
const LineKeys = {
  project: z.string().min(1).max(200),
  task: z.string().max(200).optional(),
  code: z.string().max(100).optional(),
  'project-id': z.string().max(100).optional(),
  'service-item': z.string().max(200).optional(),
};

const LineSchema = z
  .object({ id: SLUG, from: DAY.optional().describe('The first day it may be charged; none is from always'), to: DAY.optional().describe('The last day it may be charged; none is until changed'), ...LineKeys })
  .strict();

const CategorySchema = z
  .object({ id: SLUG, name: z.string().min(1).max(80), line: z.object(LineKeys).strict().optional().describe('The charge line time in this category goes to when it is against no program') })
  .strict();

/** Where weeks are submitted (VAN-3096): nothing is sent until an admin sets the endpoint and turns it on. */
const SubmitSchema = z
  .object({
    on: z.boolean().default(false),
    endpoint: z
      .string()
      .url()
      .refine((u) => u.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u), 'the endpoint is https, or http on localhost for a trial')
      .optional()
      .describe("The organization's own service that takes a week in Vantage's schema (/api/v1/time/schema/1)"),
    secret: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,199}$/).optional().describe('A secret in the hub\'s store: each post is signed with it in X-Vantage-Signature'),
  })
  .strict()
  .refine((s) => !s.on || !!s.endpoint, 'submit: on needs an endpoint');

/** What an hour of logged time costs the organization, one blended rate, so no person's pay is written anywhere. */
const RateSchema = z
  .object({ hour: z.number().positive().max(100_000), currency: z.string().regex(/^[A-Z]{3}$/, 'a currency is its three-letter code, such as USD') })
  .strict();

/** When a working day runs when the organization names no hours. */
export const DEFAULT_WORKDAY = { from: '09:00', to: '17:00' } as const;

/** When a working day runs, by the hub's clock (VAN-3155 point 16): every day that expects hours runs from the one to the other. */
const WorkdaySchema = z
  .object({
    from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a time is HH:MM, such as 09:00'),
    to: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, 'a time is HH:MM, such as 17:00'),
  })
  .strict()
  .refine((d) => d.from < d.to, 'a working day ends after it starts');

export const TimeSettingSchema = z
  .object({
    workday: WorkdaySchema.default({ ...DEFAULT_WORKDAY }).describe("When a working day runs, in the hub's time zone; a lane's targets count these hours, on each day that expects any and is no day off"),
    expected: z.object(Object.fromEntries(WEEKDAYS.map((d) => [d, HOURS.optional()])) as Record<Weekday, z.ZodOptional<typeof HOURS>>).strict().default({}).describe('Hours a workday expects; a day left out takes the default'),
    categories: z.array(CategorySchema).default([]),
    'charge-lines': z.record(z.string().min(1), z.array(LineSchema)).default({}).describe('Scope id to the charge lines it names, each for its period'),
    submit: SubmitSchema.default({ on: false }),
    rate: RateSchema.optional().describe("What an hour of logged time costs; an epic's spend prices its hours at it"),
  })
  .strict();

export type TimeSetting = z.output<typeof TimeSettingSchema>;
export type ChargeLine = z.output<typeof LineSchema>;
export type Category = z.output<typeof CategorySchema>;
export type Rate = z.output<typeof RateSchema>;
export type LineFields = Pick<ChargeLine, 'project' | 'task' | 'code' | 'project-id' | 'service-item'>;

const KEY = 'time';

/** The organization's settings; one that set none expects 8:00 Monday to Friday and names no categories or lines. */
export async function timeSetting(db: Db, orgId: string): Promise<TimeSetting> {
  const stored = await orgSetting(db, orgId, KEY);
  const parsed = TimeSettingSchema.safeParse(stored ?? {});
  return parsed.success ? parsed.data : TimeSettingSchema.parse({});
}

/** The hours a day expects, by its weekday. */
export function expectedOn(s: TimeSetting, day: string): number {
  const wd = WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]!;
  return s.expected[wd] ?? DEFAULT_EXPECTED[wd];
}

/** Whether a line may be charged on a day. */
export const lineOn = (l: ChargeLine, day: string): boolean => (!l.from || l.from <= day) && (!l.to || day <= l.to);

/** The text form: every expected hour spelled out, so a reader sees the defaults it runs on. */
export function timeText(s: TimeSetting): string {
  const expected = Object.fromEntries(WEEKDAYS.map((d) => [d, s.expected[d] ?? DEFAULT_EXPECTED[d]]));
  return stringify({ workday: s.workday, expected, categories: s.categories, 'charge-lines': s['charge-lines'], submit: s.submit, ...(s.rate ? { rate: s.rate } : {}) }, { lineWidth: 0 });
}

export async function timeThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const text = timeText(await timeSetting(ctx.db, p.orgId));
  return { address: TIME, version: (await sha256(text)).slice(0, 16), text };
}

export function timeOutline(s: TimeSetting): string[] {
  const lines = Object.entries(s['charge-lines']);
  return [
    `${TIME}  the organization's time settings: the working day, expected hours, categories, charge lines, and the rate an hour (guide#time-and-timesheets)`,
    `workday  ${s.workday.from} to ${s.workday.to}`,
    `expected  ${WEEKDAYS.map((d) => `${d} ${s.expected[d] ?? DEFAULT_EXPECTED[d]}`).join(', ')}`,
    `categories  ${s.categories.length ? s.categories.map((c) => c.id).join(', ') : 'none'}`,
    `charge-lines  ${lines.length ? lines.map(([scope, ls]) => `${scope} (${ls.length})`).join(', ') : 'none yet'}`,
    `rate  ${s.rate ? `${s.rate.hour} ${s.rate.currency} an hour` : "none: logged hours count nothing against an epic's budget"}`,
    `submit  ${s.submit.on ? `on, to ${s.submit.endpoint}${s.submit.secret ? ', signed' : ''}` : 'off: nothing is sent'}`,
  ];
}

export function parseTimeText(text: string): TimeSetting {
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`the time settings are not YAML: ${(err as Error).message}`);
  }
  const r = TimeSettingSchema.safeParse(raw);
  if (!r.success) throw badRequest(`the time settings do not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'text'}: ${i.message}`).join('; ')}`);
  const s = r.data;
  const ids = new Set<string>();
  for (const c of s.categories) {
    if (ids.has(c.id)) throw badRequest(`category ${c.id} is named twice`);
    ids.add(c.id);
  }
  for (const [scope, lines] of Object.entries(s['charge-lines'])) {
    const seen = new Set<string>();
    for (const l of lines) {
      if (seen.has(l.id)) throw badRequest(`charge line ${scope}/${l.id} is named twice; give each line of a scope its own id`);
      seen.add(l.id);
      if (l.from && l.to && l.to < l.from) throw badRequest(`charge line ${scope}/${l.id} ends before it starts`);
    }
  }
  return s;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Writes the settings. Whoever acts in the Organization room changes anything; a scope's steward
 * changes only the charge lines of the scopes they steward, and the write
 * says which part it refused.
 */
export async function writeTime(ctx: AppContext, p: Principal, text: string, surface: Surface): Promise<{ status: 'saved' | 'unchanged'; version: string; message: string }> {
  const next = parseTimeText(text);
  const before = await timeSetting(ctx.db, p.orgId);
  const version = (await sha256(timeText(next))).slice(0, 16);
  if (timeText(next) === timeText(before)) return { status: 'unchanged', version, message: `unchanged: ${TIME}` };
  if (!can(p, 'organization', 'act')) {
    if (!same(next.workday, before.workday) || !same(next.expected, before.expected) || !same(next.categories, before.categories) || !same(next.submit, before.submit) || !same(next.rate, before.rate)) throw forbidden('only whoever acts in the Organization room changes the working day, the expected hours, the categories, submission, and the rate; a steward changes their own scope\'s charge lines');
    const changed = [...new Set([...Object.keys(next['charge-lines']), ...Object.keys(before['charge-lines'])])].filter((k) => !same(next['charge-lines'][k], before['charge-lines'][k]));
    const scopes = new Map((await listScopes(ctx.db, p.orgId, (await scopeSetting(ctx.db, p.orgId)).source)).map((s) => [s.id, s]));
    for (const id of changed) {
      const steward = scopes.get(id)?.steward;
      const addresses = [steward, ...(scopes.get(id)?.stewardAddresses ?? [])].filter((x): x is string => !!x);
      let mine = false;
      for (const a of addresses) if (await knownAs(ctx.db, p.orgId, p.userId, a)) mine = true;
      if (!mine) throw forbidden(`charge-lines.${id}: only its steward or a Platform admin changes a scope's charge lines`);
    }
  }
  await setOrgSetting(ctx.db, p.orgId, KEY, next);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'time.settings', surface, target: TIME });
  // Hours that moved move when a request's targets run out.
  if (!same(next.workday, before.workday) || !same(next.expected, before.expected)) await queueTargets(ctx.db, p.orgId);
  return { status: 'saved', version, message: `saved ${TIME}` };
}
