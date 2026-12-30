/** The frame's scope path (VAN-5017), and its version (VAN-3123): an unchanged frame is answered 304 for one statement, and a changed one never is. */
import { describe, expect, test } from 'bun:test';
import { scopesAbove } from './shell-data.ts';
import { settleModels, world, type TestApp } from '../testing.ts';
import { sealSession, SESSION_COOKIE } from '../auth/session.ts';
import { ensureUser } from '../auth/identity.ts';
import { FRAME_PATH } from './app-paths.ts';
import { READER_TABLES, VERSIONED } from '../shared/tag.ts';
import type { Work } from '../load/work.ts';
import type { FrameModel } from './frame-model.ts';

/** Ada with a space of her own and a kind of work in it, signed in through the browser. */
const hub = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
  await send('POST', '/workspaces', { name: 'Beacon' });
  await send('POST', '/workspaces/beacon/documents', { yaml: 'title: Beacon roadmap\nkind: { prefix: BCN, name: Beacon roadmap, base: work-item }\nviews: []\n' });
  await send('PUT', '/items', { kind: 'BCN', title: 'First', owner: 'ada@example.com' });
  const bo = await t.bearer('bo');
  await send('POST', '/workspaces/beacon/grants', { role: 'author', subjectKind: 'user', subjectId: bo.principal.userId });
  return { bo: bo.headers, bearer: ada.headers, subject: ada.principal.subject, orgId: ada.principal.orgId, userId: ada.principal.userId };
});

/** Ada's browser session: one for the whole test, as a browser keeps one. */
const sessions = new WeakMap<TestApp, Promise<string>>();

/** One frame read as Ada's browser asks for it, with what the request sent its database. */
async function frame(t: TestApp & { made: { userId: string } }, tag?: string): Promise<{ status: number; tag: string | null; body?: FrameModel; trips: number; statements: number }> {
  let work: Work | undefined;
  const ended = t.ctx.load.endRequest.bind(t.ctx.load);
  t.ctx.load.endRequest = (w, r) => ((work = w), ended(w, r));
  try {
    if (!sessions.has(t)) sessions.set(t, sealSession(t.ctx.config.SESSION_SECRET, t.made.userId));
    const cookie = `${SESSION_COOKIE}=${await sessions.get(t)!}`;
    const r = await t.app.request(FRAME_PATH, { headers: { cookie, ...(tag ? { 'if-none-match': tag } : {}) } });
    const body = r.status === 200 ? ((await r.json()) as FrameModel) : undefined;
    return { status: r.status, tag: r.headers.get('etag'), ...(body ? { body } : {}), trips: work!.trips, statements: work!.parts.db.calls };
  } finally {
    t.ctx.load.endRequest = ended;
  }
}

describe('the frame', () => {
  test('the tree keeps only the scopes on the way to a space', () => {
    const all = [{ id: 'a', name: 'A', kind: 'organization' }, { id: 'b', name: 'B', kind: 'team', parent: 'a' }, { id: 'c', name: 'C', kind: 'program', parent: 'b' }, { id: 'd', name: 'D', kind: 'team', parent: 'a' }];
    expect(scopesAbove(all, ['c']).map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(scopesAbove(all, []).map((s) => s.id)).toEqual([]);
  });

  test('an unchanged frame is answered 304 for one statement, and a changed space, name, favorite, or count never is', async () => {
    const t = await hub();
    const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...t.made.bearer }, body: JSON.stringify(body) });
    // A reader with no Inbox row yet is read from its sources, which have no number: that frame has no version.
    expect((await frame(t)).tag).toBeNull();
    await settleModels(t.ctx);
    const first = await frame(t);
    expect(first.status).toBe(200);
    expect(first.tag).toBe(first.body!.tag!);
    const again = await frame(t, first.tag!);
    expect({ status: again.status, statements: again.statements, trips: again.trips }).toEqual({ status: 304, statements: 1, trips: 1 });

    // Each change reaches the next load, and the load after it is unchanged again.
    let held = first.tag!;
    const changed = async (what: string, see: (f: FrameModel) => unknown): Promise<void> => {
      const next = await frame(t, held);
      expect({ what, status: next.status }).toEqual({ what, status: 200 });
      expect({ what, seen: !!see(next.body!) }).toEqual({ what, seen: true });
      held = next.tag!;
      expect({ what, status: (await frame(t, held)).status }).toEqual({ what, status: 304 });
    };
    await send('POST', '/workspaces', { name: 'Harbor' });
    await changed('a new space', (f) => f.workspaces.some((w) => w.slug === 'harbor'));
    await ensureUser(t.ctx.db, t.ctx.log, t.made.orgId, { subject: t.made.subject, name: 'Ada Lovelace' });
    await changed('a new name', (f) => f.user.name === 'Ada Lovelace');
    await send('PUT', '/me/favorites', { mine: ['harbor'] });
    await changed('a new favorite', (f) => f.user.favorites?.own.mine.includes('harbor'));
    // A count the worker keeps moves the version as it folds. What the earlier changes left for the worker is folded
    // first, and Bo files an item of his own, which asks nothing of Ada's Inbox, so only the count can move her frame.
    await settleModels(t.ctx);
    held = (await frame(t)).tag!;
    expect((await t.json('/api/v1/items', { method: 'PUT', headers: { 'idempotency-key': crypto.randomUUID(), ...t.made.bo }, body: JSON.stringify({ kind: 'BCN', title: 'Second', owner: 'bo@example.com' }) })).status).toBeLessThan(300);
    await settleModels(t.ctx);
    await changed('a new item', (f) => f.shell.spaces['beacon']?.kinds.find((k) => k.address === 'beacon/beacon-roadmap')?.count === 2);
  });

  test('every table the frame reads has a number in its version', async () => {
    const t = await hub();
    await frame(t);
    await settleModels(t.ctx);
    const read = new Set<string>();
    const seen = (text: string): void => {
      // A name a statement gives a part of itself (with x as ...) is no table.
      const own = new Set([...text.matchAll(/\b([a-z_][a-z0-9_]*)\s*(?:\([^()]*\))?\s+as\s*(?:materialized\s*)?\(/gi)].map((m) => m[1]!.toLowerCase()));
      for (const m of text.matchAll(/\b(?:from|join)\s+(?:lateral\s+)?([a-z_][a-z0-9_]*)\b(?!\s*\()/gi)) if (!own.has(m[1]!.toLowerCase())) read.add(m[1]!.toLowerCase());
    };
    const { db, dbRead } = t.ctx;
    const watch = (d: typeof db): typeof db => ({ ...d, query: ((text: string, params?: readonly unknown[]) => (seen(text), d.query(text, params))) as typeof d.query, transaction: (fn) => d.transaction((tx) => fn(watch(tx))) });
    Object.assign(t.ctx, { db: watch(db), dbRead: watch(dbRead) });
    try {
      expect((await frame(t)).tag).not.toBeNull();
    } finally {
      Object.assign(t.ctx, { db, dbRead });
    }
    // The numbers themselves; a head version, which never changes once written; and the views over versioned tables.
    // Whether the sign-in still holds is asked before the version is, on every load, so its table needs no number.
    const covered = new Set<string>([...Object.values(VERSIONED).flat(), ...READER_TABLES, 'ended_sessions', 'shared_versions', 'reader_versions', 'desk_wanted', 'versions', 'items', 'item_named', 'kind_counted']);
    expect([...read].filter((x) => !covered.has(x)).sort()).toEqual([]);
  });
});
