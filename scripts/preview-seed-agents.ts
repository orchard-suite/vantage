/**
 * The agents of the preview hub (ORC-2008): the one Sprout runs on, one a
 * team and a person hold, whose new version reaches further and waits for
 * a yes, and one nobody was given yet.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { tell } from '../packages/hub/src/templates/fixture.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const CHAT = { name: 'sprout-chat', title: 'Sprout chat', version: 5, tools: 'vantage at all: person', holds: [{ tool: 'vantage', level: 'all' }, { tool: 'web', level: 'read' }], model: 'claude-model' };
const BUILDER = { name: 'shop-builder', title: 'Shop builder', version: 7, tools: 'vantage at items: person; code at use: forge', holds: [{ tool: 'vantage', level: 'items' }, { tool: 'code', level: 'use' }], repositories: 'beacon, comet', reach: 'packages.example.com', model: 'claude-model', fence: '$20 a run' };
const WRITER = { name: 'brief-writer', title: 'Brief writer', version: 2, tools: 'vantage at pages: person', holds: [{ tool: 'vantage', level: 'pages' }], model: 'claude-model' };
/** What Ada hands work to from a chat: it is named by what it makes. */
const APPS = { name: 'app-builder', title: 'Build a small app', version: 1, tools: 'vantage at items: person; code at use: forge', holds: [{ tool: 'vantage', level: 'items' }, { tool: 'code', level: 'use' }], model: 'claude-model' };

export async function seedAgents(t: TestApp, call: Call, ada: { readonly headers: Record<string, string>; readonly email: string }, member: { readonly email: string }): Promise<void> {
  await tell(t.ctx, DEFAULT_ORG, CHAT, BUILDER, WRITER, APPS);
  await call(ada.headers, 'POST', '/text/write', { writes: [{ address: 'sprout', text: `hosts:\n  shared: true\n  template: ${CHAT.name}\n` }] });
  const team = (await call(ada.headers, 'POST', '/admin/teams', { name: 'Store tools', slug: 'store-tools' })) as { slug: string };
  await call(ada.headers, 'PUT', `/templates/${BUILDER.name}/access`, { add: [`team:${team.slug}`, member.email] });
  await call(ada.headers, 'PUT', `/templates/${APPS.name}/access`, { add: [ada.email] });
  await tell(t.ctx, DEFAULT_ORG, { ...BUILDER, version: 8, repositories: 'beacon, comet, atlas', reach: 'packages.example.com, maps.example.com', reaches: 'the shop and the maps' });
}
