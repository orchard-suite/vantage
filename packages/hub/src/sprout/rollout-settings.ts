/**
 * The parts of Sprout's settings that say who has it, what is new for whom,
 * who may use each app, and what admins and people are told (VAN-5021 point
 * 19): how the text at `sprout` writes them, and how they are kept.
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { EFFORTS, type Effort } from './contract.ts';
import { memberRefs, membersOf } from './members.ts';
import type { Member, Rest, Wave } from './rollout.ts';

export const DAY = /^\d{4}-\d{2}-\d{2}$/;
const Who = z.array(z.string().trim().toLowerCase().min(3).max(320));
export const WaveSchema = z
  .object({
    name: z.string().trim().min(1).max(80).describe('What the wave is called'),
    starts: z.string().regex(DAY, 'a day, such as 2026-01-12').optional().describe('The first day its people have Sprout; none is not decided yet'),
    pilot: z.boolean().default(false).describe('Its people try what is new first; one wave at most'),
    who: Who.max(500).default([]).describe('Who is in it: team:<slug>, or a person by sign-in address'),
  })
  .strict();
export const RolloutSchema = z
  .object({
    others_see: z.string().trim().max(300).default('').describe('What someone sees who does not have Sprout yet; none is the day they start'),
    welcome: z.string().trim().max(600).default('').describe('The note in the chat the first time a person opens it'),
    try: z.array(z.string().trim().min(1).max(160)).max(3).default([]).describe('Up to three things to try, offered on the first day'),
    fill_answers: z.boolean().default(true).describe("A person's team and manager are filled in on Your Sprout from the directory; they can change them"),
    pilot_first: z.boolean().default(true).describe('What is new goes to the pilot before everyone, where there is a pilot'),
    pilot_days: z.number().int().min(1).max(30).default(3).describe('How many days the pilot has it at least'),
    pilot_answers: z.number().int().min(10).max(10000).default(200).describe('How many answers it gives there at least'),
    go_back: z.boolean().default(true).describe('It goes back by itself when it fails twice as often as the one before'),
    everyone: z.enum(['ask', 'auto']).default('ask').describe('Whether everyone gets it when an admin says yes, or by itself when it did well'),
  })
  .strict();
export const AppRuleSchema = z
  .object({
    on: z.boolean().default(true).describe('Whether Sprout reaches it at all'),
    for: Who.max(500).default([]).describe('Who may use it: team:<slug>, wave:<name>, or a person by sign-in address; none is everyone'),
    may: z.enum(['read', 'change', 'reach']).default('reach').describe('The most it may do: read; change things that stay the person\'s own; or reach other people, which always waits for the person'),
  })
  .strict();
export const ToldSchema = z
  .object({
    goals: z.boolean().default(true).describe('A goal is missed for an hour'),
    apps: z.boolean().default(true).describe('An app starts to fail more than usual'),
    waiting: z.boolean().default(true).describe('People wait more than 30 seconds for a place'),
    budget: z.boolean().default(true).describe("The month's spending reaches 80% of its limit"),
  })
  .strict();
export const LimitWordsSchema = z
  .object({
    say_reset: z.boolean().default(true).describe('Tell the person when their limit resets'),
    may_ask: z.boolean().default(true).describe('A person at a limit may ask the admins for more'),
  })
  .strict();

/** What a person is offered to try where the organization names nothing of its own. */
export const TRY_DEFAULT: readonly string[] = ['What waits on me today?', 'Find a file I worked on last week', 'Draft a reply to my newest mail'];

export type Rollout = z.output<typeof RolloutSchema>;
const level = z.boolean().default(true);
/** Which thinking levels people may pick; the model's own default is no level, and always stays. */
export const LevelsSchema = z.object({ low: level, medium: level, high: level, xhigh: level, max: level } satisfies Record<Effort, typeof level>).strict();
export type Levels = z.output<typeof LevelsSchema>;
/** Who may use an app of people's own, and the most it may do there. A wave is named, since a wave has no id of its own. */
export interface AppRule {
  readonly on: boolean;
  readonly for: readonly (Member | { readonly kind: 'wave'; readonly id: string })[];
  readonly may: 'read' | 'change' | 'reach';
}
export type Told = z.output<typeof ToldSchema>;
export type LimitWords = z.output<typeof LimitWordsSchema>;

/** The parts as kept. */
export interface StoredRollout {
  readonly waves?: readonly Wave[];
  readonly rest?: Rest;
  readonly rollout?: Rollout;
  readonly apps?: Readonly<Record<string, AppRule>>;
  readonly models_off?: readonly string[];
  readonly levels?: Levels;
  readonly tell_admins?: Told;
  readonly at_limit?: LimitWords;
}

