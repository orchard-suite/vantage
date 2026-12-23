/**
 * The two commands the plugin's session hooks run: `stack` refreshes this
 * machine's copy of the person's stack of instructions (ORC-0080 point 7),
 * and `standard` reads the platform standard of a repository's space. They
 * import only what they need, so the plugin's zip, which carries no
 * checkout, ships them bundled as one file (scripts/vantage-hooks.js) and an
 * estate that installs the zip refreshes the stack as a checkout does.
 * The full `vantage` command answers both through these same functions.
 */
import { claimsLines } from '../../mcp/src/claims-line.ts';
import { readHubLink } from '../../mcp/src/hub.ts';
import { bindingOf, restOf, textApiOf, type Rest } from '../../mcp/src/hub-http.ts';
import { intoOf, refreshStack } from '../../mcp/src/stack-copy.ts';
import { refreshStandard } from '../../mcp/src/standard-copy.ts';

type Flags = Readonly<Record<string, string | undefined>>;

const sameHub = (hub: string | undefined, url: string): boolean => hub === undefined || hub.replace(/\/+$/, '') === url;

/**
 * The space a repository's work is in. The estate's map names it on a
 * person's machine; where no map does, as in a sandbox, whose forge reaches
 * only its estate's repositories, the space is the one that holds the
 * registry the repository's vantage.yaml names, on the session's hub.
 * Undefined when neither names one the caller may open.
 */
async function spaceOf(rest: Rest, named: string | undefined, registry: string | undefined): Promise<string | undefined> {
  if (named) return named;
  if (!registry) return undefined;
  const res = await rest('GET', '/registries').catch(() => undefined);
  if (!res) return undefined;
  const { registries } = (await res.json()) as { registries: readonly { prefix: string; workspace: string }[] };
  return registries.find((r) => r.prefix.toUpperCase() === registry.toUpperCase())?.workspace || undefined;
}

/** Refreshes the stack, and answers what the session hears: its own layers, and the line that says the version. */
export async function stackCommand(flags: Flags): Promise<string> {
  const link = readHubLink();
  // Another hub's stack is not this machine's to write; the session hears nothing.
  if (!link || !sameHub(flags['hub'], link.url)) return '';
  const rest = restOf(link, (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(4_000) }));
  // The estate's and the person's layers go into user memory, alike for every session; this session's domains and program are its own, said here.
  const named = flags['into'];
  const space = await spaceOf(rest, flags['space'], flags['registry']);
  const got = await refreshStack(link.url, rest, space, new Date(), named ? { ...intoOf(), file: named } : intoOf());
  return [got.session, got.line].filter(Boolean).join('\n\n');
}

/** The standard of a repository's space and what is claimed in its kinds, as the session hears them. */
export async function standardCommand(flags: Flags): Promise<string> {
  if (!flags['workspace'] && !flags['registry']) throw new Error('standard needs --workspace <slug>, the space the repository maps to, or --registry <prefix>, the registry its vantage.yaml names');
  const link = readHubLink();
  // Another hub's standard is not this machine's to read; the session hears nothing.
  if (!link || !sameHub(flags['hub'], link.url)) return '';
  // A hub that hangs still leaves time, inside the hook's limit, to say how old the copy is.
  const rest = restOf(link, (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(4_000) }));
  const workspace = await spaceOf(rest, flags['workspace'], flags['registry']);
  if (!workspace) return '';
  // The standard and what is claimed in the repository's kinds (VAN-5023), read side by side inside the hook's limit.
  const kinds = (flags['kinds'] ?? '').split(',').map((k) => k.trim()).filter(Boolean);
  const [standard, claims] = await Promise.all([refreshStandard({ url: link.url, api: textApiOf(rest), bindingOf: bindingOf(rest) }, workspace), claimsLines(rest, link.url, kinds).catch(() => [])]);
  return [standard, ...claims].join('\n');
}

/** Reads `--name value` pairs. */
export function flagsOf(args: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a.startsWith('--') && i + 1 < args.length) out[a.slice(2)] = args[++i]!;
  }
  return out;
}

if (import.meta.main) {
  const [command, ...rest] = process.argv.slice(2);
  const run = command === 'stack' ? stackCommand : command === 'standard' ? standardCommand : undefined;
  if (!run) {
    console.error('usage: vantage-hooks stack [--space <slug> | --registry <prefix>] [--hub <url>] [--into <file>] | standard --workspace <slug> | --registry <prefix> [--hub <url>] [--kinds <a,b>]');
    process.exit(2);
  }
  const said = await run(flagsOf(rest));
  if (said) console.log(said);
  process.exit(0);
}
