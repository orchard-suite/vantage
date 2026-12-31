/**
 * The rules a kind of item keeps (VAN-3176): what starts one, what must
 * hold, and the plain acts that follow. A rule is data in the kind's file,
 * so it is versioned and copied with it. The hub runs it with no model
 * call, through the same gate as a person's own act, and it reaches
 * nothing outside the hub.
 */
import { z } from 'zod';

/** The most rules one kind keeps. */
export const KIND_RULES_MAX = 100;
/** The most acts one rule makes. */
export const RULE_ACTS_MAX = 20;
/** How deep steps may sit inside steps. */
export const RULE_NEST_MAX = 4;
/** The most text one act writes. */
export const RULE_TEXT_MAX = 4000;

const state = z.string().regex(/^[a-z][a-z0-9-]*$/);
const query = z.string().trim().min(1).max(2000);
const words = z.string().trim().min(1).max(RULE_TEXT_MAX);
const label = z.string().regex(/^[a-z][a-z0-9_]*$/);
/** One value or several, kept as a list. */
const listOf = <T extends z.ZodType<string>>(one: T) => z.union([one, z.array(one).min(1).max(40)]).transform((v): string[] => (Array.isArray(v) ? v : [v]));

/** What a rule may link one item to another by. */
export const RULE_RELS = ['part-of', 'waits-on', 'relates', 'duplicates', 'came-from'] as const;

/** Which items an act lands on, from the one the rule started on. */
export const RULE_TARGETS = ['item', 'parent', 'parts', 'siblings', 'waits', 'waited-on', 'relates'] as const;
export type RuleTarget = (typeof RULE_TARGETS)[number];

/** Who set an event off, on a request or any item someone asked for: a person who works in its space, or one who asked for it. */
const by = z.enum(['team', 'asker']).optional().describe('Who did it: team, a person who works in the item\'s space and did not ask for it; or asker, one who did. Anyone when it says neither');

export const RuleWhenSchema = z
  .union([
    z.object({ on: z.literal('created') }).strict().describe('A new item of the kind is made'),
    z.object({ on: z.literal('moved'), from: listOf(state).optional(), to: listOf(state).optional(), by }).strict().describe('An item moves: from any of the states named, to any of the states named; every move when it names none'),
    z.object({ on: z.literal('changed'), fields: listOf(z.string().regex(/^[a-z][a-z0-9_]*$/)).optional() }).strict().describe('A field changes: title, body, owner, tags, or a label by its name; any of them when it names none'),
    z.object({ on: z.literal('noted'), by }).strict().describe('Someone writes a note'),
    z.object({ on: z.literal('linked'), rel: listOf(z.enum(RULE_RELS)).optional() }).strict().describe('A link is made from the item: part-of, waits-on, relates, duplicates, or came-from'),
    z.object({ at: z.string().trim().min(9).max(120), find: query.optional() }).strict().describe('A time, as five cron fields in the estate\'s time zone (0 9 * * 1 is Monday at 9). It runs on each item of the kind that find names, at most 50 a run; with no find it runs once, on no item'),
    z.object({ press: z.string().trim().min(1).max(60) }).strict().describe('A person presses the button with these words on an item'),
  ])
  .describe('What starts the rule: an item event (on), a time (at), or a person\'s press (press)');

const fileAct = z
  .object({
    title: words.pipe(z.string().max(300)),
    kind: z.string().max(120).optional().describe('The kind of the new item, by its address or its slug here; the rule\'s own kind when it names none'),
    body: words.optional(),
    set: z.record(label, z.union([z.string().max(2000), z.number()])).optional().describe('Its labels'),
    owner: z.string().max(200).optional().describe('Who answers for it, as in owner'),
    tag: z.string().max(400).optional(),
    link: z.enum(['parts', ...RULE_RELS]).optional().describe('How it hangs on the item the act lands on: parts makes it a part of that item, and any other word links it to that item. No link when it names none'),
  })
  .strict();

/** The verbs an act may be; each act is one of them. */
export const RULE_VERBS = ['move', 'set', 'title', 'tag', 'owner', 'note', 'link', 'file', 'tell'] as const;
export type RuleVerb = (typeof RULE_VERBS)[number];

const actFields = {
  on: z.enum(RULE_TARGETS).optional().describe('Which items it lands on: the item the rule started on (item, and when it names none), its parent, its parts, the other parts of its parent (siblings), the items that wait on it (waits), the items it waits on (waited-on), or the ones it relates to'),
  if: query.optional().describe('A query (guide#queries) each of those items must match, or the act leaves it alone'),
  parts: query.optional().describe('A query every part of that item must match; an item with no parts never does'),
  move: state.optional().describe('The state it moves to, through the kind\'s own gate'),
  note: words.optional().describe('A note to write; with move, the note the move carries'),
  set: z.record(label, z.union([z.string().max(2000), z.number(), z.null()])).optional().describe('Labels to set, by name; null clears one'),
  title: words.pipe(z.string().max(300)).optional(),
  tag: z.string().trim().min(1).max(400).optional().describe('Tags to put on, and with a dash before one, to take off: urgent, -later'),
  owner: z.string().trim().min(1).max(200).optional().describe('Who answers for it: an email, team:<slug>, asker, actor (who made the event or pressed the button), or none'),
  link: z.object({ rel: z.enum(RULE_RELS), to: z.string().min(1).max(40).describe('The item it is linked to, by key, or parent') }).strict().optional(),
  file: fileAct.optional().describe('A new item'),
  tell: z
    .object({ who: listOf(z.string().min(1).max(200)).describe('Who hears it, inside this hub: owner, asker, holders, watchers, actor, leads, an email, or team:<slug>'), say: words })
    .strict()
    .optional()
    .describe('A notice in the hub to people here. A rule never writes to anyone outside'),
};

