/**
 * What a claim rests on (VAN-3221): one support line for one reason, the
 * same in a document's `claims:` and `evidence:`, a record's `rests_on:`,
 * and a proposal's `evidence:`. A line names its source and quotes it, or
 * says the reason in the writer's own words. A leaf ends a chain: an
 * axiom, an observation anyone could repeat, or an assumption by name.
 */
import { z } from 'zod';

/** What a line is, strongest first. */
export const SUPPORT_KINDS = ['proof', 'measurement', 'observation', 'test', 'quote', 'inference'] as const;
export type SupportKind = (typeof SUPPORT_KINDS)[number];

/** Where a chain may end. */
export const LEAF_KINDS = ['axiom', 'observation', 'assumption'] as const;
export type LeafKind = (typeof LEAF_KINDS)[number];

/** The shortest quote the hub looks for: fewer characters are found in any text. */
export const QUOTE_MIN = 8;
/** The most lines one claim holds. */
export const SUPPORTS_MAX = 40;

const SHAPE = 'a line is { kind: quote, from: SHOP-2001, quote: "its exact words" }, { kind: measurement, from: an address or a web page, says: "the reason in your own words" }, or an end { leaf: assumption, says: "..." }';

const said = z.string().trim().min(3).max(1000);
const lineShape = {
  from: z.string().trim().min(1).max(2000).optional().describe('Its source: an address in the hub (SHOP-2001#decision, shop/map#orders-api, shop/salt#claims.low-salt), an https page, or a watched entity as source:id'),
  quote: z.string().trim().min(QUOTE_MIN, `a quote is at least ${QUOTE_MIN} characters of the words its source says`).max(4000).optional().describe('The exact words the source says; the save looks for them there and refuses words it cannot find'),
  says: said.optional().describe("The reason in the writer's own words, when it is not a quote"),
  by: z.string().trim().min(1).max(200).optional().describe('Who found it: an author, a team, a lab. Lines that share one are one road, never two'),
  field: z.string().trim().min(1).max(60).optional().describe('The field it comes from, such as nutrition or statistics'),
  read: z.iso.date().optional().describe('The day the source was read; move it when you read the source again and the line still holds'),
};

/** The fields of a line, for every place that takes one. */
export const SupportShape = { kind: z.enum(SUPPORT_KINDS).optional().describe('proof, measurement, observation, test, quote, or inference'), leaf: z.enum(LEAF_KINDS).optional().describe('Ends the chain: axiom, observation (anyone could repeat it), or assumption'), ...lineShape };

interface LineFields {
  readonly kind?: SupportKind | undefined;
  readonly leaf?: LeafKind | undefined;
  readonly from?: string | undefined;
  readonly quote?: string | undefined;
  readonly says?: string | undefined;
}

/** What is wrong with a line's fields together, in words; undefined for a line that reads. */
export function supportProblem(l: LineFields): string | undefined {
  const wrong = ((): string | undefined => {
    if (l.kind && l.leaf) return 'a line has a kind or is a leaf, never both';
    if (l.leaf) return !l.says ? `a leaf says what the ${l.leaf} is` : l.from || l.quote ? 'a leaf rests on nothing, so it names no source' : undefined;
    if (!l.kind) return 'a line needs its kind';
    if (l.quote && !l.from) return 'a quote names the source it is from';
    if (l.kind === 'quote' && !l.quote) return 'a quote gives the exact words';
    return !l.from && !l.says ? 'a line names its source, or says the reason' : undefined;
  })();
  return wrong && `${wrong}; ${SHAPE}`;
}

/** One reason, or the end of a chain. */
export const SupportSchema = z
  .object(SupportShape)
  .strict()
  .superRefine((l, ctx) => {
    const wrong = supportProblem(l);
    if (wrong) ctx.addIssue({ code: 'custom', message: wrong });
  });

/** A claim a document holds, about any subject. */
export const ClaimSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/, 'a claim id is lower case letters, digits, dashes, and underscores').describe('Its name in the document: space/document#claims.<id> is its address'),
    says: said.describe('The claim, in one short sentence that is true or false'),
    rests_on: z.array(SupportSchema).min(1, `a claim says what it rests on: ${SHAPE}`).max(SUPPORTS_MAX).describe('Each reason it is believed. A claim with none is refused'),
  })
  .strict();

export type SupportLine = z.output<typeof SupportSchema>;
export type Claim = z.output<typeof ClaimSchema>;

/** Letters only, with Markdown marks out and one space between words: how a quote is compared with the text it is from. */
export const squash = (s: string): string => s.replace(/[`*_]/g, '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();

/** Whether a text says a quote: the one check for every quote in the hub. */
export const saysQuote = (text: string, quote: string): boolean => squash(text).includes(squash(quote));
