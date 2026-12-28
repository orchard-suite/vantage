/** The calls that have a plan checked and end a check (VAN-3211), apart from the parts that draw one. */
import { send } from '../lib/api.ts';

/** Has a plan read again, or tells the read that stands what to change. */
export const readAgain = (key: string, says?: string): Promise<unknown> => send('POST', `/api/v1/plans/${encodeURIComponent(key)}/refresh`, says ? { says } : {});

/** Ends the agent that checks a plan, or works out its waits: what it held is free at once. */
export const stopCheck = (key: string): Promise<unknown> => send('DELETE', `/api/v1/items/${encodeURIComponent(key)}/lock`);
