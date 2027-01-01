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

/** The drawings a part of a guide may wear on its home, by what the part is about. */
export const GUIDE_ART = ['start', 'day', 'write', 'track', 'plan', 'decide', 'agents', 'account', 'admin', 'desk'] as const;
export type GuideArt = (typeof GUIDE_ART)[number];

export const GuidePartSchema = z
  .object({
    name: z.string().min(1),
    line: z.string().optional().describe('What the part is about, in one line'),
    art: z.enum(GUIDE_ART).optional().describe('The drawing the part wears on the home of the guide. Without it, the parts take them in turn'),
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

/** A page to look things up on, which is not one a person learns from. */
export const GuideReferenceSchema = z
  .object({
    name: z.string().min(1),
    line: z.string().optional().describe('What it holds, and for whom, in one line'),
    href: z.string().regex(/^(\/(?!\/)|https:\/\/)/, 'an address starts with / or https://').describe('Its address: /api on this hub, or https:// anywhere else'),
  })
  .strict();

/** The most practices the home of a guide opens with. */
export const TRY_MOST = 3;

/** What an organization adds to a page of another guide, such as Vantage's own, for its own people. */
export const GuideNoteSchema = z
  .object({
    on: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*(#[A-Za-z0-9_.:-]+)?$/, 'a note names a page, or a part of one as page#part').describe("The page of Vantage's guide it stands on, by its id, or a part of it: items#make-an-item"),
    says: z.string().min(1).max(600).describe('What to add, as Markdown, in one short paragraph'),
  })
  .strict();

export const GuideSchema = z
  .object({
    program: z.string().min(1).optional().describe('The catalog key of the program the guide teaches. Without it, the program its space serves'),
    line: z.string().optional().describe('What the product is, in two or three sentences, at the top of the guide'),
    parts: z.array(GuidePartSchema).min(1).describe('Every page of the guide, in parts, in the order a reader takes them'),
    paths: z.array(GuidePathSchema).optional().describe('The ways through the guide, the first one the default'),
    try: z.array(z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'a practice is named as its list names it')).min(1).max(TRY_MOST).optional().describe('The practices the home opens with, by name: tasks a reader does on a copy of the screen'),
    notes: z.array(GuideNoteSchema).optional().describe("What the organization's own guide adds to pages of Vantage's guide, for everyone in it"),
    style: z.string().min(1).optional().describe("The style whose logo the organization's own guide wears, as space/document. Without it, the style its space draws decks in, else the organization's"),
    reference: z.array(GuideReferenceSchema).optional().describe('Pages to look things up on, at the foot of the home of the guide, such as the list of API calls'),
  })
  .strict();

export type GuideNote = z.output<typeof GuideNoteSchema>;
export type GuidePart = z.output<typeof GuidePartSchema>;
export type GuideReference = z.output<typeof GuideReferenceSchema>;
export type GuidePath = z.output<typeof GuidePathSchema>;
export type GuideDefinition = z.output<typeof GuideSchema>;
