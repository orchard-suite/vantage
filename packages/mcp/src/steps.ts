/**
 * The words a step and a grant share between the agent door and the hub.
 * Why only the person can do a step: their own sign-in, passkey, or
 * account in another system; an act the hub keeps for people; a secret
 * only they hold, which they type on the card and no agent ever sends; or
 * anything else only their hands do. And the acts a person may grant their agents
 * once, which a step of `needs: act` names so its card offers the grant.
 * And how the hub can tell a step is done by itself (VAN-3188): a step
 * names one place to look and what done reads as there, or says why no
 * machine can see it.
 */
import { z } from 'zod';

export const STEP_NEEDS = ['sign-in', 'act', 'secret', 'hands'] as const;
export type StepNeeds = (typeof STEP_NEEDS)[number];

export const GRANT_ACTS = ['fold', 'status', 'undo-run', 'run', 'job', 'reorganize'] as const;
export type GrantAct = (typeof GRANT_ACTS)[number];

/** The most steps one job hands its person at once. */
export const STEPS_MAX = 8;

/** The longest line a check shows a person: what it found, or why no machine can see. */
export const STEP_LINE_MAX = 200;

const WHERE = ['connector', 'url', 'hub'] as const;

/**
 * How the hub tells a step is done without asking (VAN-3188). One place to
 * look: a call an http connector makes, as a named check does (VAN-3063);
 * an address in another system, read as the step's own person; or an
 * address on this hub, read as text. And what done reads as there. The
 * hub looks when the card is made and opened, when an event says the place
 * or a thing the check watches changed, and on its own clock.
 */
export const StepCheckSchema = z
  .object({
    connector: z.string().min(1).max(120).optional().describe('An http connector on this hub, by name, or space/connector, in a space you author: it makes the call with its own headers and secrets, as a named check does (guide#checks)'),
    path: z.string().min(1).max(500).optional().describe("With connector: added to the connector's URL. Default the URL itself"),
    url: z.string().url().startsWith('https://').max(500).optional().describe("An https address in another system, read with a GET as the step's own person, with their rights and never a key of the hub's. A hub with no way to read as a person says it cannot see, and asks them"),
    hub: z.string().min(1).max(300).optional().describe('An address on this hub, as vantage_read takes one: shop/orders#nodes.api, SHOP-2001#status. It is one you can read now, and the hub reads it as your person from then on'),
    read: z.string().min(1).max(200).optional().describe('With connector or url: JSONPath to the value read from the answer: $.attributes.enabled'),
    pass: z.array(z.string().min(1).max(200)).min(1).max(20).optional().describe('With connector or url: the values that mean done, each as text ("true", "enabled", "3"); any other value, no value, or a failed call means not yet'),
    has: z.string().min(1).max(200).optional().describe('With hub: the step is done when the text there has these words'),
    lacks: z.string().min(1).max(200).optional().describe('With hub: the step is done when the text there no longer has these words'),
    watch: z.array(z.string().min(3).max(500)).min(1).max(5).optional().describe("What the person will change, when that is not the place the check reads: each by the address its own system gives it, such as a secret's URL. The estate's event that one changed makes the hub look at once; the hub looks on its own clock all the same"),
    found: z.string().min(1).max(STEP_LINE_MAX).describe('What a person reads when it passes, as a plain sentence: "Both tokens are in the vault."'),
  })
  .strict()
  .superRefine((c, ctx) => {
    const where = WHERE.filter((k) => c[k] !== undefined);
    if (where.length !== 1) return ctx.addIssue({ code: 'custom', message: `a check looks in one place: exactly one of ${WHERE.join(', ')}` });
    if (c.hub !== undefined) {
      if ((c.has === undefined) === (c.lacks === undefined)) ctx.addIssue({ code: 'custom', message: 'a check of a hub address says has or lacks, one of them: the words that mean done' });
      if (c.read !== undefined || c.pass !== undefined || c.path !== undefined) ctx.addIssue({ code: 'custom', message: 'read, pass, and path go with connector or url; a hub address takes has or lacks' });
      return;
    }
    if (c.read === undefined || c.pass === undefined) ctx.addIssue({ code: 'custom', message: 'a check through a connector or a url says read (JSONPath to the value) and pass (the values that mean done)' });
    if (c.has !== undefined || c.lacks !== undefined) ctx.addIssue({ code: 'custom', message: 'has and lacks go with hub; a connector or a url takes read and pass' });
    if (c.path !== undefined && c.connector === undefined) ctx.addIssue({ code: 'custom', message: 'path goes with connector; a url is whole' });
  });
export type StepCheck = z.output<typeof StepCheckSchema>;

/** The step needs the hub sees end by itself, so they carry no check: a secret is typed on the card, and an act a person grants is granted there. */
export const seenByHub = (s: { readonly needs?: StepNeeds | undefined; readonly act?: GrantAct | undefined }): boolean => s.needs === 'secret' || (s.needs === 'act' && s.act !== undefined);
