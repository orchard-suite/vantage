/**
 * A workspace's classification level (VAN-2015): general, internal, or
 * restricted. A thing goes only into a workspace at its own level or
 * higher, and a level sets how far the tree's sync opens the workspace.
 * A workspace that states none is internal. A person's own space is private
 * by its kind, and is never restricted: what must not leave the hub goes in
 * the restricted area inside it (VAN-2022).
 */
import { z } from 'zod';
import { badRequest } from '../http.ts';

export const LEVELS = ['general', 'internal', 'restricted'] as const;
export type Level = (typeof LEVELS)[number];
export const LevelSchema = z.enum(LEVELS);

export const DEFAULT_LEVEL: Level = 'internal';

/** What each level may hold, as the profile and the guide say it. */
export const LEVEL_MEANS: Readonly<Record<Level, string>> = {
  general: 'what anyone in the organization may read',
  internal: "what its owner, its department, and its program's people may read",
  restricted: 'what only its owner team may read: credentials, personal data, security findings, contracts',
};

/** Who can see a workspace at each level, as its tooltip says it to a person. */
export const LEVEL_WHO: Readonly<Record<Level, string>> = {
  general: 'anyone in the organization',
  internal: "its owner, its department, and its program's people",
  restricted: 'only its owner team. For passwords, personal data, security findings, and contracts',
};

/** What a level's words read of a workspace. */
interface Kinded {
  readonly kind: string;
}

/** Who opens a person's own space, at any level it may take. */
const OWN_WHO = 'only its person and Platform admins';

/** Who can see a workspace of this kind at a level. */
export const whoSees = (ws: Kinded, level: Level): string => (ws.kind === 'personal' ? OWN_WHO : LEVEL_WHO[level]);

/** What a workspace of this kind holds at a level, as its profile says it. */
export const holdsAt = (ws: Kinded, level: Level): string => (ws.kind === 'personal' ? `what ${OWN_WHO} may read` : LEVEL_MEANS[level]);

/** The levels a workspace of this kind may take. */
export const levelsFor = (ws: Kinded): readonly Level[] => (ws.kind === 'personal' ? LEVELS.filter((l) => l !== 'restricted') : LEVELS);

/** The refusal for a level a workspace of this kind never takes. */
export function mayTake(ws: Kinded & { readonly slug: string }, level: string | null): void {
  if (level !== null && !levelsFor(ws).some((l) => l === level)) throw badRequest(`${ws.slug} is a person's own space, already private to them, so it is never ${level} (VAN-2022): what must not leave the hub goes in the restricted area inside it, which a Platform admin turns on`);
}

export const levelOf = (v: string | null | undefined): Level => LEVELS.find((l) => l === v) ?? DEFAULT_LEVEL;

/** Whether a thing at `thing` may sit in a workspace at `workspace`: the workspace is at its level or higher. */
export const holds = (workspace: Level, thing: Level): boolean => LEVELS.indexOf(workspace) >= LEVELS.indexOf(thing);

