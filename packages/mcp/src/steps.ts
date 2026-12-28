/**
 * The words a step and a grant share between the agent door and the hub.
 * A step is only for a presence (ORC-2007, VAN-3188): the person's own
 * body, their own sign-in or passkey, a secret only they hold (typed on
 * the card, never sent by an agent), or another human. An act the hub
 * keeps for people is a step too, since its card grants it. An act a
 * machine can do that needs only a yes is an approval, and a fact the
 * person holds is a question with fields; neither is ever a step. And the
 * acts a person may grant their agents once, which a step of `needs: act`
 * names so its card offers the grant.
 * And how the hub can tell a step is done by itself (VAN-3188): a step
 * names one place to look and what done reads as there, or says why no
 * machine can see it.
 */
import { z } from 'zod';

export const STEP_NEEDS = ['body', 'sign-in', 'secret', 'human', 'act'] as const;
export type StepNeeds = (typeof STEP_NEEDS)[number];

/** A need a step kept before ORC-2007 took the catch-all away: an old step still reads, and none is filed with it. */
export type HeldStepNeeds = StepNeeds | 'hands';

/** The needs that say why no tool can do the act, so a step of one says why in a line. */
export const PRESENCE_NEEDS: readonly StepNeeds[] = ['body', 'sign-in', 'human'];

/** Where each kind of need goes when it is not a presence (ORC-2007): what a refusal names. */
export const NOT_A_STEP = 'A step is only for a presence: the person\'s body, their own sign-in or passkey, a secret only they hold, or another human (ORC-2007). An act a machine can do that needs only their yes is an approval: ask for the run of the Orrery action that does it, and its approval goes to them; with no action for it, ask them a yes or no question (asks yes) and do it yourself on their yes. A fact only they hold, such as names a setting needs, is a question with fields (ask with fields): their answer is the yes, and you write the values. A test, a comparison, or a judgment of whether work is right is yours to run, and what it shows is your proof, never a step (VAN-3188). Work the item does not need is never asked';

/** A title that opens by asking its person to check work, in place of an act that changes something. */
const CHECKING = /^(?:please\s+)?(?:re-?|double-?\s?)?(?:check(?!\s+(?:in|out|into)\b)|compare|verify|validate|test|try|inspect|judge|review|confirm|make sure|see (?:if|whether|that)|look (?:at|over|through|whether)|(?:say|tell)\b.*\b(?:if|whether))\b/i;

/** Whether a step asks its person to check work (VAN-3188): an agent's part, whatever presence the step claims. */
export const asksToCheck = (title: string): boolean => CHECKING.test(title.trim());

/** What an agent does in place of a step that asks its person to check: what the refusal says. */
export const CHECK_IT_YOURSELF = 'A person never checks work (VAN-3188, VAN-3135): set the test up, run it, compare what it shows, and tick the line with that. When only a sign-in, a device, or another human stands in the way of your test, the step is that one act, named as what they do ("Sign in to the ops console"), with verify saying what you run after it. Whether they like the result is feedback they give after it ships, and blocks nothing';

export const GRANT_ACTS = ['fold', 'status', 'undo-run', 'run', 'job', 'reorganize'] as const;
export type GrantAct = (typeof GRANT_ACTS)[number];

/** The most steps one job hands its person at once. */
export const STEPS_MAX = 8;

/** The longest line a check shows a person: what it found, or why no machine can see. */
export const STEP_LINE_MAX = 200;

const WHERE = ['connector', 'catalog', 'tool', 'hub'] as const;

/** A thing the estate's catalog keeps, as kind/key. The catalog takes any text as a key, so a key may hold a space or a slash. */
export const CatalogThingSchema = z.string().regex(/^[a-z][a-z0-9_]*\/./, 'kind/key').max(300);

/** What the person will change, each by the address its own system gives it. */
export const StepWatchSchema = z.array(z.string().min(3).max(500)).min(1).max(5);

/**
 * How the hub tells a step is done without asking (VAN-3188). One place to
 * look, in the member that already keeps that sight: a call an http
 * connector makes, as a named check does (VAN-3063); one fact on a thing
 * in the estate's catalog, read as the person who asked; a tool on the
 * gate's shelf, called as the step's own person; or an address on this
 * hub, read as text. And what done reads as there. The hub looks when the
 * card is made and opened, when an event says the place or a thing the
 * check watches changed, and on its own clock. The hub keeps no address
 * and no credential of another system: the member that owns the sight does.
 */
