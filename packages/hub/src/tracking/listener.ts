/**
 * The listener on a person's machine (ORC-1027, ORC-0076). It comes with
 * the plugin and turns on by itself. It speaks for its person with a key
 * the plugin made on that machine and sent over its own signed-in
 * connection: the hub keeps the key's hash tied to the person, and the key
 * opens the listener's beat and its report of each wake, and nothing else. A machine signed in by a
 * token speaks with that token.
 *
 * Only an admin turns a listener off, for the whole hub (the `listeners`
 * part of the hub's settings) or for one person (the People room). Its
 * beat then answers off and no wakes, and the listener stays quiet.
 *
 * The beat answers plain lines when the call asks for text, so a shell
 * reads a wake with no JSON parser: `on 15` or `off 300` (whether it
 * listens, and the seconds to its next beat), then one line for each wake,
 * its fields split by tabs: `wake`, the wake's id, the app, the thread or
 * session it resumes, the folder, the item, and the words the session
 * hears, with a backslash, a new line, and a tab written as `\\`, `\n`,
 * and `\t`. An empty field is `-`. An answer its person gave in Vantage to a
 * question open in an app there is a line of the same shape that starts
 * with `answer`: its id ends in the call that asked, and its words are the
 * answer alone. A listener that does not know a line's first word passes
 * it over.
 */
import { createHash } from 'node:crypto';
import { LISTENER_KEY_BEARER, LISTENER_KEY_HEADER } from '@vantage/mcp';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { hubPolicy } from '../hub-settings.ts';
import type { HubPolicy } from '../hub-settings.ts';
import { answerId, type CarriedAnswer } from './run-asks.ts';
import type { ListenerWake } from './wake.ts';

/** A key as the plugin makes it: long, random, and plain enough for a header and a shell. */
const KEY = /^[A-Za-z0-9_-]{32,128}$/;

/** Seconds between beats while a listener listens: three go by before the hub counts its machine asleep. */
export const LISTEN_SECONDS = 15;
/** Seconds between beats while an admin has it off: it only asks whether it is on again. */
export const QUIET_SECONDS = 300;

const hashOf = (key: string): string => createHash('sha256').update(key).digest('hex');

/** The listener key a signed-in connection sends to be kept, or none. */
export function listenerKeyOf(req: Request): string | undefined {
  const raw = req.headers.get(LISTENER_KEY_HEADER)?.trim();
  return raw && KEY.test(raw) ? raw : undefined;
}

/** The listener key a beat speaks with, as its bearer. */
function spokenKey(req: Request): string | undefined {
  const auth = req.headers.get('authorization')?.trim();
  const bearer = auth?.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : undefined;
  const raw = bearer?.startsWith(LISTENER_KEY_BEARER) ? bearer.slice(LISTENER_KEY_BEARER.length) : undefined;
  return raw && KEY.test(raw) ? raw : undefined;
}

/** Ties a machine's key to the person whose connection sent it. A machine another person signs in on next speaks for them. */
export async function registerListenerKey(db: Db, p: { readonly orgId: string; readonly userId: string }, key: string): Promise<boolean> {
  const kept = await db.query<{ key_hash: string }>(
    `insert into listener_keys (key_hash, org_id, user_id) values ($1, $2, $3)
       on conflict (key_hash) do update set org_id = excluded.org_id, user_id = excluded.user_id, made_at = now()
       where listener_keys.org_id is distinct from excluded.org_id or listener_keys.user_id is distinct from excluded.user_id returning key_hash`,
    [hashOf(key), p.orgId, p.userId],
  );
  return kept.length > 0;
}

/** The person a listener key speaks for: none when the hub keeps no such key, or the person is disabled. */
export async function listenerKeyPerson(db: Db, req: Request): Promise<{ readonly orgId: string; readonly userId: string } | undefined> {
  const key = spokenKey(req);
  if (!key) return undefined;
  const row = await maybe<{ org_id: string; user_id: string }>(db, 'select k.org_id, k.user_id from listener_keys k join users u on u.id = k.user_id where k.key_hash = $1 and u.disabled_at is null', [hashOf(key)]);
  return row ? { orgId: row.org_id, userId: row.user_id } : undefined;
}

/** Whether a person's listeners listen: the hub has them on, and no admin turned this person's off. */
export async function listenerOn(ctx: { readonly db: Db; readonly config: HubPolicy }, orgId: string, userId: string): Promise<boolean> {
  if (!(await hubPolicy(ctx, orgId)).LISTENERS) return false;
  return !(await maybe<{ listener_off: boolean }>(ctx.db, 'select listener_off from users where id = $1', [userId]))?.listener_off;
}

/** What the session hears when it resumes: the hub's word on work it started, or which item its wait freed and to claim it again. */
export function wakeMessage(w: Pick<ListenerWake, 'item' | 'title' | 'message' | 'how'>): string {
  if (w.message) return w.message;
  return `Vantage: the wait on ${w.item} (${w.title}) ended.${w.how ? ` ${w.how[0]!.toUpperCase()}${w.how.slice(1)}` : ''} Claim ${w.item} again, read where it stands, and go on where you stopped.`;
}

const field = (v: string | undefined): string => v?.replace(/[\t\r\n]+/g, ' ').trim() || '-';
const words = (v: string): string => v.replace(/\r/g, '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t');

/** The id a listener keeps for a wake it resumed, so it never resumes one twice. */
export const wakeId = (w: Pick<ListenerWake, 'item' | 'run' | 'until'>): string => `${w.item}:${w.run}:${w.until}`;

/** A beat's answer as plain lines, for a listener that is a shell script. */
export function wakeLines(on: boolean, wakes: readonly ListenerWake[], answers: readonly CarriedAnswer[] = []): string {
  const head = on ? `on ${LISTEN_SECONDS}` : `off ${QUIET_SECONDS}`;
  const rows = wakes.map((w) => {
    const target = w.seat.app === 't3' ? w.seat.thread : w.seat.session;
    return ['wake', field(wakeId(w)), field(w.seat.app), field(target), field(w.seat.dir), field(w.item), words(wakeMessage(w))].join('\t');
  });
  const carried = answers.map((a) => ['answer', field(answerId(a.run, a.call)), field(a.seat.app), field(a.seat.thread), field(a.seat.dir), field(a.call), words(a.answer)].join('\t'));
  return `${[head, ...rows, ...carried].join('\n')}\n`;
}
