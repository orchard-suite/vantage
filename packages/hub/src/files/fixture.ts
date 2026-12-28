/** The job tests' floor with a person's file store beside it (fake-store.ts), and the file tools switched on for everyone. */
import { expect } from 'bun:test';
import { RUNNER, seeded } from '../jobs/fixture.ts';
import { ALL_TOOLS, fakeStore, STORE_GATE } from './fake-store.ts';

export { ALL_TOOLS, DRIVE, etag, OWN, SITE, type Inputs, type Stored } from './fake-store.ts';
const template = (key: string) => ({ blueprint: 'agent_template', key, title: key, fields: { version: 1, owner: 'lead@example.com', runs: 'live', covers: 'personal', tested: 'passed' } });

export async function driveWorld(tools: readonly { id: string; tier: string }[] = ALL_TOOLS, how: { readonly streams?: boolean } = {}) {
  const s = await seeded({ SPROUT_FILES_PREVIEWS: 'https://*.example.com', JOB_RUNNER: JSON.stringify({ ...RUNNER, gate: STORE_GATE }) });
  s.net.templates.push(template('files'));
  expect((await s.t.json('/api/v1/switches/files', { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ on: true, version: 1 }) })).status).toBe(200);
  const store = fakeStore(tools, how);
  s.net.also = store.answer;
  return { ...s, ...store };
}