export const StepCheckSchema = z
  .object({
    connector: z.string().min(1).max(120).optional().describe('An http connector on this hub, by name, or space/connector, in a space you author: it makes the call with its own headers and secrets, as a named check does (guide#checks)'),
    path: z.string().min(1).max(500).optional().describe("With connector: added to the connector's URL. Default the URL itself"),
    catalog: CatalogThingSchema.optional().describe("A thing in the estate's catalog, as kind/key: workload/pricing-service. The hub reads it there as your person, so it sees only what they may. The catalog says when the thing changed, and the hub looks at once"),
    tool: z.string().min(1).max(120).optional().describe("A tool on the gate's shelf, by name, called at its read level as the step's own person, with their rights and never a key of the hub's. A hub nothing calls a shelf tool for says it cannot see, and asks them"),
    args: z.record(z.string(), z.unknown()).optional().describe('With tool: what the tool is called with'),
    hub: z.string().min(1).max(300).optional().describe('An address on this hub, as vantage_read takes one: shop/orders#nodes.api, SHOP-2001#status. It is one you can read now, and the hub reads it as your person from then on'),
    read: z.string().min(1).max(200).optional().describe('With connector, catalog, or tool: JSONPath to the value read from the answer: $.attributes.enabled, or $.fields.health on a thing in the catalog'),
    pass: z.array(z.string().min(1).max(200)).min(1).max(20).optional().describe('With connector, catalog, or tool: the values that mean done, each as text ("true", "enabled", "3"); any other value, no value, or a failed call means not yet'),
    has: z.string().min(1).max(200).optional().describe('With hub: the step is done when the text there has these words'),
    lacks: z.string().min(1).max(200).optional().describe('With hub: the step is done when the text there no longer has these words'),
    watch: StepWatchSchema.optional().describe("What the person will change, when that is not the place the check reads: each by the address its own system gives it, such as a secret's URL. The estate's event that one changed makes the hub look at once; the hub looks on its own clock all the same"),
    found: z.string().min(1).max(STEP_LINE_MAX).describe('What a person reads when it passes, as a plain sentence: "Both tokens are in the vault."'),
  })
  .strict()
  .superRefine((c, ctx) => {
    const where = WHERE.filter((k) => c[k] !== undefined);
    if (where.length !== 1) return ctx.addIssue({ code: 'custom', message: `a check looks in one place: exactly one of ${WHERE.join(', ')}` });
    if (c.hub !== undefined) {
      if ((c.has === undefined) === (c.lacks === undefined)) ctx.addIssue({ code: 'custom', message: 'a check of a hub address says has or lacks, one of them: the words that mean done' });
      if (c.read !== undefined || c.pass !== undefined || c.path !== undefined || c.args !== undefined) ctx.addIssue({ code: 'custom', message: 'read, pass, path, and args go with connector, catalog, or tool; a hub address takes has or lacks' });
      return;
    }
    if (c.read === undefined || c.pass === undefined) ctx.addIssue({ code: 'custom', message: 'a check through a connector, the catalog, or a tool says read (JSONPath to the value) and pass (the values that mean done)' });
    if (c.has !== undefined || c.lacks !== undefined) ctx.addIssue({ code: 'custom', message: 'has and lacks go with hub; a connector, the catalog, or a tool takes read and pass' });
    if (c.path !== undefined && c.connector === undefined) ctx.addIssue({ code: 'custom', message: 'path goes with connector' });
    if (c.args !== undefined && c.tool === undefined) ctx.addIssue({ code: 'custom', message: 'args goes with tool' });
  });
export type StepCheck = z.output<typeof StepCheckSchema>;

/** The step needs the hub sees end by itself, so they carry no check: a secret is typed on the card, and an act a person grants is granted there. */
export const seenByHub = (s: { readonly needs?: HeldStepNeeds | undefined; readonly act?: GrantAct | undefined }): boolean => s.needs === 'secret' || (s.needs === 'act' && s.act !== undefined);
