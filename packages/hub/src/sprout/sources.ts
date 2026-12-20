/**
 * What a turn rests on, read from its tool calls: each thing a tool says
 * it read or found, with its title and its page where the tool gives one
 * (VANW-151). Pure: the hub keeps a turn's sources once it ends
 * (turn-things.ts), and the chat draws them under the answer. A tool this
 * does not know gives the titled links its answer holds, as found.
 */
import { readThings } from '../text/read-lines.ts';
import type { Source } from './contract.ts';

export type { Source } from './contract.ts';

/** The most sources one turn keeps: the chat folds them to a count. */
export const SOURCES_MAX = 40;

/** A tool's own name: `mcp__plugin_vantage_vantage__vantage_read` is `vantage_read`. */
export const toolOf = (name: string): string => name.slice(name.lastIndexOf('__') + (name.includes('__') ? 2 : 0));

const VANTAGE = { vantage_read: 'read', vantage_find: 'found' } as const;
/** The catalog's tools answer things as JSON cards, `{ id, title, ... }`. */
const CATALOG = { get_entity: 'read', open_link: 'read', search_entities: 'found', run_query: 'found', traverse: 'found' } as const;

const MD_LINK = /\[([^\]\n]{2,200})\]\((https?:\/\/[^)\s]+)\)/g;

/** Things in JSON: every object with a string title, to three levels down. */
function cardsIn(value: unknown, depth = 0, out: { title: string; address?: string; link?: string }[] = []): typeof out {
  if (depth > 3 || value === null || typeof value !== 'object') return out;
  if (Array.isArray(value)) {
    for (const v of value) cardsIn(v, depth + 1, out);
    return out;
  }
  const o = value as Record<string, unknown>;
  const url = typeof o['url'] === 'string' ? o['url'] : typeof o['link'] === 'string' ? o['link'] : undefined;
  if (typeof o['title'] === 'string' && o['title'].trim()) out.push({ title: o['title'].trim(), ...(typeof o['id'] === 'string' ? { address: o['id'] } : {}), ...(url && /^https?:\/\//.test(url) ? { link: url } : {}) });
  else for (const v of Object.values(o)) cardsIn(v, depth + 1, out);
  return out;
}

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The things one finished tool call read or found. */
export function sourcesOf(name: string, output: string): Source[] {
  const tool = toolOf(name);
  if (tool in VANTAGE) {
    const how = VANTAGE[tool as keyof typeof VANTAGE];
    return readThings(output).map((t) => ({ address: t.address, link: t.link, ...(t.title ? { title: t.title } : {}), tool, how }));
  }
  if (tool in CATALOG) {
    const how = CATALOG[tool as keyof typeof CATALOG];
    const cards = cardsIn(json(output));
    return (how === 'read' ? cards.slice(0, 1) : cards).map((c) => ({ ...c, tool, how }));
  }
  return [...output.matchAll(MD_LINK)].map((m) => ({ title: m[1]!.trim(), link: m[2]!, tool, how: 'found' as const }));
}

/** A turn's sources, each thing once: a thing read wins over the same thing found. */
export function turnSources(calls: readonly { readonly name: string; readonly output: string }[]): Source[] {
  const by = new Map<string, Source>();
  for (const c of calls) {
    for (const s of sourcesOf(c.name, c.output)) {
      const id = s.link ?? s.address ?? s.title ?? '';
      const had = by.get(id);
      if (!had || (had.how === 'found' && s.how === 'read')) by.set(id, s);
    }
  }
  return [...by.values()].sort((a, b) => (a.how === b.how ? 0 : a.how === 'read' ? -1 : 1)).slice(0, SOURCES_MAX);
}
