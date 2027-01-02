/** The preview hub's Dispatch (preview-hub.ts wires it): it sends nothing on, takes each address a space names, so the settings and the request form show one, and holds the file a vendor sent back. */
import { appPrincipal } from '../packages/hub/src/auth/principal.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { sha256Bytes } from '../packages/hub/src/crypto.ts';
import { REPLY_EVENT, takeAnswer } from '../packages/hub/src/events/answers.ts';
import { mintMailReply } from '../packages/hub/src/notify/reply-token.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

const DISPATCH = 'https://dispatch.example.com';
const CLIENT = 'dispatch';

export const MAIL_ENV = { DISPATCH_URL: DISPATCH, DISPATCH_TOKEN: 'preview', DISPATCH_CLIENT_ID: CLIENT };

/** The file the vendor sends back, and where Dispatch keeps it. */
const SENT = { path: '/v1/answers/count/files/0', name: 'count-while-open.txt', text: 'Count while the store is open\n\n1. Open Settings, then Count.\n2. Turn on "The store is open".\n3. Scan one shelf at a time.\n' };

/** Answers what the hub sends Dispatch, and hands every other call on. */
export function mailEndpoint(next: typeof fetch): typeof fetch {
  return Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url === `${DISPATCH}${SENT.path}`) return new Response(SENT.text);
    return url.startsWith(DISPATCH) ? Response.json({ messages: 1, addresses: 1 }) : next(input, init);
  }, { preconnect: next.preconnect });
}

/** A note Sam sent from a request to the vendor of the hand scanners, who answered with a file (VAN-3155 point 10). */
export async function seedSentNote(t: TestApp, call: (method: string, path: string, body?: unknown) => Promise<unknown>, title: string, vendor: string): Promise<void> {
  const { db } = t.ctx;
  const [item] = await db.query<{ id: string; key: string }>('select id, key from item_rows where title = $1', [title]);
  await call('POST', `/items/${item!.key}/notes`, { text: 'Can your hand scanner count a shelf while people shop? Each store has two of the 2024 model.', sendTo: [vendor] });
  const [mail] = await db.query<{ id: string }>('select id from note_mails where item_id = $1', [item!.id]);
  const bytes = new TextEncoder().encode(SENT.text);
  const data = { token: await mintMailReply(db, item!.id, mail!.id), medium: 'email', from: vendor, vouched: true, text: 'Yes, from version 8 on. The steps are in the file. Try it in one store first.', files: [{ name: SENT.name, type: 'text/plain', size: bytes.length, sha256: await sha256Bytes(bytes), path: SENT.path }] };
  const took = await takeAnswer(t.ctx, appPrincipal(DEFAULT_ORG, CLIENT), CLIENT, { id: 'count-1', source: `app:${CLIENT}`, type: REPLY_EVENT, data });
  if (took.event !== 'taken') throw new Error(`the vendor's answer was dropped: ${took.reason}`);
}
