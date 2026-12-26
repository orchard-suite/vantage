/**
 * What a proving space may reach outside the hub: the model, the catalog's
 * reads, the agent runtime, and the slide renderer, each at the address the
 * hub's own settings name. Everything else is refused before it is sent, so
 * a check on made-up work never mails a person, publishes a page, submits
 * time, or runs a real action.
 */
import type { Config } from '../config.ts';
import { currentWork } from '../load/work.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { jobRunner } from '../jobs/runner.ts';
import { isProving } from './org.ts';

/** The address a hub with a Claude credential and no gateway calls. */
const CLAUDE = 'https://api.anthropic.com';

/** The hosts a proving space's work may call. */
function hostsOf(config: Config): ReadonlySet<string> {
  const runner = jobRunner(config);
  const urls = [CLAUDE, config.AI_BASE_URL, catalogAsk(config)?.url, runner?.events, runner?.gate, config.SLIDE_RENDERER_URL];
  return new Set(urls.flatMap((u) => (u ? [new URL(u).host] : [])));
}

/** Why a proving space may not make this call, or undefined when it may. */
export function refusal(allowed: ReadonlySet<string>, url: string): string | undefined {
  const at = new URL(url);
  if (!allowed.has(at.host)) return `a proving space reaches no outside system, and ${at.host} is one`;
  // A run of a catalog action changes something real, whoever asks.
  if (/\/v1\/actions\/[^/]+\/run$/.test(at.pathname)) return 'a proving space runs no action in the catalog';
  return undefined;
}

/** The hub's fetch, which refuses a proving space's work any address but those. */
export function gatedFetch(inner: typeof fetch, config: Config): typeof fetch {
  const allowed = hostsOf(config);
  const call = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const org = currentWork()?.org;
    const why = org && isProving(org) ? refusal(allowed, typeof input === 'string' ? input : input instanceof URL ? input.href : input.url) : undefined;
    if (why) throw new Error(why);
    return inner(input, init);
  };
  return Object.assign(call, { preconnect: (url: string | URL) => inner.preconnect?.(url) }) as typeof fetch;
}
