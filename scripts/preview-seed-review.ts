/**
 * The preview hub's finished sprint in review (VAN-3211): what Sprint 2
 * shipped, with a picture of each changed screen, the drawings it was
 * approved from, two places where they do not match, a comment of the last
 * review beside what was done about it, work with no picture, and a request
 * whose asker reads what they got. Each picture is a plain frame drawn
 * here, or the file of that name in the folder `PREVIEW_PICTURES` names.
 */
import { deflateSync } from 'node:zlib';
import type { TestApp } from '../packages/hub/src/testing.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { showcasePage } from './preview-seed-showcases.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
type Person = { readonly headers: Record<string, string>; readonly email: string };

/** The requests Beacon takes: a list of its own, each type with its form (VAN-3155). */
const BEACON_REQUESTS = `title: Beacon requests
kind:
  prefix: REQ
  name: Beacon requests
  base: request
  labels:
    - { name: dock, type: choice, title: Dock, choices: [north, south], hint: Where it happens. }
    - { name: needed, type: date, title: Needed by, hint: The first day you cannot do without it. }
    - { name: parcels, type: number, title: Parcels a week, min: 1 }
  types:
    - { name: question, title: A question, nature: question, hint: You want to know how something works. }
    - { name: problem, title: Something is broken, nature: problem, hint: It worked before and now it does not., asks: [dock] }
    - { name: label, title: Something new on a label, nature: change, hint: "A label should show more, or look another way.", asks: [parcels, needed] }
    - { name: scanner, title: A scanner, nature: change, hint: "You need one, or you need one replaced.", asks: [dock, needed] }
views: []
`;

/** Each picture: a desktop's or a phone's, and how many rows it holds, so two of one screen differ. */
const PICTURES = { 'inbox-before': ['wide', 9], 'inbox-after': ['wide', 6], 'inbox-drawn': ['wide', 5], 'work-before': ['wide', 8], 'work-after': ['wide', 11], 'map-after': ['wide', 3], 'inboxm-after': ['phone', 7], 'goalsm-after': ['phone', 10] } as const;
type PictureName = keyof typeof PICTURES;

/** A frame of a page as a PNG: its bar, its side, and its rows. */
function frame(kind: 'wide' | 'phone', rows: number): Uint8Array<ArrayBuffer> {
  const [w, h] = kind === 'wide' ? [960, 600] : [390, 844];
  const raw = Buffer.alloc((w * 3 + 1) * h);
  const side = kind === 'wide' ? 210 : 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const row = Math.floor((y - 70) / 50);
      const line = x > side + 24 && x < w - 24 && y > 90 && row < rows && (y - 70) % 50 > 12 && (y - 70) % 50 < 40;
      const c = y < 56 ? [238, 232, 218] : x < side ? [246, 242, 233] : line ? [214, 224, 246] : [255, 253, 248];
      raw.set(c, y * (w * 3 + 1) + 1 + x * 3);
    }
  const part = (type: string, data: Uint8Array): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(Bun.hash.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]));
}

async function picture(name: PictureName): Promise<Uint8Array<ArrayBuffer>> {
  const dir = process.env['PREVIEW_PICTURES'];
  const file = dir ? Bun.file(`${dir}/${name}.png`) : undefined;
  if (file && (await file.exists())) return new Uint8Array(await file.arrayBuffer());
  const [kind, rows] = PICTURES[name];
  return frame(kind, rows);
}

export interface ReviewSeed {
  /** The work to put in the sprint: what it held from the start, and what joined it while it ran. */
  readonly start: readonly string[];
  readonly joins: readonly string[];
  /** Ticks every line a piece of work had to meet. */
  readonly meet: (key: string) => Promise<void>;
  /** One of them asked its owner a question before it was built, and what the owner picked. */
  readonly asks: { readonly item: string; readonly ask: Record<string, unknown>; readonly answer: string };
  /** Adds what only a finished sprint has: where it does not match, and what was said last time. */
  readonly after: (plan: string, earlier: string) => Promise<void>;
}

