/**
 * A whiteboard (VAN-3056): notes, shapes, words, pictures, embeds, and
 * arrows, each where a person put it. The engine never moves one, and a
 * diagram never holds a place set by hand.
 */
import { z } from 'zod';
import { BOARD_SHAPES } from './board.ts';

const POINT = z.tuple([z.number(), z.number()]);
const MARK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** The most marks and arrows one board holds. */
export const BOARD_MAX = 2000;

export const BoardMarkSchema = z
  .object({
    id: z.string().regex(MARK_ID, 'letters, digits, dashes, and underscores').describe('Permanent: comments, links, and arrows name it'),
    at: POINT.describe('Where its top left corner is, [x, y] in pixels; right and down are more'),
    size: z.tuple([z.number().positive(), z.number().positive()]).optional().describe('[width, height]; each kind has its own when absent, and a note grows to hold its words'),
    note: z.string().optional().describe('A sticky note, with these words'),
    shape: z.enum(BOARD_SHAPES).optional().describe('A shape, with text for the words in it'),
    text: z.string().optional().describe('Words with no paper behind them, or the words in a shape'),
    picture: z.string().min(1).optional().describe('A picture: a file beside the document, or a URL'),
    embed: z.string().min(1).optional().describe('Any thing by its address, drawn live: a box or a view (shop/map#requests), an item (SHOP-12), a record, a page section'),
    heading: z.boolean().optional().describe('Words drawn large, as the title of a part of the board'),
    title: z.string().optional().describe('What an embed or a picture is called'),
    color: z.string().optional().describe('Palette family: slate blue violet emerald amber red teal pink'),
    item: z.string().regex(/^[A-Z][A-Z0-9]{1,11}-[0-9]+$/, 'an item key').optional().describe('The item a note became, whose live state the note shows'),
  })
  .strict()
  .superRefine((m, ctx) => {
    const wrong = (message: string): void => void ctx.addIssue({ code: 'custom', message });
    const is = [m.note !== undefined && 'note', m.shape !== undefined && 'shape', m.picture !== undefined && 'picture', m.embed !== undefined && 'embed'].filter(Boolean);
    if (is.length > 1) wrong(`a mark is one thing, and ${m.id} is a ${is.join(' and a ')}: make two marks`);
    if (!is.length && m.text === undefined) wrong(`${m.id} is nothing yet: give it note, shape, text, picture, or embed`);
    if (m.text !== undefined && is.length && m.shape === undefined) wrong(`text goes alone or in a shape; a ${is[0]} has its own words`);
    if (m.item !== undefined && m.note === undefined) wrong('only a note holds the item it became');
    if (m.heading && (is.length || m.text === undefined)) wrong('heading goes on a mark that is text alone');
    if (m.title !== undefined && m.picture === undefined && m.embed === undefined) wrong('title names a picture or an embed');
  });

const END = z.union([z.string().min(1), POINT]);

export const BoardArrowSchema = z
  .object({
    id: z.string().regex(MARK_ID, 'letters, digits, dashes, and underscores').optional(),
    from: END.describe('A mark by its id, or a point [x, y]'),
    to: END.describe('A mark by its id, or a point [x, y]'),
    label: z.string().optional(),
    color: z.string().optional().describe('Palette family'),
    both: z.boolean().optional().describe('A head at each end'),
  })
  .strict();

export type BoardMark = z.output<typeof BoardMarkSchema>;
export type BoardArrow = z.output<typeof BoardArrowSchema>;
