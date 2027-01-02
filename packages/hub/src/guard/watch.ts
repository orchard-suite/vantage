/**
 * What the hub refused, counted and watched. Every refused request adds to
 * a count (`vantage.auth`, `vantage.refusals`) an alert reads. Beside that
 * it watches for one caller trying many different things: a script that
 * guesses keys or codes, or a signed-in caller walking through addresses it
 * may not open. One broken client that sends the same dead key all day is
 * one thing, so it never counts as many. What it finds goes to the log, the
 * audit, and the Platform admins, and blocks nobody: many people can share
 * an address.
 */
import type { AppContext } from '../context.ts';
import { audit, type Surface } from '../audit.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { notifyPerson } from '../notify/notify.ts';
import { sha256 } from '../crypto.ts';
import type { Principal } from '../auth/principal.ts';
import { connectorsForClient } from '../sources/repo.ts';

/** How a sign-in went: a fixed list, since each is a label on a metric. */
export type SignInOutcome = 'ok' | 'refused' | 'expired' | 'revoked';

/** A request that carried a sign-in the hub refused. */
export interface RefusedSignIn {
  readonly outcome: Exclude<SignInOutcome, 'ok'>;
  readonly reason: string;
  /** The key it sent, when it is one no one was ever given: many different ones from one place are a guesser's. */
  readonly tried?: string;
  /** What the log says of a key the hub knows: whose it was. */
  readonly known?: Readonly<Record<string, unknown>>;
}

/** Why a request was refused: a fixed list, since each is a label on a metric. */
export type Refusal = 'unsigned' | 'forbidden' | 'limited' | 'cross_site' | 'passcode' | 'guest_link' | 'device_code' | 'sign_in_code' | 'refresh_reused' | 'stop_link' | 'solved_link';

/** What an admin is told of: keys or codes being guessed, one link's passcode being guessed, or a signed-in caller refused far and wide. */
export type Suspicion = 'keys' | 'passcode' | 'probing';

export const WATCH = {
  windowMs: 10 * 60_000,
  /** Different keys or codes nobody was given, from one address. */
  keys: 10,
  /** The same from every address together, for a guesser that spreads itself. */
  keysEverywhere: 100,
  /** Different addresses one signed-in caller was refused. */
  probing: 100,
} as const;
/** The most callers it keeps count of at once, so a flood of addresses never fills its memory. */
const MOST = 20_000;
/** The most of one window it writes down one by one; the counts still hold the rest. */
const MOST_TOLD = 20;
const EVERYWHERE = '*';

export interface Watch {
  /** A request came with a sign-in: how it went, and, when it was refused, the key it tried. */
  signIn(surface: Surface, address: string, seen: { readonly outcome: 'ok' } | RefusedSignIn): Promise<void>;
  /** A request was refused. `tried` is the code it sent, for a door where a code opens something. */
  refused(reason: Refusal, address: string, tried?: string): Promise<void>;
  /** A signed-in caller was refused one thing: a person, their agent, or a connector's own app. */
  probed(who: { readonly userId: string; readonly orgId: string; readonly agent?: string | undefined; readonly connector?: Principal['connector'] }, address: string, what: string): Promise<void>;
  /** One link's passcode took so many wrong tries that it closed. */
  linkClosed(link: { readonly id: string; readonly orgId: string }, address: string, tries: number): Promise<void>;
}

