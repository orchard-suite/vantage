/**
 * The hub's DESK_PRESENCE setting: the kind the estate's catalog keeps
 * whether each of its people is free under, as their phone system last said
 * it. Its fields are the catalog's contract (docs/deploy.md, Who is free on
 * a desk); only the name of the kind is an estate's own. The catalog itself
 * is CATALOG_ASK's.
 */
import { z } from 'zod';

export const DeskPresenceSchema = z.object({ presence: z.string().regex(/^[a-z][a-z0-9_]*$/).describe('The kind that says whether a person is free') }).strict();

/** The setting, or undefined when the hub reads nobody's status from the catalog. */
export function deskPresence(config: { readonly DESK_PRESENCE?: string | undefined }): z.output<typeof DeskPresenceSchema> | undefined {
  return config.DESK_PRESENCE ? DeskPresenceSchema.parse(JSON.parse(config.DESK_PRESENCE)) : undefined;
}
