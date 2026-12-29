/**
 * A guide: a document whose pages teach a product, one page for each
 * feature, in one order a person owns. A page opens with the basics and
 * goes on to every detail, so a reader who stops at the line between them
 * can go to the next page, and come back for the rest. A page names the
 * features it documents, by the id their repository declares, so what a
 * feature lacks can be counted.
 */
import { z } from 'zod';

const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const id = z.string().regex(ID, 'an id is letters, digits, dots, dashes, and underscores');

export const GuidePartSchema = z
  .object({
    name: z.string().min(1),
    line: z.string().optional().describe('What the part is about, in one line'),
    pages: z.array(id).min(1).describe('Its pages, by view id, in the order a reader takes them'),
  })
  .strict();

export const GuidePathSchema = z
  .object({
    id,
    name: z.string().min(1).describe('Who takes this path, in their own words: I am new here'),
    parts: z.array(GuidePartSchema).min(1).optional().describe('The pages of this path, in its order. Without it, the path is the whole guide'),
  })
  .strict();

export const GuideSchema = z
  .object({
    program: z.string().min(1).optional().describe('The catalog key of the program the guide teaches. Without it, the program its space serves'),
    line: z.string().optional().describe('What the product is, in two or three sentences, at the top of the guide'),
    parts: z.array(GuidePartSchema).min(1).describe('Every page of the guide, in parts, in the order a reader takes them'),
    paths: z.array(GuidePathSchema).optional().describe('The ways through the guide, the first one the default'),
  })
  .strict();

export type GuidePart = z.output<typeof GuidePartSchema>;
export type GuidePath = z.output<typeof GuidePathSchema>;
export type GuideDefinition = z.output<typeof GuideSchema>;
