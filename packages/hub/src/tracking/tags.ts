/**
 * Tags (VAN-3219): plain words an item carries, with no name and no value,
 * from the list its space keeps, each with a hint that says when it
 * applies. A tag off the list is refused. One taken off the list stays on
 * the items that hold it, and only a change that adds it again is refused.
 * An area keeps its space's list.
 */
import { z } from 'zod';
import { maybe, type Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import type { EventData } from './state.ts';

/** A tag is one lower-case word, or words joined by dashes. */
export const TAG_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
export const TAG_NAME_MAX = 32;
/** The most characters a tag's hint holds: one sentence on when it applies. */
export const TAG_HINT_MAX = 160;
/** The most tags a space keeps, and the most one item carries. */
export const SPACE_TAGS_MAX = 40;
export const ITEM_TAGS_MAX = 10;
/** Where the guide explains tags. */
export const TAGS_TOPIC = 'guide#tags';

export const SpaceTagSchema = z
  .object({
    name: z.string().max(TAG_NAME_MAX).regex(TAG_NAME, 'a tag is one lower-case word, or words joined by dashes'),
    hint: z.string().trim().min(1).max(TAG_HINT_MAX).describe('One sentence: when an item carries this tag'),
  })
  .strict();
export const SpaceTagsSchema = z
  .array(SpaceTagSchema)
  .max(SPACE_TAGS_MAX)
  .refine((l) => new Set(l.map((t) => t.name)).size === l.length, 'each tag is listed once');
export type SpaceTag = z.output<typeof SpaceTagSchema>;

/** The tags a space keeps, in its order; an area keeps its space's. */
export async function spaceTags(db: Db, workspaceId: string): Promise<SpaceTag[]> {
  const r = await maybe<{ tags: unknown }>(db, "select coalesce(s.settings, w.settings) -> 'tags' as tags from workspaces w left join workspaces s on s.id = w.area_of where w.id = $1", [workspaceId]);
  const parsed = SpaceTagsSchema.safeParse(r?.tags ?? []);
  return parsed.success ? parsed.data : [];
}

/** The list as a person and an agent read it: each tag with its hint. */
export const tagsText = (list: readonly SpaceTag[]): string => list.map((t) => `${t.name} (${t.hint})`).join('; ');

/** One line that says which tags a space keeps, for an outline, a blank item, and a write's answer. */
export const tagsLine = (list: readonly SpaceTag[]): string => (list.length ? `tags it keeps: ${tagsText(list)}` : `tags it keeps: none yet; a lead of the space lists them (${TAGS_TOPIC})`);

/** The space outline's line: the tag names alone, and the read that gives each one's hint. */
export const tagNames = (list: readonly SpaceTag[], slug: string): string => (list.length ? `tags: ${list.map((t) => t.name).join(', ')} (when each applies: vantage_workspaces {"action": "tags", "slug": "${slug}"})` : `tags: none yet; a lead lists them with vantage_workspaces action tags (${TAGS_TOPIC})`);

/** The words a write gives as tags: a list, or one text with commas. */
function wordsOf(given: unknown): string[] {
  const raw = Array.isArray(given) ? given : typeof given === 'string' ? given.split(',') : undefined;
  if (!raw || raw.some((w) => typeof w !== 'string')) throw badRequest(`tags is a list of words: tags: [performance, security] (${TAGS_TOPIC})`);
  return [...new Set((raw as string[]).map((w) => w.trim().toLowerCase()).filter(Boolean))];
}

/**
 * The tags an item will hold after a write, checked against its space's list: each once, in the space's
 * order, then any it held that left the list. A tag the space does not keep is refused with the list.
 */
export function checkTags(list: readonly SpaceTag[], given: unknown, held: readonly string[]): string[] {
  const words = wordsOf(given);
  const kept = new Set(list.map((t) => t.name));
  const stray = words.filter((w) => !kept.has(w) && !held.includes(w));
  if (stray.length) throw badRequest(list.length ? `no tag ${stray.join(', ')} in this space; ${tagsLine(list)}. A tag names a concern the work serves; a lead adds a new one to the list (${TAGS_TOPIC})` : `this space keeps no tags yet, so ${stray.join(', ')} cannot be set; a lead of the space lists its tags first (${TAGS_TOPIC})`);
  if (words.length > ITEM_TAGS_MAX) throw badRequest(`an item carries at most ${ITEM_TAGS_MAX} tags; it was given ${words.length}`);
  return [...list.map((t) => t.name).filter((n) => words.includes(n)), ...words.filter((w) => !kept.has(w))];
}

/** The tags after a command's change, `tag: performance, -cost`: a word adds it, a word after a dash takes it off. */
export function tagsAfter(held: readonly string[], value: string): string[] {
  const parts = value.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
  const off = new Set(parts.filter((w) => w.startsWith('-')).map((w) => w.slice(1)));
  const on = parts.filter((w) => !w.startsWith('-'));
  return [...held.filter((t) => !off.has(t)), ...on.filter((t) => !held.includes(t))];
}

/** The event a change of tags makes, or none when the set is the same. */
export function tagEvent(before: readonly string[], after: readonly string[]): Extract<EventData, { type: 'tagged' }> | undefined {
  const added = after.filter((t) => !before.includes(t));
  const removed = before.filter((t) => !after.includes(t));
  if (!added.length && !removed.length) return undefined;
  return { type: 'tagged', tags: [...after], ...(added.length ? { added } : {}), ...(removed.length ? { removed } : {}) };
}

/** What a tag change did, in a few words, for a history line. */
export function taggedText(d: Extract<EventData, { type: 'tagged' }>): string {
  const parts = [...(d.added?.length ? [`tagged it ${d.added.join(', ')}`] : []), ...(d.removed?.length ? [`took the tag${d.removed.length === 1 ? '' : 's'} ${d.removed.join(', ')} off`] : [])];
  return parts.join(' and ');
}

/** Sets a space's whole list of tags. The caller checked that it leads the space. */
export async function saveSpaceTags(db: Db, workspaceId: string, tags: readonly SpaceTag[]): Promise<void> {
  await db.query(tags.length ? "update workspaces set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{tags}', $2::jsonb) where id = $1" : "update workspaces set settings = coalesce(settings, '{}'::jsonb) - 'tags' where id = $1", tags.length ? [workspaceId, JSON.stringify(tags)] : [workspaceId]);
}
