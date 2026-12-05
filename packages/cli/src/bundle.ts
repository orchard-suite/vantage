/**
 * `vantage bundle <act> <bundle> [address]`: a bundle's acts from a shell,
 * through the hub's one bundle verb, as the signed-in person. A steward
 * acts on its public site here as on its page: site, pull, release, dark,
 * and back (VAN-3089).
 */
import type { Rest } from '@vantage/mcp';

export const BUNDLE_HELP = `  bundle <act> <bundle> [address]  Act on a bundle on the hub this machine is signed in to, as the bundle verb does.
                  show; a reader's join, ask, follow, leave; a steward's site (each public site, its sends, its holds),
                  pull <address> (a workspace, a document, or a page, off every site at once until released),
                  release <address>, dark (one page says the site is down), back (the send before the last, or --manifest <id>).
                  --site <id> names one site when the bundle has several. --note <text> with ask or join.`;

const ADDRESSED = new Set(['pull', 'release']);

/** The request a command line makes: the bundle's route and the verb's body. */
export function bundleRequest(positional: readonly string[], flags: Readonly<Record<string, string | boolean>>): { path: string; body: Record<string, string> } {
  const [act, bundle, address] = positional;
  if (!act || !bundle) throw new Error('bundle needs an act and a bundle: vantage bundle pull guides shop/guide');
  if (ADDRESSED.has(act) && !address) throw new Error(`${act} needs an address: a workspace, a document, or a page (shop/guide/pages/x.md)`);
  const body: Record<string, string> = { act };
  if (address) body['address'] = address;
  for (const k of ['site', 'manifest', 'note'] as const) if (typeof flags[k] === 'string') body[k] = flags[k] as string;
  return { path: `/bundles/${encodeURIComponent(bundle)}`, body };
}

/** Runs one act and answers what the hub said. */
export async function bundleCommand(rest: Rest, positional: readonly string[], flags: Readonly<Record<string, string | boolean>>): Promise<string> {
  const { path, body } = bundleRequest(positional, flags);
  if (body['act'] === 'show') return (await rest('GET', path)).text();
  return ((await (await rest('POST', path, body)).json()) as { message: string }).message;
}
