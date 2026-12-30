/**
 * Device code flow for agents and CLIs: the client asks for a code, the
 * person approves it in the browser, the client polls and receives a
 * personal token once. The token waits sealed with SECRETS_KEY until it
 * is picked up, then the row is deleted. Approving makes the agent the
 * token signs in (VAN-2009): named by the client, on its host. The code a
 * person types is short, so each try at one is counted (guard/guesses.ts).
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { open, randomId, seal } from '../crypto.ts';
import { createToken } from './tokens.ts';
import { createAgent } from './agents.ts';
import type { Logger } from '../log.ts';

const DEVICE_MINUTES = 15;

/** The letters of a code: none that spell a word, and none that read as another. */
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
const CODE_LETTERS = 8;

function newUserCode(): string {
  // A byte past the last whole round of letters is drawn again, so every letter is as likely.
  const fair = 256 - (256 % LETTERS.length);
  let out = '';
  while (out.length < CODE_LETTERS) for (const b of crypto.getRandomValues(new Uint8Array(CODE_LETTERS))) if (b < fair && out.length < CODE_LETTERS) out += LETTERS[b % LETTERS.length]!;
  return out;
}

/** A code as it is kept, however it was typed: `bcdf-ghjk` is BCDFGHJK. */
const plainCode = (typed: string): string => typed.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
/** A code as a person reads it: BCDF-GHJK. */
const shownCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

export interface DeviceStart {
  readonly deviceCode: string;
  readonly userCode: string;
  readonly expiresIn: number;
}

/** What a device says about itself: the token's name, and the agent's client and host. */
export interface DeviceAsk {
  readonly name: string;
  readonly client?: string | undefined;
  readonly host?: string | undefined;
}

export async function startDevice(db: Db, orgId: string, ask: DeviceAsk): Promise<DeviceStart> {
  const deviceCode = randomId(24);
  const userCode = newUserCode();
  await db.query("insert into device_codes (device_code, user_code, org_id, name, client, host, expires_at) values ($1, $2, $3, $4, $5, $6, now() + ($7 || ' minutes')::interval)", [deviceCode, userCode, orgId, ask.name.slice(0, 200), ask.client?.slice(0, 200) ?? null, ask.host?.slice(0, 120) ?? null, String(DEVICE_MINUTES)]);
  return { deviceCode, userCode: shownCode(userCode), expiresIn: DEVICE_MINUTES * 60 };
}

interface WaitingDevice {
  readonly device_code: string;
  readonly name: string;
  readonly client: string | null;
  readonly host: string | null;
}

/** The device that waits with this code, as it named itself. */
export function waitingDevice(db: Db, orgId: string, userCode: string): Promise<WaitingDevice | undefined> {
  return maybe<WaitingDevice>(db, 'select device_code, name, client, host from device_codes where org_id = $1 and user_code = $2 and approved_by is null and expires_at > now()', [orgId, plainCode(userCode)]);
}

/** Forgets the codes past their time, and any token that waited with one and was never picked up. */
export async function pruneDevices(db: Db): Promise<number> {
  return (await db.query('delete from device_codes where expires_at < now() returning user_code')).length;
}

export async function approveDevice(db: Db, log: Logger, secretsKey: string, orgId: string, userCode: string, userId: string): Promise<boolean> {
  const row = await waitingDevice(db, orgId, userCode);
  if (!row) return false;
  // The agent goes by its client's name; a device that names no client is known by the token's name.
  const agent = await createAgent(db, { orgId, userId, name: row.client ?? row.name, client: row.client ?? 'device', host: row.host });
  const { plaintext, row: token } = await createToken(db, { orgId, userId, kind: 'personal', name: row.name, agentId: agent.id });
  await db.query('update device_codes set approved_by = $2, sealed_token = $3 where device_code = $1', [row.device_code, userId, await seal(secretsKey, plaintext)]);
  log.info('device.approved', { userId, tokenId: token.id, agentId: agent.id });
  return true;
}

export type DevicePoll = { status: 'pending' } | { status: 'expired' } | { status: 'approved'; token: string };

export async function pollDevice(db: Db, secretsKey: string, deviceCode: string): Promise<DevicePoll> {
  const row = await maybe<{ sealed_token: string | null; expires_at: Date }>(db, 'select sealed_token, expires_at from device_codes where device_code = $1', [deviceCode]);
  if (!row || row.expires_at.getTime() < Date.now()) return { status: 'expired' };
  if (!row.sealed_token) return { status: 'pending' };
  const token = await open(secretsKey, row.sealed_token);
  await db.query('delete from device_codes where device_code = $1', [deviceCode]);
  return token ? { status: 'approved', token } : { status: 'expired' };
}
