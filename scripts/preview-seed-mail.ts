/** The preview hub's Dispatch (preview-hub.ts wires it): it sends nothing on, and takes each address a space names, so the settings and the request form show one. */
const DISPATCH = 'https://dispatch.example.com';

export const MAIL_ENV = { DISPATCH_URL: DISPATCH, DISPATCH_TOKEN: 'preview', DISPATCH_CLIENT_ID: 'dispatch' };

/** Answers what the hub sends Dispatch, and hands every other call on. */
export function mailEndpoint(next: typeof fetch): typeof fetch {
  return Object.assign(async (input: string | URL | Request, init?: RequestInit) => (String(input).startsWith(DISPATCH) ? Response.json({ messages: 1, addresses: 1 }) : next(input, init)), { preconnect: next.preconnect });
}
