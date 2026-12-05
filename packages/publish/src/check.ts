/**
 * Checks judge a public site before it leaves (VAN-3089): each reads the
 * whole output, and says what is wrong and where. A site with one finding
 * ships nothing. Every check is the same small interface, one file each,
 * so a new check is one file; an estate plugs in its own as a command
 * (checks/command.ts) that reads the output from a folder.
 */
import type { Artifact, Logger } from './target.ts';

/** One thing a check found wrong, and where. */
export interface Finding {
  readonly check: string;
  /** The file, as the site serves it, with no leading slash. */
  readonly path: string;
  readonly message: string;
}

export interface CheckContext {
  /** Where the site is served. */
  readonly site: string;
  /** Where the hub is, when a hub publishes: a site that names it leaks a way back to what it holds. */
  readonly hub?: string | undefined;
  readonly log: Logger;
}

export interface Check {
  readonly id: string;
  readonly description: string;
  run(files: readonly Artifact[], ctx: CheckContext): Promise<readonly Finding[]>;
}

/** Thrown when a check found something: nothing was sent. */
export class ChecksFailed extends Error {
  constructor(readonly findings: readonly Finding[]) {
    super(`${findings.length} ${findings.length === 1 ? 'check finding' : 'check findings'}, nothing shipped: ${findings.slice(0, 5).map(findingText).join('; ')}${findings.length > 5 ? '; and more' : ''}`);
    this.name = 'ChecksFailed';
  }
}

export const findingText = (f: Finding): string => `${f.check}: ${f.path}: ${f.message}`;

/** Runs every check over the whole output and throws with every finding, or returns when there are none. */
export async function runChecks(checks: readonly Check[], files: readonly Artifact[], ctx: CheckContext): Promise<void> {
  const findings: Finding[] = [];
  for (const c of checks) {
    const found = await c.run(files, ctx);
    ctx.log.info('check', { check: c.id, findings: found.length });
    findings.push(...found);
  }
  if (findings.length) throw new ChecksFailed(findings);
}

/** A file's text, for a check that reads words; undefined for one that holds none. */
export function textOf(a: Artifact): string | undefined {
  return /^(text\/|application\/(json|xml|javascript))/.test(a.contentType) ? new TextDecoder().decode(a.bytes) : undefined;
}

/** The bundle a document's page carries, as text: the JSON after `window.__VANTAGE__=`. */
export function pageBundle(text: string): string | undefined {
  const at = text.indexOf('window.__VANTAGE__=');
  if (at < 0) return undefined;
  const end = text.indexOf(';</script>', at);
  return end < 0 ? undefined : text.slice(at + 'window.__VANTAGE__='.length, end).replace(/<\\\/script/gi, '</script').replace(/<\\!--/g, '<!--');
}
