/**
 * What a move does with an item's own fields (VAN-3175 point 5): the ones
 * its form shows, the ones it sets or clears, and who it hands the item to.
 * The fields it needs filled are its `needs`. None of these is a check: a
 * check reads an outside service, and these read and write the item alone.
 * The words are a rule's own (VAN-3176): `set`, and an owner of asker,
 * actor, or none.
 */
import { z } from 'zod';

const FORM_FIELD = /^(note|owner|scope|label:[a-z][a-z0-9_]*)$/;

/** Who a move may hand its item to: whoever asked for it, whoever makes the move, or nobody. */
export const MOVE_OWNERS = ['asker', 'actor', 'none'] as const;
export type MoveOwner = (typeof MOVE_OWNERS)[number];

export const MOVE_FIELDS = {
  form: z
    .array(z.string().regex(FORM_FIELD, 'note, owner, scope, or label:<name>'))
    .min(1)
    .optional()
    .describe('The fields its form shows, in order: note, owner, scope, or label:<name>. The board, the item page, and every answer that lists the move ask for them, each with the value it holds now, and the values go with the move. One the move also needs must be filled; the rest may be left'),
  set: z
    .record(z.string().regex(/^[a-z][a-z0-9_]*$/), z.union([z.string(), z.number(), z.null()]))
    .optional()
    .describe('Labels it sets as the item moves, by name; null clears one. They land with the move, whoever makes it, over a value sent with it'),
  owner: z.enum(MOVE_OWNERS).optional().describe('Who answers for the item once it moves: asker (whoever asked for it), actor (whoever makes the move), or none. A move the hub makes itself has no actor and keeps the owner'),
};
