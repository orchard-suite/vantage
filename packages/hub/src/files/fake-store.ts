/**
 * A person's file store behind the runtime's live port and gate, in memory:
 * a drive of a few files with their versions, and a site's library beside
 * it, answered the way the gate passes the store's answers on. A call
 * carries words (status first, then the version stamp, then the body); a
 * file crosses as a stream of its own, unless the gate is one from before it
 * could. The hub's tests and Sprout's evals run on it.
 */
import { excelFixture, wordFixture } from '../../../office/src/fixtures.ts';
import { excelText, writeExcel } from '../../../office/src/xlsx.ts';

const GATE = 'https://runtime-gate.example.com';
/** The gate a hub's runtime settings name to reach this store. */
export const STORE_GATE = `${GATE}/`;
export const DRIVE = '/v1.0/me/drive/items/';
/** The person's own drive, and the library of the site they also reach, by the ids the store gives them. */
export const OWN = 'b!OWN';
export const SITE = 'b!SITE';

export interface Stored {
  name: string;
  tag: number;
  bytes: Uint8Array;
  /** Each version before, oldest first. */
  was: Uint8Array[];
  /** The folder of the drive it is in, by id. */
  folder?: string;
  modified?: string;
}
export type Inputs = { method?: string; path: string; query?: Record<string, string>; body?: unknown; save?: boolean; stamp?: string; file?: { type: string; data: string } };
/** A request the hub made, as its fetch saw it. */
export interface StoreCall {
  readonly url: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string | undefined;
  /** What it sent when that is no text. */
  readonly raw?: RequestInit['body'];
  readonly signal?: AbortSignal | null | undefined;
}
interface Said {
  readonly status: number;
  readonly stamp?: string;
  readonly json?: unknown;
  readonly bytes?: Uint8Array;
}

export const ALL_TOOLS = ['read', 'save', 'cells', 'restore', 'preview', 'share'].map((t) => ({ id: `files.${t}`, tier: 'person' }));
/** The tools whose answer is the hub's alone: the runtime names them apart, in hub_tools, and offers them to no agent. */
const HUB_ONLY = new Set(['files.preview', 'files.share']);
const WHY: Readonly<Record<number, string>> = { 200: 'OK', 201: 'Created', 204: 'No Content', 206: 'Partial Content', 400: 'Bad Request', 403: 'Forbidden', 404: 'Not Found', 410: 'Gone', 412: "Precondition Failed: the file changed since it was read, or a new file's name is taken.", 423: 'Locked: the file is open somewhere, so it cannot be saved over now. Tell the person: a change to a file open in its app is made there' };

/** A version stamp, as the store writes one: no dots, so a change's line reads it whole. */
export const etag = (id: string, f: Stored): string => `"{${id.replace(/\W/g, '')}},${f.tag}"`;

