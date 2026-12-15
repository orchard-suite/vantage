/** A document carries pages: saved with it, found by search, and merged line by line when two sides change it. */
import { describe, expect, test } from 'bun:test';
import { world, testUser, SAMPLE_YAML } from '../testing.ts';
import { saveDocument } from './save.ts';
import { incomingFiles, pageFiles, readPage } from './pages.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { searchDocuments } from '../search.ts';
import { createWorker } from '../worker/loop.ts';

const WITH_PAGE = `${SAMPLE_YAML}  - id: guide
    kind: doc
    title: Guide
    file: pages/guide.md
    beside: context
`;

const GUIDE = '## Orders {#orders}\n\nThe [[shop-api]] takes orders.\n\n## Storage {#storage}\n\nOrders land in [[orders-db]].\n';

/** An author and their first workspace. */
const author = world(async (t) => {
  const { principal } = await testUser(t.ctx, 'author');
  return { principal, wsId: (await accessibleWorkspaces(t.ctx.db, principal))[0]!.id };
});

async function setUp() {
  const t = await author();
  const { principal, wsId } = t.made;
  return { ctx: t.ctx, principal, base: { orgId: 'default', workspaceId: wsId, authorUserId: principal.userId, who: principal.userId, surface: 'api' as const } };
}

describe('pages', () => {
  test('a save carries pages, search finds a heading, and a page the YAML stops naming is dropped', async () => {
    const { ctx, principal, base } = await setUp();
    const saved = await saveDocument(ctx, { ...base, yaml: WITH_PAGE, files: incomingFiles(ctx, 'default', pageFiles({ 'pages/guide.md': GUIDE })) });
    if (saved.status !== 'saved') throw new Error('expected save');
    expect(saved.version.attachments.map((a) => [a.path, a.contentType])).toEqual([['pages/guide.md', 'text/markdown; charset=utf-8']]);
    expect(await readPage(ctx, saved.version, 'pages/guide.md')).toBe(GUIDE);

    await createWorker(ctx).drain();
    expect((await searchDocuments(ctx.db, principal, 'storage')).map((h) => h.documentId)).toEqual([saved.document.id]);

    // A page the YAML stops naming is dropped with it.
    const dropped = await saveDocument(ctx, { ...base, documentId: saved.document.id, yaml: SAMPLE_YAML });
    if (dropped.status !== 'saved') throw new Error('expected save');
    expect(dropped.version.attachments).toEqual([]);
  });

  test('a page two sides changed is merged line by line, and the same lines are a conflict that names the page', async () => {
    const { ctx, base } = await setUp();
    const page = (text: string) => incomingFiles(ctx, 'default', pageFiles({ 'pages/guide.md': text }));
    const first = await saveDocument(ctx, { ...base, yaml: WITH_PAGE, files: page(GUIDE) });
    if (first.status !== 'saved') throw new Error('expected save');
    const doc = { ...base, documentId: first.document.id, yaml: WITH_PAGE };

    // A person edits the first section on the head.
    const person = await saveDocument(ctx, { ...doc, files: page(GUIDE.replace('takes orders', 'takes orders and refunds')), expectedVersionId: first.version.id });
    if (person.status !== 'saved') throw new Error('expected save');

    // An agent that read the first version rewrites the second section: both land.
    const agent = await saveDocument(ctx, { ...doc, files: page(GUIDE.replace('Orders land in', 'Every order is written to')), expectedVersionId: first.version.id });
    if (agent.status !== 'saved') throw new Error('expected save');
    const merged = (await readPage(ctx, agent.version, 'pages/guide.md'))!;
    expect(merged).toContain('takes orders and refunds');
    expect(merged).toContain('Every order is written to');

    // The agent sends the page as it first read it: the person's edit stays.
    const stale = await saveDocument(ctx, { ...doc, files: page(GUIDE), expectedVersionId: first.version.id });
    expect(stale.status).toBe('unchanged');

    // Both change the same line: the save comes back, naming the page.
    const clash = await saveDocument(ctx, { ...doc, files: page(GUIDE.replace('takes orders', 'rejects orders')), expectedVersionId: first.version.id });
    expect(clash.status).toBe('conflict');
    if (clash.status !== 'conflict') return;
    expect(clash.path).toBe('pages/guide.md');
    expect(clash.preview).toContain('<<<<<<< yours');
  });
});