type OneAct = z.output<z.ZodObject<typeof actFields>>;
type OneActInput = z.input<z.ZodObject<typeof actFields>>;
/** One act, or steps of its own: `do` for each item it lands on that holds what it asks, `else` for each that does not. */
export interface RuleAct extends OneAct {
  readonly do?: RuleAct[] | undefined;
  readonly else?: RuleAct[] | undefined;
}
export interface RuleActInput extends OneActInput {
  readonly do?: RuleActInput[] | undefined;
  readonly else?: RuleActInput[] | undefined;
}

export const RuleActSchema: z.ZodType<RuleAct, RuleActInput> = z.lazy(() =>
  z
    .object({
      ...actFields,
      do: z.array(RuleActSchema).min(1).max(RULE_ACTS_MAX).optional().describe('Steps of its own, in place of an act: what it asks is asked once, then they are made in order on each item it lands on. To them, on: item is that item'),
      else: z.array(RuleActSchema).min(1).max(RULE_ACTS_MAX).optional().describe('With do: the steps for each item that does not hold what it asks'),
    })
    .strict()
    .superRefine((a, ctx) => {
      const say = (message: string): void => ctx.addIssue({ code: 'custom', message });
      const verbs = RULE_VERBS.filter((v) => a[v] !== undefined && !(v === 'note' && a.move !== undefined));
      if (a.do) {
        if (verbs.length) say(`steps of its own (do) hold every act: move ${verbs.join(' and ')} into them`);
        if (a.else && a.if === undefined && a.parts === undefined) say('else needs something asked: an if or a parts');
        return;
      }
      if (a.else) say('else goes with do');
      if (verbs.length !== 1) say(`an act does one thing: one of ${RULE_VERBS.join(', ')} (a move may carry a note), or do with steps of its own; this one ${verbs.length ? `has ${verbs.join(' and ')}` : 'has none'}`);
    }),
);

/** Every act among these and inside them, each with how deep it sits and whether it still lands on the item the rule started on. */
export function* everyAct(acts: readonly RuleAct[], depth = 1, itself = true): Generator<{ readonly act: RuleAct; readonly depth: number; readonly itself: boolean }> {
  for (const act of acts) {
    const own = itself && (act.on === undefined || act.on === 'item');
    yield { act, depth, itself: own };
    yield* everyAct([...(act.do ?? []), ...(act.else ?? [])], depth + 1, own);
  }
}

export const KindRuleSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]*$/).max(80).describe('Its id in the kind, which its history and its count of runs keep'),
    name: z.string().trim().min(1).max(200).describe('What it does, as a person reads it on an item\'s history: Close the parent when every part is done'),
    off: z.literal(true).optional().describe('Kept, and never run'),
    alone: z.literal(true).optional().describe('Never started by what another rule did; with none, one rule may start another, at most 5 deep'),
    when: RuleWhenSchema,
    if: query.optional().describe('A query (guide#queries) the item must match for the rule to run'),
    parts: query.optional().describe('A query every part of the item must match; an item with no parts never does'),
    do: z.array(RuleActSchema).min(1).max(RULE_ACTS_MAX).describe('Its acts, in order. Each is one a person could make by hand, and one refused stops the rest'),
    from: z.string().max(200).optional().describe('The tracker\'s own rule it was copied from, which the mirror keeps and writes again'),
  })
  .strict()
  .superRefine((r, ctx) => {
    const all = [...everyAct(r.do)];
    if (all.filter((x) => !x.act.do).length > RULE_ACTS_MAX) ctx.addIssue({ code: 'custom', path: ['do'], message: `a rule makes at most ${RULE_ACTS_MAX} acts, those inside its steps too` });
    if (all.some((x) => x.depth > RULE_NEST_MAX)) ctx.addIssue({ code: 'custom', path: ['do'], message: `steps sit at most ${RULE_NEST_MAX} deep` });
  });

export const KindRulesSchema = z
  .array(KindRuleSchema)
  .max(KIND_RULES_MAX)
  .superRefine((rules, ctx) => {
    const seen = new Set<string>();
    for (const [i, r] of rules.entries()) {
      if (seen.has(r.id)) ctx.addIssue({ code: 'custom', path: [i, 'id'], message: `two rules are named ${r.id}` });
      seen.add(r.id);
    }
  });

export type KindRule = z.output<typeof KindRuleSchema>;
export type RuleWhen = z.output<typeof RuleWhenSchema>;
export type KindRuleInput = z.input<typeof KindRuleSchema>;