/** The store, what it holds, and the switches that make it refuse or go quiet. */
export function fakeStore(tools: readonly { id: string; tier: string }[] = ALL_TOOLS, how: { readonly streams?: boolean } = {}) {
  const stored = (name: string, bytes: Uint8Array, folder?: string): Stored => ({ name, tag: 1, bytes, was: [], ...(folder ? { folder } : {}) });
  /** The files of the person's own drive, by id. */
  const drive = new Map<string, Stored>([
    ['DOC1', stored('Rollout.docx', wordFixture())],
    ['XL!2', stored('Sales.xlsx', excelFixture())],
    ['PDF3', stored('Menu.pdf', new Uint8Array([1]))],
  ]);
  /** The files of the site's library, by id. */
  const site = new Map<string, Stored>();
  const folders = new Map<string, string>();
  const rt = { ended: [] as string[], opened: 0, calls: [] as { tool: string; inputs: Inputs }[], locked: false, consent: false, preview: true, dead: false, silent: false, expired: false, deny: new Set<string>() };
  const json = (status: number, body: unknown, stamp?: string): Said => ({ status, json: body, ...(stamp ? { stamp } : {}) });
  const none = json(404, { error: { code: 'itemNotFound' } });
  const at = (id: string): Stored | undefined => drive.get(id) ?? site.get(id);
  const item = (id: string, f: Stored) => {
    const there = site.has(id);
    const folder = f.folder ? folders.get(f.folder) : undefined;
    return {
      id,
      name: f.name,
      eTag: etag(id, f),
      webUrl: there ? `https://shop.example.com/sites/Counters/Shared%20Documents/${encodeURIComponent(f.name)}` : `https://files.example.com/${id}`,
      size: f.bytes.length,
      lastModifiedDateTime: f.modified ?? `2026-12-0${Math.min(f.tag, 9)}T10:00:00Z`,
      parentReference: there ? { id: 'SITEROOT', driveId: SITE, driveType: 'documentLibrary', siteId: 'shop.sharepoint.com,1,2' } : { id: f.folder ?? 'ROOT', driveId: OWN, driveType: 'business', ...(folder ? { path: `/drives/${OWN}/root:/${folder}` } : {}) },
    };
  };
  const change = (f: Stored, bytes: Uint8Array): void => {
    f.was.push(f.bytes);
    f.bytes = bytes;
    f.tag += 1;
  };
  /** What the feed said at each of its markers, so the next reading says what moved since. */
  const marks: Map<string, string>[] = [new Map()];
  const feed = (token: string | undefined): Said => {
    if (rt.dead && token) return json(410, { error: { code: 'resyncRequired' } });
    const was = marks[Number(token ?? 0)]!;
    const root = { id: 'ROOT', name: 'root', root: {}, folder: {}, parentReference: { driveId: OWN } };
    const all: { id: string }[] = [...(token ? [] : [root]), ...[...folders].map(([id, name]) => ({ id, name, folder: {}, parentReference: { id: 'ROOT', driveId: OWN } })), ...[...drive].map(([id, f]) => item(id, f))];
    const now = new Map(all.map((d) => [d.id, JSON.stringify(d)]));
    marks.push(now);
    const value = [...all.filter((d) => was.get(d.id) !== now.get(d.id)), ...[...was.keys()].filter((id) => id !== 'ROOT' && !now.has(id)).map((id) => ({ id, deleted: {} }))];
    return json(200, { value, '@odata.deltaLink': `https://graph.example.com/v1.0/me/drive/root/delta?token=${marks.length - 1}` });
  };
  /** What the store answers one call. */
  const store = (tool: string, method: string, path: string, query: Readonly<Record<string, string>>, sent: { readonly body?: unknown; readonly bytes?: Uint8Array; readonly stamp?: string | undefined }): Said => {
    if (path === '/v1.0/me/drive/root/delta') return feed(query['token']);
    if (path === '/v1.0/search/query') {
      const { requests } = sent.body as { requests: [{ query: { queryString: string }; from: number; size: number }] };
      const words = requests[0].query.queryString.toLowerCase().replace(' isdocument:1', '').split(' ').map((w) => w.replace('*', ''));
      const hits = [...drive, ...site].filter(([, f]) => words.every((w) => f.name.toLowerCase().includes(w)));
      const { from, size } = requests[0];
      // The store's search writes an address with nothing escaped, unlike its other answers.
      const found = (id: string, f: Stored) => ({ ...item(id, f), webUrl: decodeURIComponent(item(id, f).webUrl) });
      return json(200, { value: [{ hitsContainers: [{ hits: hits.slice(from, from + size).map(([id, f]) => ({ hitId: id, resource: found(id, f) })), moreResultsAvailable: hits.length > from + size }] }] });
    }
    const search = /^\/v1\.0\/me\/drive\/root\/search\(q='(.*)'\)$/.exec(path);
    if (search) return json(200, { value: [...drive].filter(([, f]) => f.name.toLowerCase().includes(search[1]!.toLowerCase())).map(([id, f]) => item(id, f)) });
    if (path.startsWith('/v1.0/sites/')) return json(200, { displayName: 'Counters', webUrl: 'https://shop.example.com/sites/Counters' });
    const made = /^\/v1\.0\/me\/drive\/items\/([^/:]+):\/(.+):\/content$/.exec(path);
    if (made && tool === 'save') {
      const name = decodeURIComponent(made[2]!);
      const folder = made[1] === 'root' ? undefined : made[1];
      if ([...drive.values()].some((f) => f.name === name && f.folder === folder)) return json(412, {});
      const id = `NEW${drive.size + 1}`;
      const f = stored(name, sent.bytes!, folder);
      drive.set(id, f);
      return json(201, item(id, f), etag(id, f));
    }
    const share = /^\/v1\.0\/shares\/u!([^/]+)\/driveItem(.*)$/.exec(path);
    const link = share && Buffer.from(share[1]!, 'base64url').toString();
    const m = share ? [...drive, ...site].flatMap(([id, f]) => (item(id, f).webUrl === link ? [{ id, rest: share[2]!.replace(/^\//, '') }] : []))[0] : ((): { id: string; rest: string } | undefined => {
      const p = /^\/v1\.0\/(?:me\/drive|drives\/([^/]+))\/items\/([^/]+)\/?(.*)$/.exec(path);
      return p && (p[1] === SITE ? site : drive).has(p[2]!) ? { id: p[2]!, rest: p[3]! } : undefined;
    })();
    const f = m && at(m.id);
    if (!m || !f || rt.deny.has(m.id)) return none;
    const { id, rest } = m;
    const ok = (body: unknown): Said => json(200, body, etag(id, f));
    if (tool === 'save') {
      if (rt.locked) return json(423, {});
      if (sent.stamp !== etag(id, f)) return json(412, {});
      change(f, sent.bytes!);
      return ok(item(id, f));
    }
    if (tool === 'cells') {
      const cell = /^workbook\/worksheets\/([^/]+)\/range\(address='([A-Z]+\d+)'\)$/.exec(rest);
      if (!cell || method !== 'PATCH') return json(400, {});
      const sheet = decodeURIComponent(cell[1]!);
      const b = sent.body as { formulas?: string[][]; values?: unknown[][] };
      const v = b.formulas ? b.formulas[0]![0]! : String(b.values![0]![0] === true ? 'TRUE' : b.values![0]![0] === false ? 'FALSE' : b.values![0]![0]);
      const lines = excelText(f.bytes).text.split('\n');
      const head = lines.indexOf(`## ${sheet}`);
      const end = lines.findIndex((l, i) => i > head && l.startsWith('## '));
      const body = lines.slice(head + 1, end < 0 ? undefined : end).filter((l) => l.trim() && !l.startsWith(`${cell[2]}: `));
      change(f, writeExcel(f.bytes, [...lines.slice(0, head + 1), ...body, ...(v ? [`${cell[2]}: ${v}`] : []), ...(end < 0 ? [] : ['', ...lines.slice(end)])].join('\n')));
      return ok({ address: `${sheet}!${cell[2]}` });
    }
    if (tool === 'restore') {
      const v = /^versions\/(\d+)\.0\/restoreVersion$/.exec(rest);
      const back = v ? f.was[Number(v[1]) - 1] : undefined;
      if (!back) return none;
      if (rt.locked) return json(423, {});
      change(f, back);
      return { status: 204 };
    }
    if (tool === 'share') return rest === 'createLink' ? json(201, { link: { scope: (sent.body as { scope?: string }).scope, webUrl: `https://share.example.com/${id}` } }) : json(400, {});
    if (tool === 'preview') return rt.preview ? json(200, { getUrl: `https://preview.example.com/${id}?key=one-time` }) : json(403, {});
    if (rest === 'versions') return json(200, { value: [f.bytes, ...f.was.toReversed()].map((bytes, i) => ({ id: `${f.was.length + 1 - i}.0`, size: bytes.length, lastModifiedDateTime: `2026-12-0${Math.min(f.was.length + 1 - i, 9)}T10:00:00Z` })) });
    if (rest === 'content') return { status: 200, stamp: etag(id, f), bytes: query['format'] === 'pdf' ? new TextEncoder().encode('%PDF-1.7 a copy') : f.bytes };
    return ok(item(id, f));
  };
  /** Answers a call the hub sent the runtime's live port or its gate; undefined for any other. */
  const answer = async (c: StoreCall): Promise<Response | undefined> => {
    if (/\/v1\/live$/.test(c.url) && c.method === 'POST') {
      const { session } = JSON.parse(c.body ?? '{}') as { session: string };
      rt.opened += 1;
      return Response.json({ session, secret: `secret-of-${session}`, until: '2026-12-10T00:00:00Z', grant: true, tools: tools.filter((t) => !HUB_ONLY.has(t.id)), hub_tools: tools.filter((t) => HUB_ONLY.has(t.id)).map((t) => t.id), skipped: [], all_risks: false, hub_waits: [], ...(how.streams === false ? {} : { max_file: 250 << 20 }) }, { status: 201 });
    }
    const end = /\/v1\/live\/([^/]+)$/.exec(c.url);
    if (end && c.method === 'DELETE') return (rt.ended.push(end[1]!), Response.json({ ended: true }));
    const call = new RegExp(`^${GATE}/tools/([^/]+)/(call|file)$`).exec(c.url);
    if (!call) return undefined;
    // A store that never answers: its asker gives up, or goes.
    if (rt.silent) return new Promise<never>((_, reject) => c.signal?.addEventListener('abort', () => reject(c.signal!.reason as Error)));
    if (rt.expired) return ((rt.expired = false), new Response('', { status: 401 }));
    const tool = decodeURIComponent(call[1]!).slice('files.'.length);
    const held = tools.some((t) => t.id === `files.${tool}`);
    if (call[2] === 'file') {
      const stamp = c.headers['if-match'];
      const query = Object.fromEntries(new URLSearchParams(c.headers['graft-query'] ?? ''));
      const path = c.headers['graft-path']!;
      rt.calls.push({ tool, inputs: { method: c.method, path, query, ...(stamp ? { stamp } : {}) } });
      if (rt.consent || !held) return Response.json({ state: 'failed', text: 'sign in first', ...(rt.consent ? { consent: true } : {}) }, { headers: { 'graft-answer': 'gate' } });
      const a = store(tool, c.method, path, query, { stamp, ...(c.method === 'PUT' ? { bytes: new Uint8Array(await new Response(c.raw).arrayBuffer()) } : {}) });
      const headers = { 'graft-answer': 'product', ...(a.stamp ? { etag: a.stamp } : {}) };
      const part = a.bytes && /^bytes=(\d+)-(\d*)$/.exec(c.headers['range'] ?? '');
      if (!part) return a.bytes ? new Response(a.bytes.slice(), { status: a.status, headers: { ...headers, 'content-length': String(a.bytes.length) } }) : Response.json(a.json ?? null, { status: a.status, headers });
      const to = Math.min(part[2] ? Number(part[2]) + 1 : Infinity, a.bytes!.length);
      return new Response(a.bytes!.slice(Number(part[1]), to), { status: 206, headers: { ...headers, 'content-range': `bytes ${part[1]}-${to - 1}/${a.bytes!.length}` } });
    }
    const inputs = (JSON.parse(c.body ?? '{}') as { inputs: Inputs }).inputs;
    rt.calls.push({ tool, inputs });
    if (rt.consent) return Response.json({ state: 'failed', text: 'sign in first', consent: true });
    const a = store(tool, inputs.method ?? 'GET', inputs.path, inputs.query ?? {}, { body: inputs.body, stamp: inputs.stamp, ...(inputs.file ? { bytes: Uint8Array.from(Buffer.from(inputs.file.data, 'base64')) } : {}) });
    const text = `${a.status} ${WHY[a.status] ?? 'Refused'}${a.stamp ? `\nstamp: ${a.stamp}` : ''}\n${a.bytes ? `${a.bytes.length} bytes of x` : a.json === undefined ? '' : JSON.stringify(a.json)}`;
    return Response.json({ state: a.status < 300 ? 'succeeded' : a.status === 412 || a.status === 423 ? 'refused' : 'failed', text, ...(a.bytes ? { file: { type: 'x', data: Buffer.from(a.bytes).toString('base64') } } : {}) });
  };
  return { drive, site, folders, rt, answer, stored };
}
export type FakeStore = ReturnType<typeof fakeStore>;
