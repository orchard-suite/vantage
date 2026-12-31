/** The parts of a page a comment points at, as a request sends them. */
import { z } from 'zod';
import { QUOTE_CONTEXT_LENGTH, QUOTE_MAX_TEXT_LENGTH } from '../sprout/quotes.ts';
import { PARTS_PER_COMMENT, type PartAnchor } from './contract.ts';
import type { SharedAnchor } from './locate.ts';

const Words = z.string().max(300);
const Id = z.string().min(1).max(200);
const Fraction = z.number().min(0).max(1);
const Region = z.object({ x: Fraction, y: Fraction, w: Fraction, h: Fraction }).strict();

export const Passage = z.object({ kind: z.literal('passage'), text: z.string().min(1).max(QUOTE_MAX_TEXT_LENGTH), start: z.number().int().min(0), end: z.number().int().min(1), prefix: z.string().max(QUOTE_CONTEXT_LENGTH), suffix: z.string().max(QUOTE_CONTEXT_LENGTH) }).strict();
const Box = z.object({ kind: z.literal('box'), view: Id, ids: z.array(Id).min(1).max(50), names: z.array(Words).max(50) }).strict();
const Line = z.object({ kind: z.literal('line'), view: Id, id: Id, from: Id, to: Id, label: Words }).strict();
const Slide = z
  .object({ kind: z.literal('slide'), view: Id, slide: z.number().int().min(0).max(999), id: Words.min(1).optional(), beside: z.object({ before: Words.optional(), after: Words.optional() }).strict().optional(), whole: z.literal(true).optional(), region: Region, words: z.string().max(500), title: Words.optional(), parts: z.array(z.object({ name: Words.min(1), region: Region }).strict()).max(PARTS_PER_COMMENT).optional() })
  .strict();
const Picture = z.object({ kind: z.literal('picture'), item: z.string().min(1).max(100), file: z.string().min(1).max(100), screen: Words.min(1), region: Region.optional(), finding: z.string().min(1).max(200).optional() }).strict();
const Epic = z.object({ kind: z.literal('epic'), key: z.string().min(1).max(100), title: Words, alone: z.literal(true).optional() }).strict();
const Work = z.object({ kind: z.literal('work'), key: z.string().min(1).max(100), title: Words }).strict();
const Sprint = z.object({ kind: z.literal('sprint'), key: z.string().min(1).max(100), title: Words }).strict();

/** Any part a person's own comment to Sprout may sit on. */
export const Anchor = z.discriminatedUnion('kind', [Passage, Box, Line, Slide, Picture, Epic, Work, Sprint]) satisfies z.ZodType<PartAnchor>;

/** The parts of a document a comment everyone reads may sit on; on a record it is a passage. */
export const Shared = z.discriminatedUnion('kind', [Passage, Box, Line, Slide]) satisfies z.ZodType<SharedAnchor>;