export async function seedReviewWork(t: TestApp, call: Call, ada: Person, sam: Person, space: string): Promise<ReviewSeed> {
  const put = async (body: Record<string, unknown>): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { owner: ada.email, ...body })) as { key: string }).key;
  /** Each epic's page, told once its parts shipped. */
  const pages: (() => Promise<void>)[] = [];
  const epic = async (title: string, says: string): Promise<string> => {
    const key = await put({ kind: 'BCN', title, body: says });
    await attach(key, 'showcase.html', 'text/html', showcasePage(title, says));
    pages.push(async () => {
      await call(ada.headers, 'POST', `/items/${key}/move`, { to: 'done', note: 'Its parts shipped.' }).catch(() => undefined);
      await call(ada.headers, 'POST', `/items/${key}/showcase`, { file: 'showcase.html', sentence: says });
    });
    return key;
  };
  const attach = async (key: string, name: string, type: string, body: Uint8Array<ArrayBuffer> | string, shot?: { readonly screen: string; readonly when: 'before' | 'after' }): Promise<void> => {
    const q = new URLSearchParams({ name, ...(shot ? { ...shot, data: 'The preview hub' } : {}) });
    const r = await t.app.request(`/api/v1/items/${key}/files?${q}`, { method: 'POST', headers: { ...ada.headers, 'content-type': type, 'idempotency-key': crypto.randomUUID() }, body });
    if (r.status >= 300) throw new Error(`${name} did not attach to ${key}: ${r.status} ${await r.text()}`);
  };
  /** A piece of work as its item tells it: how it is now, the problem it solved, and the lines it has to meet. */
  const lines = new Map<string, number>();
  const piece = async (title: string, now: string, why: string, checks: readonly string[], more: Record<string, unknown> = {}): Promise<string> => {
    const key = await put({ kind: 'BCN', title, body: `${now}\n\n## Why\n\n${why}\n\n## Done when\n\n${checks.map((l) => `- [ ] ${l}`).join('\n')}`, ...more });
    lines.set(key, checks.length);
    return key;
  };
  const shot = async (key: string, name: PictureName, screen: string, when: 'before' | 'after'): Promise<void> => attach(key, `${name}.png`, 'image/png', await picture(name), { screen, when });

  const inbox = await epic('The Inbox shows each ask once', 'A person now sees every ask one time, and the count beside it is right.');
  await attach(inbox, 'inbox-drawn.png', 'image/png', await picture('inbox-drawn'));
  const once = await piece('Asks no longer repeat', 'A person sees each ask once, however many agents raised it, and the count beside the Inbox is the number of rows in it.', 'Two agents that needed the same answer each filed a card. A person answered one, and the other stayed, so the Inbox never reached zero.', ['Two asks with one answer show as one row.', 'An answer clears every copy of its ask.', 'The count is the number of rows.'], { kind: 'BCD', parent: inbox });
  await call(ada.headers, 'POST', `/items/${once}/notes`, { text: 'Measured on an Inbox of 400 asks:\n\n- The list opens in 90 milliseconds. It took 640 before.\n- An answer clears its copies in one write.' });
  await shot(once, 'inbox-before', 'Inbox', 'before');
  await shot(once, 'inbox-after', 'Inbox', 'after');
  await shot(once, 'inboxm-after', 'Inbox on a phone', 'after');
  const plans = await epic('Plans read at a glance', 'The whole program fits on one screen, and each row says what kind of work it is.');
  const types = await piece('Each row shows its type and size', 'Each row of the Work table now shows its type and its size.', 'A person opened each row to learn whether it was a bug, and how big it was.', ['Each row shows its type.', 'Each row shows its size.'], { kind: 'BCD', parent: plans });
  await shot(types, 'work-before', 'Work table', 'before');
  await shot(types, 'work-after', 'Work table', 'after');
  const map = await piece('The whole program fits on one map', 'One picture holds every big piece of work and says where each one stands.', 'No page answered the large question, where does all the work stand, so a person put it together from five lists.', ['Every epic of the program is on the map.', 'A color says where each one stands.', 'The map reads on a phone.'], { kind: 'BCD', parent: plans });
  await shot(map, 'map-after', 'Map', 'after');
  const goals = await piece('Goals open on a phone', 'A person reads the whole goal tree on a phone.', 'The goal tree was as wide as a desk, so on a phone it ran off the screen.', ['The tree folds to one column.', 'Each goal opens with one press.']);
  await shot(goals, 'goalsm-after', 'Goals on a phone', 'after');
  const badge = await piece('A read clears its badge', 'A badge clears the moment its thing is read, on every device.', 'A person read a page on the phone, and the desk still said it was new.', ['A read on one device clears the badge on the others.'], { labels: { type: 'bug' } });
  await call(ada.headers, 'POST', `/items/${badge}/notes`, { text: 'No picture: The badge draws the same. Only when it clears changed.' });
  const library = await piece('The library opens on Recent', 'The library opens on what a person read last.', 'It opened on the full list of 900 documents, and most visits go back to one read this week.', ['It opens on Recent.', 'It remembers another tab once one is picked.']);
  const spend = await piece('The digest says who wrote each line', 'Each line of the morning digest names who wrote it.', 'A reader could not tell a line a person wrote from one an agent wrote.', ['Each line names its writer.']);

  // A person asked for one of them, and it names their request.
  await call(ada.headers, 'POST', `/workspaces/${space}/documents`, { name: 'Beacon requests', yaml: BEACON_REQUESTS });
  const { key: ask } = (await call(ada.headers, 'PUT', '/items', { kind: 'REQ', title: 'I cannot tell which rows are bugs', body: 'In the Work table I cannot tell which rows are bugs, so I open each one. Show the type and the size.', labels: { type: 'problem' } })) as { key: string };
  await call(ada.headers, 'POST', `/items/${ask}/links`, { rel: 'proof', target: types });
  await call(ada.headers, 'PUT', '/items', { item: ask, owner: sam.email });
  await call(ada.headers, 'POST', `/items/${ask}/move`, { to: 'accepted' });

  const { db } = t.ctx;
  const row = async (key: string): Promise<{ id: string; owner: string }> => (await db.query<{ id: string; owner: string }>('select id, owner_id as owner from items where org_id = $1 and key = $2', [DEFAULT_ORG, key]))[0]!;
  const file = async (key: string, name: string): Promise<string> => (await db.query<{ id: string }>('select f.id from item_files f join items i on i.id = f.item_id where i.key = $1 and f.name = $2', [key, name]))[0]!.id;
  return {
    start: [once, badge],
    joins: [types, map, goals, library, spend],
    meet: async (key) => {
      for (let n = 1; n <= (lines.get(key) ?? 0); n++) await call(ada.headers, 'POST', `/items/${key}/ticks`, { criterion: n, note: 'Seen on the preview hub.' });
    },
    asks: { item: map, ask: { ask: '**Should the map open on one program or on all of them?**', header: 'What the map opens on', why: 'The first view decides what the map draws, so nothing goes on without it.', asks: 'choice', choices: [{ label: 'All of them', line: 'A person sees the whole estate at once.', pick: true, because: 'It is the question the map is for.' }, { label: 'One program', line: 'It opens on the program a person last read.' }] }, answer: 'All of them' },
    after: async (plan, earlier) => {
      for (const tell of pages) await tell();
      // A builder's commit changed the library's screen, and nobody said why there is no picture.
      await db.query("insert into run_commits (org_id, run_id, sha, work, closes, screens) values ($1, 'preview-library', $2, $3, $3, '{library.tsx}')", [DEFAULT_ORG, 'b'.repeat(40), [library]]);
      const end = async (key: string, name: string, findings: readonly unknown[]): Promise<void> => void (await db.query("update review_checks set ended_at = now(), attempts = 1, outcome = $3, findings = $4 where plan_id = $1 and file_id = $2", [(await row(plan)).id, await file(key, name), findings.length ? 'differs' : 'matches', JSON.stringify(findings)]));
      for (const [k, n] of [[once, 'inboxm-after.png'], [types, 'work-after.png'], [map, 'map-after.png']] as const) await end(k, n, []);
      await end(once, 'inbox-after.png', [{ says: 'The alert takes two lines. The drawing shows one.', region: { x: 0.008, y: 0.265, w: 0.44, h: 0.115 }, against: { item: inbox, file: await file(inbox, 'inbox-drawn.png'), region: { x: 0.008, y: 0.265, w: 0.44, h: 0.08 } } }]);
      await end(goals, 'goalsm-after.png', [{ says: 'On a phone, the buttons above the goals take three rows.', region: { x: 0.03, y: 0.16, w: 0.94, h: 0.25 }, against: { line: 'The top third of every page holds only what the page exists to show.', ref: 'BEA-3001', program: 'Beacon' } }]);
      // Said in the review of the sprint before, and done in this one.
      const { id, owner } = await row(types);
      const page = `/w/${space}/work/${earlier}#review`;
      await db.query("insert into comment_batches (id, org_id, user_id, page, title, sent_at) values ('cb_previewreview', $1, $2, $3, 'Sprint 1', now() - interval '14 days')", [DEFAULT_ORG, owner, page]);
      await db.query(
        `insert into page_comments (id, org_id, user_id, page, title, anchor, body, pictures, batch_id, n, result, answer, item_id, created_at, updated_at)
         values ('c_previewreview', $1, $2, $3, 'Sprint 1', $4, 'I cannot tell which rows are bugs. Show the type and the size.', '[]', 'cb_previewreview', 1, 'changed', $5, $6, now() - interval '14 days', now() - interval '14 days')`,
        [DEFAULT_ORG, owner, page, JSON.stringify({ kind: 'picture', item: types, file: await file(types, 'work-before.png'), screen: 'Work table', region: { x: 0.38, y: 0.18, w: 0.16, h: 0.8 } }), `It became ${types} (Each row shows its type and size).`, id],
      );
    },
  };
}
