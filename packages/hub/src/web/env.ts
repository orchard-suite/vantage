/** The Hono environment: what middleware sets on a request for routes to read. */
import type { Principal } from '../auth/principal.ts';

export interface HubVariables {
  principal?: Principal;
  csrf?: string;
  requestId: string;
  nonce: string;
  /** The feed position a page is read at, which its answer says (SEEN_HEADER). */
  seen?: number;
}

export type HubEnv = { Variables: HubVariables };