/** The parts as every reader takes them, with what an organization that set none has. */
export interface RolloutConfig {
  /** Who has Sprout, a wave at a time, and when everyone else does (rollout.ts). */
  readonly waves: readonly Wave[];
  readonly rest: Rest;
  readonly rollout: Rollout;
  readonly apps: Readonly<Record<string, AppRule>>;
  readonly modelsOff: ReadonlySet<string>;
  /** The thinking levels a person may pick, weakest first. */
  readonly levels: readonly Effort[];
  readonly tellAdmins: Told;
  readonly atLimit: LimitWords;
}

export const rolloutConfig = (s: StoredRollout): RolloutConfig => ({
  waves: s.waves ?? [],
  rest: s.rest ?? 'now',
  rollout: { ...RolloutSchema.parse({}), ...s.rollout },
  apps: s.apps ?? {},
  modelsOff: new Set(s.models_off ?? []),
  levels: EFFORTS.filter((e) => s.levels?.[e] ?? true),
  tellAdmins: { ...ToldSchema.parse({}), ...s.tell_admins },
  atLimit: { ...LimitWordsSchema.parse({}), ...s.at_limit },
});

/** The parts as their text, people by address and teams by slug. */
export async function rolloutText(db: Db, orgId: string, c: RolloutConfig): Promise<Record<string, unknown>> {
  const waves = await Promise.all(c.waves.map(async (w) => ({ name: w.name, ...(w.starts ? { starts: w.starts } : {}), pilot: w.pilot, who: await memberRefs(db, orgId, w.who) })));
  const apps = await Promise.all(
    Object.entries(c.apps).map(async ([app, r]): Promise<[string, unknown]> => {
      const people = r.for.filter((m): m is Member => m.kind !== 'wave');
      return [app, { for: [...r.for.filter((m) => m.kind === 'wave').map((m) => `wave:${m.id}`), ...(await memberRefs(db, orgId, people))], may: r.may, on: r.on }];
    }),
  );
  return { waves, everyone_else: c.rest, rollout: c.rollout, apps: Object.fromEntries(apps), models_off: [...c.modelsOff], levels: Object.fromEntries(EFFORTS.map((e) => [e, c.levels.includes(e)])), tell_admins: c.tellAdmins, at_limit: c.atLimit };
}

interface RolloutInput {
  readonly waves: readonly z.output<typeof WaveSchema>[];
  readonly everyone_else: Rest;
  readonly rollout: Rollout;
  readonly apps: Readonly<Record<string, z.output<typeof AppRuleSchema>>>;
  readonly models_off: readonly string[];
  readonly levels: Levels;
  readonly tell_admins: Told;
  readonly at_limit: LimitWords;
}

/** The text's parts as they are kept; a wave, team, or person nobody knows is refused by name. */
export async function rolloutFromText(db: Db, orgId: string, t: RolloutInput): Promise<StoredRollout> {
  const waves: Wave[] = [];
  for (const w of t.waves) waves.push({ name: w.name, ...(w.starts ? { starts: w.starts } : {}), pilot: w.pilot, who: await membersOf(db, orgId, w.who) });
  const names = new Map(waves.map((w) => [w.name.toLowerCase(), w.name]));
  const apps: Record<string, AppRule> = {};
  for (const [app, r] of Object.entries(t.apps)) {
    const inWaves = r.for.filter((x) => x.startsWith('wave:')).map((x) => {
      const id = names.get(x.slice(5));
      if (!id) throw badRequest(`apps: ${app}: there is no wave named ${x.slice(5)}`);
      return { kind: 'wave' as const, id };
    });
    if (r.for.length || r.may !== 'reach' || !r.on) apps[app] = { on: r.on, for: [...inWaves, ...(await membersOf(db, orgId, r.for.filter((x) => !x.startsWith('wave:'))))], may: r.may };
  }
  return {
    ...(waves.length ? { waves } : {}),
    ...(t.everyone_else !== 'now' ? { rest: t.everyone_else } : {}),
    ...(differs(t.rollout, RolloutSchema.parse({})) ? { rollout: t.rollout } : {}),
    ...(Object.keys(apps).length ? { apps } : {}),
    ...(t.models_off.length ? { models_off: [...new Set(t.models_off)] } : {}),
    ...(EFFORTS.every((e) => t.levels[e]) ? {} : { levels: t.levels }),
    ...(differs(t.tell_admins, ToldSchema.parse({})) ? { tell_admins: t.tell_admins } : {}),
    ...(differs(t.at_limit, LimitWordsSchema.parse({})) ? { at_limit: t.at_limit } : {}),
  };
}

const differs = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);