export function createWatch(ctx: AppContext, now: () => number = Date.now): Watch {
  const seen = new Map<string, { readonly start: number; readonly things: Set<string>; told: boolean }>();
  let told = { start: now(), count: 0 };
  // Counted from zero, so an alert on a rise sees the first one: a count that starts at one never rose.
  for (const kind of ['keys', 'passcode', 'probing'] satisfies Suspicion[]) ctx.metrics.suspected.add(0, { kind });
  for (const surface of ['api', 'mcp', 'browser'] satisfies Surface[]) ctx.metrics.auth.add(0, { outcome: 'revoked', surface });

  /** Notes one thing a caller tried; the count of different ones, the moment it first reaches `most`. */
  const note = (key: string, thing: string, most: number): { readonly first: boolean; readonly reached: boolean } => {
    const t = now();
    let w = seen.get(key);
    if (!w || t - w.start > WATCH.windowMs) {
      if (!w && seen.size >= MOST) for (const [k, v] of seen) if (t - v.start > WATCH.windowMs) seen.delete(k);
      if (!w && seen.size >= MOST) return { first: false, reached: false };
      seen.set(key, (w = { start: t, things: new Set(), told: false }));
    }
    if (w.told || w.things.has(thing)) return { first: false, reached: false };
    w.things.add(thing);
    const reached = w.things.size >= most;
    if (reached) {
      w.told = true;
      w.things.clear();
    }
    return { first: true, reached };
  };

  const suspect = async (kind: Suspicion, s: { readonly orgId: string; readonly who: string; readonly address: string; readonly count: number; readonly target: string; readonly title: string; readonly body: string; readonly at?: string }): Promise<void> => {
    ctx.metrics.suspected.add(1, { kind });
    const t = now();
    if (t - told.start > WATCH.windowMs) told = { start: t, count: 0 };
    if (++told.count > MOST_TOLD) return;
    ctx.log.warn('abuse.suspected', { kind, who: s.who, address: s.address, count: s.count, target: s.target });
    await audit(ctx.db, ctx.log, { orgId: s.orgId, who: s.who, what: 'abuse.suspected', surface: 'system', target: s.target, details: { kind, address: s.address, count: s.count } });
    const admins = await ctx.db.query<{ id: string }>("select id from users where org_id = $1 and disabled_at is null and system_role = 'platform'", [s.orgId]);
    // One notice of a kind in six hours: a long attack is one piece of news, and the audit holds each part of it.
    const once = `security:${kind}:${Math.floor(t / (6 * 3_600_000))}`;
    await Promise.all(admins.map((a) => notifyPerson(ctx, { orgId: s.orgId, workspaceId: null, userId: a.id, kind: 'security', title: s.title, body: s.body, link: `${ctx.config.PUBLIC_URL}${s.at ?? '/admin/changes'}`, once })));
  };

  const triedKey = async (address: string, tried: string): Promise<boolean> => {
    const thing = (await sha256(tried)).slice(0, 16);
    const here = note(`keys:${address}`, thing, WATCH.keys);
    const minutes = WATCH.windowMs / 60_000;
    if (here.reached) {
      await suspect('keys', { orgId: DEFAULT_ORG, who: `guest:${address}`, address, count: WATCH.keys, target: `address:${address}`, title: 'Someone may be guessing keys to Vantage', body: `In ${minutes} minutes, ${WATCH.keys} different keys that nobody was given came from ${address}. Vantage refused every one. If you do not know that address, block it where your traffic comes in.` });
    } else if (note(`keys:${EVERYWHERE}`, thing, WATCH.keysEverywhere).reached) {
      await suspect('keys', { orgId: DEFAULT_ORG, who: 'system', address: EVERYWHERE, count: WATCH.keysEverywhere, target: 'address:many', title: 'Someone may be guessing keys to Vantage from many places', body: `In ${minutes} minutes, ${WATCH.keysEverywhere} different keys that nobody was given came from many addresses. Vantage refused every one. The addresses are in the hub's log, under auth.refused.` });
    }
    return here.first;
  };

  /** What an admin calls a connector's app: its connector by name, or how many it runs. */
  const connectorName = async (connector: NonNullable<Principal['connector']>): Promise<string> => {
    if (connector.pool) return 'The connector pool';
    const run = await connectorsForClient(ctx.db, connector.clientId);
    return run.length === 1 ? `The connector ${run[0]!.name}` : `The app that runs ${run.length} connectors`;
  };

  return {
    async signIn(surface, address, s) {
      ctx.metrics.auth.add(1, { outcome: s.outcome, surface });
      if (s.outcome === 'ok') return;
      const known = JSON.stringify(s.known ?? s.reason);
      // The first of each in a window is news; a client that asks again and again with the same dead key is not.
      const first = s.tried !== undefined ? await triedKey(address, s.tried) : note(`dead:${address}`, known, Infinity).first;
      ctx.log[!first ? 'debug' : s.outcome === 'expired' ? 'info' : 'warn']('auth.refused', { outcome: s.outcome, reason: s.reason, surface, address, ...s.known });
    },
    async refused(reason, address, tried) {
      ctx.metrics.refusals.add(1, { reason });
      if (tried !== undefined) await triedKey(address, `${reason}:${tried}`);
    },
    async probed(who, address, what) {
      const n = note(`probing:${who.userId}`, what, WATCH.probing);
      if (!n.reached) return;
      const asked = `${WATCH.probing} different things they may not open or that do not exist, the last from ${address}`;
      const minutes = WATCH.windowMs / 60_000;
      const report = { orgId: who.orgId, who: who.userId, address, count: WATCH.probing, target: `user:${who.userId}` };
      if (who.connector) {
        const name = await connectorName(who.connector);
        await suspect('probing', { ...report, target: who.userId, title: `${name} was refused ${WATCH.probing} different things`, body: `In ${minutes} minutes, ${name.replace(/^The/, 'the')} asked for ${asked}. It may be set up wrong, or someone may be using its key. Look at its runs; if they do not explain it, stop it there and change its key. Its client is ${who.connector.clientId}.`, at: '/admin/connectors' });
        return;
      }
      const name = (await ctx.db.query<{ name: string | null }>('select coalesce(display_name, email, subject) as name from users where id = $1', [who.userId]))[0]?.name ?? 'Someone';
      await suspect('probing', { ...report, title: `${name} was refused ${WATCH.probing} different things`, body: `In ${minutes} minutes, ${who.agent ? `an agent of ${name}` : name} asked for ${asked}. It may be an agent that lost its way, or someone using their sign-in. Ask them; if it was not them, turn their account off and end their tokens.` });
    },
    async linkClosed(link, address, tries) {
      await suspect('passcode', { orgId: link.orgId, who: `guest:${address}`, address, count: tries, target: `guest_link:${link.id}`, title: "Someone guessed at a guest link's passcode", body: `A guest link took ${tries} wrong passcodes, the last from ${address}, so Vantage closed it. Its maker was told and can make a new one.` });
    },
  };
}
