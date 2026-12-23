/**
 * The hub's HTTP API as the laptop calls it: one request with this
 * machine's token and the headers every call carries, and the text routes
 * a working copy uses. The bridge and the CLI share it, so both doors
 * reach the hub the same way.
 */
import type { HubLink } from './hub.ts';
import type { Listed, Result, TextApi } from './workcopy.ts';
import { RUN_HEADER } from './run-header.ts';
import { sessionRun } from './session-run.ts';

export type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>;
export type Rest = (method: string, path: string, body?: unknown) => Promise<Response>;

/** What a call names when its caller passes no headers: the session it runs in, as its run, so a restricted area's mark binds that conversation alone (VAN-2042). */
export function sessionHeaders(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const run = sessionRun(env);
  return run ? { [RUN_HEADER]: run } : {};
}

/** A call to `/api/v1<path>`; a refusal throws with the hub's own message. */
export function restOf(link: HubLink, fetchHub: Fetch = fetch, headers: Readonly<Record<string, string>> = sessionHeaders()): Rest {
  return async (method, path, body) => {
    const res = await fetchHub(`${link.url}/api/v1${path}`, { method, headers: { authorization: `Bearer ${link.token}`, ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (!res.ok) {
      const detail = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      throw new Error(`${res.status}: ${detail.message ?? detail.error ?? `the hub refused ${path}`}`);
    }
    return res;
  };
}

export function textApiOf(rest: Rest): TextApi {
  const q = (address: string): string => `?address=${encodeURIComponent(address)}`;
  return {
    list: async (address) => ((await (await rest('GET', `/text/list${q(address)}`)).json()) as { things: Listed[] }).things,
    read: async (address) => (await (await rest('GET', `/text/read${q(address)}`)).json()) as { address: string; version: string; text: string },
    file: async (address) => new Uint8Array(await (await rest('GET', `/text/file${q(address)}`)).arrayBuffer()),
    write: async (body) => ((await (await rest('POST', '/text/write', body)).json()) as { results: Result[] }).results,
  };
}

/** The address of the standard that binds a workspace, as the hub resolves its owner and the program it serves. */
export function bindingOf(rest: Rest): (workspace: string) => Promise<string> {
  return async (workspace) => ((await (await rest('GET', `/workspaces/${encodeURIComponent(workspace)}`)).json()) as { standard: string }).standard;
}
