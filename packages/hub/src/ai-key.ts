/**
 * The organization's one model key (VAN-2011), wherever the deployment keeps
 * it: in AI_API_KEY, or in the file AI_KEY_FILE names, read again on each use
 * so a key that rotates is followed without a restart.
 */
import { readFile } from 'node:fs/promises';
import type { Config } from './config.ts';

export type KeyConfig = Pick<Config, 'AI_API_KEY' | 'AI_KEY_FILE'>;

/** Whether the hub has a key at all. */
export function hasKey(c: KeyConfig): boolean {
  return c.AI_API_KEY !== undefined || c.AI_KEY_FILE !== undefined;
}

/** The key now: AI_API_KEY, or the file's, which may be JSON with a `token` field. */
export async function currentKey(c: KeyConfig, read: (path: string) => Promise<string> = (p) => readFile(p, 'utf8')): Promise<string | undefined> {
  if (c.AI_KEY_FILE === undefined) return c.AI_API_KEY;
  const text = (await read(c.AI_KEY_FILE)).trim();
  if (!text.startsWith('{')) return text || undefined;
  const parsed: unknown = JSON.parse(text);
  return typeof parsed === 'object' && parsed !== null && 'token' in parsed && typeof parsed.token === 'string' && parsed.token ? parsed.token : undefined;
}
