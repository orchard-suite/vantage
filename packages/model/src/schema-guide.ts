/**
 * A guide: a document whose pages teach a product and look its parts up.
 * A person owns the book, which is the parts, the order of the chapters,
 * and the paths through them. A chapter says what it takes for granted,
 * what the reader can do after it, and the words it teaches. A look-up
 * page names the features it documents, by the id their repository
 * declares, so what a feature lacks can be counted.
 */
import { z } from 'zod';

const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const id = z.string().regex(ID, 'an id is letters, digits, dots, dashes, and underscores');

export const GuidePartSchema = z
  .object({
    name: z.string().min(1),
    line: z.string().optional().describe('What the part is about, in one line'),
    chapters: z.array(id).min(1).describe('Its chapters, by view id, in the order a reader takes them'),
  })
  .strict();

export const GuidePathSchema = z
  .object({
    id,
    name: z.string().min(1).describe('Who takes this path, in their own words: I am new here'),
    parts: z.array(GuidePartSchema).min(1).optional().describe('The chapters of this path, in its order. Without it, the path is the whole book'),
  })
  .strict();

export const GuideShelfSchema = z
  .object({
    name: z.string().min(1).describe('A group of look-up pages, as a reader names it'),
    pages: z.array(id).min(1).describe('Its look-up pages, by view id, in order'),
  })
  .strict();

export const GuideSchema = z
  .object({
    program: z.string().min(1).optional().describe('The catalog key of the program the guide teaches. Without it, the program its space serves'),
    line: z.string().optional().describe('What the product is, in two or three sentences, at the top of the guide'),
    parts: z.array(GuidePartSchema).min(1).describe('The book: its parts, and in each its chapters in order'),
    paths: z.array(GuidePathSchema).optional().describe('The ways through the book, the first one the default'),
    shelf: z.array(GuideShelfSchema).optional().describe('The look-up pages, in groups'),
  })
  .strict();

/** What a doc view of a guide says when it is a chapter. */
export const ChapterSchema = z
  .object({
    before: z.string().min(1).describe('What the reader knows already, in one line'),
    after: z.string().min(1).describe('What the reader can do after it, in one line'),
    teaches: z.array(z.string().min(1)).optional().describe('The words this chapter teaches. No chapter before it, on any path, may use one'),
    uses: z.array(id).optional().describe('The look-up pages it leans on, by view id: a change to one marks this chapter to be looked at'),
  })
  .strict();

export type GuidePart = z.output<typeof GuidePartSchema>;
export type GuidePath = z.output<typeof GuidePathSchema>;
export type GuideShelf = z.output<typeof GuideShelfSchema>;
export type GuideDefinition = z.output<typeof GuideSchema>;
export type Chapter = z.output<typeof ChapterSchema>;
