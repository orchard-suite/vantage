/**
 * The preview hub's showcases (VAN-3143): Comet's roadmap with three
 * finished outcomes, each reported done on its own day and each with its
 * one page, so the Showcases list and an item's own link have something
 * to draw. Every write goes through the hub's API, as Ada's.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { dayOf } from '../packages/hub/src/day.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
type Person = { readonly headers: Record<string, string>; readonly email: string };

const KIND = 'title: Comet roadmap\nkind: { prefix: CMR, name: Comet roadmap, base: roadmap-item }\nviews: []\n';

/** Each outcome: its title, how many days ago it was done, and its page's first sentence. */
const OUTCOMES: readonly (readonly [string, number, string])[] = [
  ['Orders print their own labels', 2, 'Each order now prints its label the moment it is packed.'],
  ['Prices answer in under a second', 9, 'The price list answers from a cache, in under a second.'],
  ['A cart keeps its items for a week', 23, 'A shopper who leaves finds the cart as they left it, for seven days.'],
];

/** A showcase as the renderer's email layout draws one: light only, no page color, no script. */
export const showcasePage = (title: string, sentence: string): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="light only"><title>${title}</title></head>` +
  `<body style="margin:0;font:16px/1.55 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1c1b19"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">` +
  `<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px"><tr><td style="padding:32px 24px">` +
  `<p style="margin:0 0 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#6b6862">Showcase</p>` +
  `<h1 style="margin:0 0 12px;font-size:28px;line-height:1.2">${title}</h1><p style="margin:0 0 20px;font-size:18px;color:#3d3b37">${sentence}</p>` +
  `<h2 style="margin:24px 0 8px;font-size:18px">What changed</h2><p style="margin:0">Shown on demo data. The work, its proof, and its cost are on the item.</p>` +
  `</td></tr></table></td></tr></table></body></html>`;

export async function seedShowcases(t: TestApp, call: Call, ada: Person, workspace: string): Promise<void> {
  await call(ada.headers, 'POST', `/workspaces/${workspace}/documents`, { name: 'Comet roadmap kind', yaml: KIND });
  for (const [title, ago, sentence] of OUTCOMES) {
    const { key } = (await call(ada.headers, 'PUT', '/items', { kind: 'CMR', title, owner: ada.email })) as { key: string };
    await call(ada.headers, 'POST', `/items/${key}/move`, { to: 'reported', note: 'Shipped and in use.', on: dayOf(Date.now() - ago * 86_400_000) });
    const sent = await t.app.request(`/api/v1/items/${key}/files?name=showcase.html`, { method: 'POST', headers: { ...ada.headers, 'content-type': 'text/html', 'idempotency-key': crypto.randomUUID() }, body: showcasePage(title, sentence) });
    if (sent.status >= 300) throw new Error(`the showcase of ${key} did not attach: ${sent.status} ${await sent.text()}`);
    await call(ada.headers, 'POST', `/items/${key}/showcase`, { file: 'showcase.html', sentence });
  }
}
