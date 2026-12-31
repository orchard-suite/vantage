/** The Hono environment: what middleware sets on a request for routes to read. */
import type { Principal } from '../auth/principal.ts';
import type { Refusal, RefusedSignIn, Watch } from '../guard/watch.ts';

export interface HubVariables {
  principal?: Principal;
  csrf?: string;
  requestId: string;
  nonce: string;
  /** Where the call came from, past the proxies the hub trusts (guard/address.ts). */
  address: string;
  /** What counts and watches refused calls. */
  watch: Watch;
  /** The sign-in the call carried, when the hub refused it. */
  refusedSignIn?: RefusedSignIn;
  /** Why this call is refused, set where the status alone does not say; `tried` is the code it sent. */
  refusal?: { readonly reason: Refusal; readonly tried?: string };
  /** The 404 this call answers is a plain no to a caller allowed to ask, such as whether a file is held: nothing was refused. */
  absent?: true;
  /** The feed position a page is read at, which its answer says (SEEN_HEADER). */
  seen?: number;
}

/** What the server hands each call: the address its connection came from. */
export interface HubBindings {
  readonly peer?: string | undefined;
}

export type HubEnv = { Variables: HubVariables; Bindings: HubBindings };
