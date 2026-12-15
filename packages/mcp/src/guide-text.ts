/**
 * The guide and the schema as text at the addresses `guide` and `schema`,
 * read by part: a guide topic is one of its headings, a schema part is one
 * definition or one top-level field. Nothing answers either one whole
 * unless it is asked for whole.
 */
import { authoringGuide, schema } from '@vantage/server';
import { headingOutline, headings, markdownRange, sliceLines } from './markdown.ts';

/**
 * How an agent reaches the hub: through the plugin's bridge on its machine,
 * which has the tools that work on files and reads a file from its path,
 * or straight to the hub, which has neither. The guide fences what holds
 * for one door alone as `<!-- bridge -->...<!-- /bridge -->` or
 * `<!-- direct -->...<!-- /direct -->`, and each reader gets only its own.
 */
export type GuideDoor = 'bridge' | 'direct';

/** A fence on lines of its own, then one inside a line. */
const BLOCK = /^<!-- (bridge|direct) -->\n([\s\S]*?)^<!-- \/\1 -->\n/gm;
const INLINE = /<!-- (bridge|direct) -->([\s\S]*?)<!-- \/\1 -->/g;

/** The guide as one door reads it; with no door, both doors' passages, as a check of its topics reads it. */
export function guideText(door?: GuideDoor): string {
  const keep = (_m: string, d: string, body: string): string => (door === undefined || d === door ? body : '');
  return authoringGuide().replace(BLOCK, keep).replace(INLINE, keep);
}

export function guideTopics(door?: GuideDoor): string[] {
  return headings(guideText(door)).map((h) => h.slug);
}

export function guideOutline(door: GuideDoor): string {
  return ['guide: the language and the rules, by topic. Read one with vantage_read guide#<topic>.', ...headingOutline(guideText(door), 3)].join('\n');
}

/** One topic of the guide, or undefined when no heading has that name. */
export function guidePart(part: string, door: GuideDoor): string | undefined {
  const text = guideText(door);
  const range = markdownRange(text, part);
  return range ? sliceLines(text, range) : undefined;
}

type Json = Record<string, unknown>;

function schemaParts(): Map<string, unknown> {
  const s = schema() as { properties?: Json; $defs?: Json; definitions?: Json };
  const out = new Map<string, unknown>();
  for (const [k, v] of Object.entries(s.$defs ?? s.definitions ?? {})) out.set(k, v);
  for (const [k, v] of Object.entries(s.properties ?? {})) if (!out.has(k)) out.set(k, v);
  return out;
}

export function schemaText(): string {
  return JSON.stringify(schema());
}

export function schemaOutline(): string {
  const lines = [...schemaParts()].map(([k, v]) => `#${k}  ${JSON.stringify(v).length.toLocaleString('en-US')} chars`);
  return ['schema: the JSON Schema of a document, by part. Read one with vantage_read schema#<part>.', ...lines].join('\n');
}

export function schemaPart(part: string): string | undefined {
  const hit = [...schemaParts()].find(([k]) => k.toLowerCase() === part.toLowerCase());
  return hit ? JSON.stringify(hit[1], null, 1) : undefined;
}
