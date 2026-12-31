/**
 * The brand files the hub serves by url: the color mark, the two color
 * lockups (ink for light grounds, paper for dark), Orrery's mark, which a
 * chat shows beside what it read there, and Graft's, which its jobs wear,
 * and the logo of each AI, which an agent wears on its person's face. The wordmark is outlined
 * in these files and never retyped.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const BRAND_DIR = join(import.meta.dir, '..', 'assets', 'brand');
const FILES = new Set(['vantage-mark-color.svg', 'vantage-lockup-color-ink.svg', 'vantage-lockup-color-paper.svg', 'orrery-mark.svg', 'graft-mark.svg', 'ai-claude.svg', 'ai-openai.svg', 'ai-gemini.svg', 'ai-grok.svg', 'ai-cursor.svg', 'ai-copilot.svg']);

/** The bytes of a brand file, or undefined when the name is not one of ours. */
export function brandAsset(name: string): Uint8Array | undefined {
  if (!FILES.has(name)) return undefined;
  return readFileSync(join(BRAND_DIR, name));
}
