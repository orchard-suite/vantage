/** The sites a text names, read with nothing else of the hub loaded, so a render thread can. */
import { HOST } from '../guard/outbound.ts';

/** The most sites one text is read for. */
const SITES_MAX = 100;
const LINKED = /https:\/\/([a-z0-9.-]+)(?=[^a-z0-9.@-]|$)/gi;

/** The names of the sites a text links to over https, each once. */
export function sitesIn(text: string, max = SITES_MAX): string[] {
  const out = new Set<string>();
  for (const [, name] of text.matchAll(LINKED)) {
    const host = name!.toLowerCase().replace(/\.+$/, '');
    if (HOST.test(host)) out.add(host);
    if (out.size >= max) break;
  }
  return [...out];
}
