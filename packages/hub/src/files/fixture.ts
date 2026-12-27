/**
 * A person's file store behind the runtime's live port and gate, faked for
 * the tests: a drive of a few files with their versions, answered the way
 * the gate passes the store's answers on (status first, then the version
 * stamp, then the body).
 */
import { expect } from 'bun:test';
import { RUNNER, seeded } from '../jobs/fixture.ts';
import { excelFixture, wordFixture } from '../../../office/src/fixtures.ts';
import { excelText, writeExcel } from '../../../office/src/xlsx.ts';

const GATE = 'https://runtime-gate.example.com';
const LIVE = 'https://runtime-events.example.com/v1/live';
export const DRIVE = '/v1.0/me/drive/items/';
const template = (key: string) => ({ blueprint: 'agent_template', key, title: key, fields: { version: 1, owner: 'lead@example.com', runs: 'live', covers: 'personal', tested: 'passed' } });

export interface Stored {
  name: string;
  tag: number;
  bytes: Uint8Array;
  /** Each version before, oldest first. */
  was: Uint8Array[];
}
export type Inputs = { method?: string; path: string; query?: Record<string, string>; body?: unknown; save?: boolean; stamp?: string; file?: { type: string; data: string } };

export const ALL_TOOLS = ['read', 'save', 'cells', 'restore', 'preview', 'share'].map((t) => ({ id: `files.${t}`, tier: 'person' }));
/** The tools whose answer is the hub's alone: the runtime names them apart, in hub_tools, and offers them to no agent. */
const HUB_ONLY = new Set(['files.preview', 'files.share']);

/** A version stamp, as the store writes one: no dots, so a change's line reads it whole. */
export const etag = (id: string, f: Stored): string => `"{${id.replace(/\W/g, '')}},${f.tag}"`;

export async function driveWorld(tools: readonly { id: string; tier: string }[] = ALL_TOOLS) {
  const s = await seeded({ SPROUT_FILES_PREVIEWS: 'https://*.example.com', JOB_RUNNER: JSON.stringify({ ...RUNNER, gate: `${GATE}/` }) });
  s.net.templates.push(template('files'));
  expect((await s.t.json('/api/v1/switches/files', { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ on: true, version: 1 }) })).status).toBe(200);
  const drive = new Map<string, Stored>([
    ['DOC1', { name: 'Rollout.docx', tag: 1, bytes: wordFixture(), was: [] }],
    ['XL!2', { name: 'Sales.xlsx', tag: 1, bytes: excelFixture(), was: [] }],
    ['PDF3', { name: 'Menu.pdf', tag: 1, bytes: new Uint8Array([1]), was: [] }],
  ]);
  const rt = { ended: [] as string[], calls: [] as { tool: string; inputs: Inputs }[], locked: false, consent: false, preview: true };
  const answer = (state: string, text: string, extra: Record<string, unknown> = {}) => Response.json({ state, text, ...extra });
  const item = (id: string, f: Stored) => ({ id, name: f.name, eTag: etag(id, f), webUrl: `https://files.example.com/${id}`, size: f.bytes.length, lastModifiedDateTime: `2026-12-0${Math.min(f.tag, 9)}T10:00:00Z` });
  const ok = (id: string, f: Stored, body: unknown) => answer('succeeded', `200 OK\nstamp: ${etag(id, f)}\n${JSON.stringify(body)}`);
  const change = (f: Stored, bytes: Uint8Array): void => {
    f.was.push(f.bytes);
    f.bytes = bytes;
    f.tag += 1;
  };
  s.net.also = (c) => {
    if (c.url === LIVE && c.method === 'POST') {
      const { session } = JSON.parse(c.body ?? '{}') as { session: string };
      return Response.json({ session, secret: `secret-of-${session}`, until: '2026-12-10T00:00:00Z', grant: true, tools: tools.filter((t) => !HUB_ONLY.has(t.id)), hub_tools: tools.filter((t) => HUB_ONLY.has(t.id)).map((t) => t.id), skipped: [], all_risks: false, hub_waits: [] }, { status: 201 });
    }
    const end = /\/v1\/live\/([^/]+)$/.exec(c.url);
    if (end && c.method === 'DELETE') return (rt.ended.push(end[1]!), Response.json({ ended: true }));
    const call = new RegExp(`^${GATE}/tools/([^/]+)/call$`).exec(c.url);
    if (!call) return undefined;
    const tool = decodeURIComponent(call[1]!).slice('files.'.length);
    const inputs = (JSON.parse(c.body ?? '{}') as { inputs: Inputs }).inputs;
    rt.calls.push({ tool, inputs });
    if (rt.consent) return answer('failed', 'sign in first', { consent: true });
    const search = /^\/v1\.0\/me\/drive\/root\/search\(q='(.*)'\)$/.exec(inputs.path);
    if (search) {
      const q = search[1]!.toLowerCase();
      return answer('succeeded', `200 OK\n${JSON.stringify({ value: [...drive].filter(([, f]) => f.name.toLowerCase().includes(q)).map(([id, f]) => item(id, f)) })}`);
    }
    const made = /^\/v1\.0\/me\/drive\/items\/root:\/(.+):\/content$/.exec(inputs.path);
    if (made && tool === 'save') {
      const name = decodeURIComponent(made[1]!);
      if ([...drive.values()].some((f) => f.name === name)) return answer('refused', '412 Precondition Failed: the file changed since it was read, or a new file\'s name is taken.');
      const id = `NEW${drive.size + 1}`;
      const f: Stored = { name, tag: 1, bytes: Uint8Array.from(Buffer.from(inputs.file!.data, 'base64')), was: [] };
      drive.set(id, f);
      return answer('succeeded', `201 Created\nstamp: ${etag(id, f)}\n${JSON.stringify(item(id, f))}`);
    }
    const [id, ...rest] = inputs.path.slice(DRIVE.length).split('/');
    const f = drive.get(id!);
    if (!f) return answer('failed', '404 Not Found\n{"error":{"code":"itemNotFound"}}');
    const at = rest.join('/');
    if (tool === 'save') {
      if (rt.locked) return answer('refused', '423 Locked: the file is open somewhere, so it cannot be saved over now. Tell the person: a change to a file open in its app is made there');
      if (inputs.stamp !== etag(id!, f)) return answer('refused', '412 Precondition Failed: the file changed since it was read.');
      change(f, Uint8Array.from(Buffer.from(inputs.file!.data, 'base64')));
      return ok(id!, f, item(id!, f));
    }
    if (tool === 'cells') {
      const cell = /^workbook\/worksheets\/([^/]+)\/range\(address='([A-Z]+\d+)'\)$/.exec(at);
      if (!cell || inputs.method !== 'PATCH') return answer('failed', '400 Bad Request\n{}');
      const sheet = decodeURIComponent(cell[1]!);
      const b = inputs.body as { formulas?: string[][]; values?: unknown[][] };
      const v = b.formulas ? b.formulas[0]![0]! : String(b.values![0]![0] === true ? 'TRUE' : b.values![0]![0] === false ? 'FALSE' : b.values![0]![0]);
      const lines = excelText(f.bytes).text.split('\n');
      const head = lines.indexOf(`## ${sheet}`);
      const end = lines.findIndex((l, i) => i > head && l.startsWith('## '));
      const body = lines.slice(head + 1, end < 0 ? undefined : end).filter((l) => l.trim() && !l.startsWith(`${cell[2]}: `));
      const next = [...lines.slice(0, head + 1), ...body, ...(v ? [`${cell[2]}: ${v}`] : []), ...(end < 0 ? [] : ['', ...lines.slice(end)])];
      change(f, writeExcel(f.bytes, next.join('\n')));
      return ok(id!, f, { address: `${sheet}!${cell[2]}` });
    }
    if (tool === 'restore') {
      const v = /^versions\/(\d+)\.0\/restoreVersion$/.exec(at);
      const back = v ? f.was[Number(v[1]) - 1] : undefined;
      if (!back) return answer('failed', '404 Not Found\n{}');
      change(f, back);
      return answer('succeeded', '204 No Content\n');
    }
    if (tool === 'share') return at === 'createLink' ? answer('succeeded', `201 Created\n${JSON.stringify({ link: { scope: (inputs.body as { scope?: string }).scope, webUrl: `https://share.example.com/${id}` } })}`) : answer('failed', '400 Bad Request\n{}');
    if (tool === 'preview') return rt.preview ? answer('succeeded', `200 OK\n${JSON.stringify({ getUrl: `https://preview.example.com/${id}?key=one-time` })}`) : answer('failed', '403 Forbidden\n{}');
    if (at === 'versions') return answer('succeeded', `200 OK\n${JSON.stringify({ value: [f.tag, ...f.was.map((_, i) => i + 1).reverse()].map((n) => ({ id: `${n}.0`, lastModifiedDateTime: `2026-12-0${Math.min(n, 9)}T10:00:00Z` })) })}`);
    if (at === 'content') {
      const bytes = inputs.query?.['format'] === 'pdf' ? new TextEncoder().encode('%PDF-1.7 a copy') : f.bytes;
      return answer('succeeded', `200 OK\nstamp: ${etag(id!, f)}\n${bytes.length} bytes of x`, { file: { type: 'x', data: Buffer.from(bytes).toString('base64') } });
    }
    return ok(id!, f, item(id!, f));
  };
  return { ...s, drive, rt };
}
